import { Request, Response } from "express";
import jwt from "jsonwebtoken";
import QRCode from "qrcode";
import prisma from "../lib/prisma";
import { verifyChallengeToken } from "../lib/jwt";
import { buildSession, SESSION_DAY_OPTIONS, sessionInclude, sessionToken, wrongAppMessage } from "../lib/session";
import { generateTotpSecret, matchTotp, otpauthUrl } from "../lib/totp";
import {
  decryptSecret, deviceForBiometric, encryptSecret, findDevice, getSecurity, methodsOf, newRecoveryCodes,
  rememberDevice, SecurityError, sendEmailCode, twoFactorChallenge, VERIFY_EVERY_OPTIONS, verifyCode,
} from "../lib/twoFactor";
import { AuthRequest } from "../middlewares/auth.middleware";
import { mustKeepTwoFactor } from "../lib/adminAccess";

const fail = (res: Response, where: string, error: unknown) => {
  if (error instanceof SecurityError)
    return res.status(error.status).json({ message: error.message, ...(error.code ? { code: error.code } : {}) });
  console.error(`${where} error:`, error instanceof Error ? error.message : error);
  return res.status(500).json({ message: "Server error" });
};

const handle =
  <R extends Request>(name: string, fn: (req: R, res: Response) => Promise<unknown>) =>
  async (req: Request, res: Response) => {
    try {
      await fn(req as R, res);
    } catch (e) {
      fail(res, name, e);
    }
  };

// ── Signing in ────────────────────────────────────────────────
async function challengedUser(token: unknown) {
  let id: string;
  try {
    id = verifyChallengeToken(String(token ?? ""));
  } catch {
    throw new SecurityError("This sign-in has expired. Please start again.", 400, "CHALLENGE_EXPIRED");
  }
  const user = await prisma.user.findUnique({ where: { id }, include: sessionInclude });
  if (!user || !user.isActive || user.isDeleted)
    throw new SecurityError("This sign-in is no longer valid. Please start again.", 400, "CHALLENGE_EXPIRED");
  return user;
}

export const sendSignInCode = handle("sendSignInCode", async (req, res) => {
  const user = await challengedUser(req.body?.challengeToken);
  await sendEmailCode(user);
  res.json({ message: "A verification code has been sent to your email." });
});

export const verifySignIn = handle("verifySignIn", async (req, res) => {
  const user = await challengedUser(req.body?.challengeToken);
  const wrongApp = wrongAppMessage(user.role, req.body?.appType);
  if (wrongApp) throw new SecurityError(wrongApp, 403);
  await verifyCode(user.id, req.body?.code);
  const { trustToken } = await rememberDevice(user.id, req.body?.device, { verified: true });
  res.json({ ...buildSession(user), trustToken });
});

// 403, not 401: the driver app treats any 401 as an ended session.
export const biometricSignIn = handle("biometricSignIn", async (req, res) => {
  const { biometricToken, trustToken, appType } = req.body ?? {};
  const device = await deviceForBiometric(biometricToken);
  const user = device && (await prisma.user.findUnique({ where: { id: device.userId }, include: sessionInclude }));
  if (!device || !user || user.isDeleted || !user.isActive || !user.isVerified)
    throw new SecurityError("Please sign in with your password to turn this on again.", 403, "BIOMETRIC_REVOKED");
  const wrongApp = wrongAppMessage(user.role, appType);
  if (wrongApp) throw new SecurityError(wrongApp, 403);

  const challenge = await twoFactorChallenge(user, trustToken);
  if (challenge) return res.status(403).json(challenge);
  await prisma.trustedDevice.update({ where: { id: device.id }, data: { lastUsedAt: new Date() } });
  res.json(buildSession(user));
});

// ── Settings (signed in) ──────────────────────────────────────
async function currentUser(req: AuthRequest) {
  const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { id: true, email: true } });
  if (!user) throw new SecurityError("User not found", 404);
  return user;
}

export const getSecuritySettings = handle<AuthRequest>("getSecuritySettings", async (req, res) => {
  const user = await currentUser(req);
  const [security, devices, current, prefs] = await Promise.all([
    getSecurity(user.id),
    prisma.trustedDevice.findMany({ where: { userId: user.id }, orderBy: { lastUsedAt: "desc" }, take: 20 }),
    findDevice(user.id, req.header("x-device-token")),
    prisma.user.findUnique({ where: { id: user.id }, select: { sessionDays: true } }),
  ]);
  res.json({
    email: security?.emailEnabled ?? false,
    totp: security?.totpEnabled ?? false,
    verifyEveryDays: security?.verifyEveryDays ?? 30,
    verifyEveryOptions: VERIFY_EVERY_OPTIONS,
    sessionDays: prefs?.sessionDays ?? 1,
    sessionOptions: SESSION_DAY_OPTIONS,
    recoveryCodesLeft: security?.recoveryCodes.length ?? 0,
    devices: devices.map((d) => ({
      id: d.id, name: d.name, platform: d.platform, biometric: !!d.biometricHash,
      lastUsedAt: d.lastUsedAt, current: d.id === current?.id,
    })),
  });
});

export const sendSettingsCode = handle<AuthRequest>("sendSettingsCode", async (req, res) => {
  await sendEmailCode(await currentUser(req));
  res.json({ message: "A verification code has been sent to your email." });
});

export const enableEmail = handle<AuthRequest>("enableEmail", async (req, res) => {
  const userId = req.user!.id;
  await verifyCode(userId, req.body?.code);
  await prisma.userSecurity.update({ where: { userId }, data: { emailEnabled: true } });
  const { trustToken } = await rememberDevice(userId, req.body?.device, { verified: true });
  res.json({ message: "Email verification is on", trustToken });
});

export const startTotp = handle<AuthRequest>("startTotp", async (req, res) => {
  const user = await currentUser(req);
  await verifyCode(user.id, req.body?.code);
  const secret = generateTotpSecret();
  await prisma.userSecurity.update({ where: { userId: user.id }, data: { totpPending: encryptSecret(secret) } });
  const url = otpauthUrl(secret, user.email);
  res.json({ secret, otpauthUrl: url, qr: await QRCode.toDataURL(url, { margin: 1, width: 360 }) });
});

export const confirmTotp = handle<AuthRequest>("confirmTotp", async (req, res) => {
  const userId = req.user!.id;
  const security = await getSecurity(userId);
  if (!security?.totpPending) throw new SecurityError("Please start the authenticator setup again.");
  const step = matchTotp(decryptSecret(security.totpPending), String(req.body?.code ?? "").replace(/\s/g, ""), null);
  if (step === null) throw new SecurityError("That code is incorrect. Please check the app and try again.");

  const { codes, hashes } = newRecoveryCodes();
  await prisma.userSecurity.update({
    where: { userId },
    data: { totpEnabled: true, totpSecret: security.totpPending, totpPending: null, totpLastStep: step, recoveryCodes: hashes },
  });
  const { trustToken } = await rememberDevice(userId, req.body?.device, { verified: true });
  res.json({ message: "Authenticator app is on", recoveryCodes: codes, trustToken });
});

export const disableMethod = handle<AuthRequest>("disableMethod", async (req, res) => {
  const userId = req.user!.id;
  const method = req.body?.method;
  if (method !== "email" && method !== "totp") throw new SecurityError("Unknown verification method");
  if (req.user!.role === "ADMIN" && (await mustKeepTwoFactor(userId))) {
    const left = methodsOf(await getSecurity(userId)).filter((m) => m !== method);
    if (!left.length)
      throw new SecurityError("Your admin role requires two-step verification. Turn on the other method first, or ask an admin who manages the team.", 403);
  }
  await verifyCode(userId, req.body?.code);
  await prisma.userSecurity.update({
    where: { userId },
    data: method === "email"
      ? { emailEnabled: false }
      : { totpEnabled: false, totpSecret: null, totpPending: null, totpLastStep: null, recoveryCodes: [] },
  });
  res.json({ message: method === "email" ? "Email verification is off" : "Authenticator app is off" });
});

export const regenerateRecoveryCodes = handle<AuthRequest>("regenerateRecoveryCodes", async (req, res) => {
  const userId = req.user!.id;
  if (!(await getSecurity(userId))?.totpEnabled) throw new SecurityError("Please turn on the authenticator app first.");
  await verifyCode(userId, req.body?.code);
  const { codes, hashes } = newRecoveryCodes();
  await prisma.userSecurity.update({ where: { userId }, data: { recoveryCodes: hashes } });
  res.json({ recoveryCodes: codes });
});

export const setVerifyEvery = handle<AuthRequest>("setVerifyEvery", async (req, res) => {
  const days = req.body?.days;
  if (!VERIFY_EVERY_OPTIONS.includes(days)) throw new SecurityError("Please choose one of the listed options");
  const userId = req.user!.id;
  await prisma.userSecurity.upsert({
    where: { userId }, update: { verifyEveryDays: days }, create: { userId, verifyEveryDays: days },
  });
  res.json({ message: "Saved", verifyEveryDays: days });
});

/**
 * How long the apps stay signed in. Takes effect straight away: the app gets
 * a new token with the new lifetime.
 */
export const setSessionLength = handle<AuthRequest>("setSessionLength", async (req, res) => {
  const days = req.body?.days;
  if (!SESSION_DAY_OPTIONS.includes(days)) throw new SecurityError("Please choose one of the listed options");
  if (req.user!.role === "ADMIN") throw new SecurityError("Admin sign-ins always last 8 hours.");
  const user = await prisma.user.update({ where: { id: req.user!.id }, data: { sessionDays: days } });
  res.json({ message: "Saved", sessionDays: days, token: sessionToken(user) });
});

/** Signed in within the last 10 minutes, so no extra proof is needed. */
const signedInRecently = (req: Request) => {
  const decoded = jwt.decode(req.header("Authorization")?.replace("Bearer ", "") ?? "");
  const iat = decoded && typeof decoded === "object" ? decoded.iat : undefined;
  return !!iat && Date.now() / 1000 - iat < 10 * 60;
};

export const enableBiometric = handle<AuthRequest>("enableBiometric", async (req, res) => {
  const userId = req.user!.id;
  // This creates a long-lasting way in, so an old session must prove who it is.
  if (!signedInRecently(req)) {
    if (!req.body?.code) {
      const methods = methodsOf(await getSecurity(userId));
      return res.status(403).json({ code: "CONFIRM_IDENTITY", message: "Please confirm it is you.", methods });
    }
    await verifyCode(userId, req.body.code);
  }
  res.json(await rememberDevice(userId, req.body?.device, { biometric: true }));
});

export const disableBiometric = handle<AuthRequest>("disableBiometric", async (req, res) => {
  const device = await findDevice(req.user!.id, req.body?.trustToken);
  if (device) await prisma.trustedDevice.update({ where: { id: device.id }, data: { biometricHash: null } });
  res.json({ message: "Turned off on this device" });
});

export const removeDevice = handle<AuthRequest>("removeDevice", async (req, res) => {
  await prisma.trustedDevice.deleteMany({ where: { id: req.params.id, userId: req.user!.id } });
  res.json({ message: "Device removed" });
});
