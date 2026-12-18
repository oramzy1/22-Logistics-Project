// Two-step verification (email code or authenticator app), remembered devices
// and fingerprint / face sign-in. See controllers/security.controller.ts.
import crypto from "crypto";
import type { TrustedDevice, UserSecurity } from "@prisma/client";
import prisma from "./prisma";
import { generateOtp } from "./ids";
import { signChallengeToken } from "./jwt";
import { sendSecurityCodeEmail } from "./email.service";
import { matchTotp } from "./totp";

export class SecurityError extends Error {
  constructor(message: string, public status = 400, public code?: string) { super(message); }
}

export type Method = "email" | "totp";

/** Days before a known device is asked again; 0 = every sign-in. */
export const VERIFY_EVERY_OPTIONS = [0, 1, 7, 14, 30, 90];

const DAY = 24 * 60 * 60 * 1000;
const EMAIL_CODE_TTL = 10 * 60 * 1000;
const EMAIL_CODE_COOLDOWN = 30 * 1000;
const MAX_ATTEMPTS = 5;
const LOCK_MS = 15 * 60 * 1000;
/** Fingerprint / face sign-in stops working on a device unused this long. */
const BIOMETRIC_IDLE_MS = 90 * DAY;

export const sha256 = (v: string) => crypto.createHash("sha256").update(v).digest("hex");
const randomToken = () => crypto.randomBytes(32).toString("base64url");

// ── Authenticator secrets are encrypted in the database ──
function encryptionKey(): Buffer {
  const base = process.env.TWO_FACTOR_KEY || process.env.JWT_SECRET;
  if (!base) throw new Error("TWO_FACTOR_KEY or JWT_SECRET must be set");
  return Buffer.from(crypto.hkdfSync("sha256", base, "22logistics", "totp-secret", 32));
}

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

export function decryptSecret(stored: string): string {
  const raw = Buffer.from(stored, "base64");
  const decipher = crypto.createDecipheriv("aes-256-gcm", encryptionKey(), raw.subarray(0, 12));
  decipher.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8");
}

// ── Settings ──
/** Table not created yet (schema not pushed): nobody can have 2FA on. */
const isMissingTable = (e: unknown) => (e as { code?: string })?.code === "P2021";

export async function getSecurity(userId: string): Promise<UserSecurity | null> {
  try {
    return await prisma.userSecurity.findUnique({ where: { userId } });
  } catch (e) {
    if (isMissingTable(e)) return null;
    throw e;
  }
}

type Switches = Pick<UserSecurity, "emailEnabled" | "totpEnabled">;
export const methodsOf = (s: Switches | null): Method[] => [
  ...(s?.totpEnabled ? (["totp"] as const) : []),
  ...(s?.emailEnabled ? (["email"] as const) : []),
];

export const isStillVerified = (verifiedAt: Date | null, everyDays: number, now = Date.now()) =>
  !!verifiedAt && now < verifiedAt.getTime() + everyDays * DAY;

/** "ada.okafor@mail.com" -> "ad•••@mail.com" */
export const maskEmail = (email: string) => {
  const [name, domain] = email.split("@");
  return `${name.slice(0, 2)}•••@${domain}`;
};

// ── Codes ──
/** Emails a code, where this user's settings allow email as a method. */
export async function sendEmailCode(user: { id: string; email: string }) {
  const security = await getSecurity(user.id);
  const methods = methodsOf(security);
  if (methods.length && !methods.includes("email"))
    throw new SecurityError("Please use the code from your authenticator app.");

  const now = Date.now();
  if (security?.emailCodeExpiry && now < security.emailCodeExpiry.getTime() - EMAIL_CODE_TTL + EMAIL_CODE_COOLDOWN)
    throw new SecurityError("A code was just sent. Please wait a moment before requesting another.", 429);

  const code = generateOtp();
  const data = { emailCode: sha256(code), emailCodeExpiry: new Date(now + EMAIL_CODE_TTL) };
  await prisma.userSecurity.upsert({ where: { userId: user.id }, update: data, create: { userId: user.id, ...data } });
  await sendSecurityCodeEmail(user.email, code);
}

/**
 * Checks a code from any method the user has on (or a recovery code). With
 * nothing on yet, an emailed code proves identity. Each code works once, and
 * five wrong codes lock checking for 15 minutes.
 */
export async function verifyCode(userId: string, input: unknown): Promise<void> {
  const code = String(input ?? "").replace(/[\s-]/g, "").toUpperCase();
  const now = new Date();
  const tooMany = () => new SecurityError("Too many incorrect codes. Please try again in 15 minutes.", 429);

  await prisma.userSecurity.updateMany({
    where: { userId, lockedUntil: { lte: now } },
    data: { lockedUntil: null, failedAttempts: 0 },
  });
  // Count the attempt before checking it, so parallel guesses can't slip past the limit.
  const attempt = await prisma.userSecurity.updateMany({
    where: { userId, lockedUntil: null, failedAttempts: { lt: MAX_ATTEMPTS } },
    data: { failedAttempts: { increment: 1 } },
  });
  const security = await getSecurity(userId);
  if (!security) throw new SecurityError("Please request a code first.");
  if (!attempt.count) {
    if (!security.lockedUntil)
      await prisma.userSecurity.update({ where: { userId }, data: { lockedUntil: new Date(now.getTime() + LOCK_MS) } });
    throw tooMany();
  }

  if (await consumeCode(security, code, now)) {
    await prisma.userSecurity.update({ where: { userId }, data: { failedAttempts: 0 } });
    return;
  }
  if (security.failedAttempts >= MAX_ATTEMPTS) {
    await prisma.userSecurity.update({ where: { userId }, data: { lockedUntil: new Date(now.getTime() + LOCK_MS) } });
    throw tooMany();
  }
  throw new SecurityError("That code is incorrect or has expired.");
}

/** Each branch is a conditional update, so the same code can't be used twice at once. */
async function consumeCode(s: UserSecurity, code: string, now: Date): Promise<boolean> {
  const userId = s.userId;
  const methods = methodsOf(s);

  if (s.totpEnabled && s.totpSecret) {
    let step: number | null = null;
    try {
      step = matchTotp(decryptSecret(s.totpSecret), code, s.totpLastStep);
    } catch (e) {
      console.error("Could not read an authenticator secret (was TWO_FACTOR_KEY or JWT_SECRET changed?):", (e as Error).message);
    }
    if (step !== null) {
      const used = await prisma.userSecurity.updateMany({
        where: { userId, OR: [{ totpLastStep: null }, { totpLastStep: { lt: step } }] },
        data: { totpLastStep: step },
      });
      if (used.count) return true;
    }
  }

  const hash = sha256(code);
  if ((!methods.length || s.emailEnabled) && s.emailCode === hash) {
    const used = await prisma.userSecurity.updateMany({
      where: { userId, emailCode: hash, emailCodeExpiry: { gt: now } },
      data: { emailCode: null, emailCodeExpiry: null },
    });
    if (used.count) return true;
  }

  if (s.recoveryCodes.includes(hash)) {
    const used = await prisma.userSecurity.updateMany({
      where: { userId, recoveryCodes: { has: hash } },
      data: { recoveryCodes: s.recoveryCodes.filter((c) => c !== hash) },
    });
    if (used.count) return true;
  }
  return false;
}

/** Ten one-time codes for when the phone is lost. Only hashes are stored. */
export function newRecoveryCodes() {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const codes = Array.from({ length: 10 }, () =>
    Array.from({ length: 10 }, () => alphabet[crypto.randomInt(alphabet.length)]).join(""),
  );
  return { codes: codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`), hashes: codes.map(sha256) };
}

// ── Devices ──
export type DeviceInfo = { trustToken?: unknown; name?: unknown; platform?: unknown };
const label = (v: unknown, fallback: string) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 60) : fallback);

/** One token, or a list: a phone with several accounts can't tell whose to send before sign-in. */
const tokenList = (v: unknown) =>
  (Array.isArray(v) ? v.slice(-20) : [v]).filter((t): t is string => typeof t === "string" && !!t);

export const findDevice = (userId: string, trustToken: unknown): Promise<TrustedDevice | null> => {
  const hashes = tokenList(trustToken).map(sha256);
  return hashes.length
    ? prisma.trustedDevice.findFirst({ where: { userId, trustHash: { in: hashes } } })
    : Promise.resolve(null);
};

/** Records the device; returns the tokens it must keep. */
export async function rememberDevice(
  userId: string,
  device: DeviceInfo | undefined,
  opts: { verified?: boolean; biometric?: boolean },
): Promise<{ trustToken: string; biometricToken?: string }> {
  const existing = await findDevice(userId, device?.trustToken);
  const trustToken =
    (existing && tokenList(device?.trustToken).find((t) => sha256(t) === existing.trustHash)) || randomToken();
  const biometricToken = opts.biometric ? randomToken() : undefined;
  const data = {
    name: label(device?.name, "Mobile device"),
    platform: label(device?.platform, "unknown"),
    lastUsedAt: new Date(),
    ...(opts.verified ? { verifiedAt: new Date() } : {}),
    ...(biometricToken ? { biometricHash: sha256(biometricToken) } : {}),
  };
  if (existing) await prisma.trustedDevice.update({ where: { id: existing.id }, data });
  else await prisma.trustedDevice.create({ data: { userId, trustHash: sha256(trustToken), ...data } });
  return { trustToken, ...(biometricToken ? { biometricToken } : {}) };
}

/** The device a fingerprint / face sign-in came from, or null if it is no longer allowed. */
export async function deviceForBiometric(token: unknown) {
  if (typeof token !== "string" || !token) return null;
  const device = await prisma.trustedDevice.findUnique({ where: { biometricHash: sha256(token) } });
  if (!device || Date.now() - device.lastUsedAt.getTime() > BIOMETRIC_IDLE_MS) return null;
  return device;
}

/** After a password or email change, every device must sign in afresh. */
export async function forgetDevices(userId: string) {
  try {
    await prisma.trustedDevice.deleteMany({ where: { userId } });
  } catch (e) {
    if (!isMissingTable(e)) throw e;
  }
}

/** Removes everything here when an account is deleted. */
export async function deleteSecurity(userId: string) {
  await forgetDevices(userId);
  try {
    await prisma.userSecurity.deleteMany({ where: { userId } });
  } catch (e) {
    if (!isMissingTable(e)) throw e;
  }
}

// ── Sign-in ──
/**
 * Call once the first step (password, Google, Apple, fingerprint) has passed.
 * Null means sign in; otherwise send this body with status 403. Apps from
 * before this feature show `message`.
 */
export async function twoFactorChallenge(user: { id: string; email: string }, trustToken: unknown) {
  const security = await getSecurity(user.id);
  const methods = methodsOf(security);
  if (!security || !methods.length) return null;

  const device = await findDevice(user.id, trustToken);
  if (device && isStillVerified(device.verifiedAt, security.verifyEveryDays)) return null;

  return {
    code: "TWO_FACTOR_REQUIRED",
    message: "Two-step verification is on for this account. Please update the app to sign in.",
    challengeToken: signChallengeToken(user.id),
    methods,
    email: maskEmail(user.email),
    verifyEveryDays: security.verifyEveryDays,
  };
}
