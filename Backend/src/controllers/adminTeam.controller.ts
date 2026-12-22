// Admin team: invitations, roles and access, and the two-step setup an
// invited admin may be required to finish before their first session.
import bcrypt from "bcryptjs";
import { Request, Response } from "express";
import type { AdminRole } from "@prisma/client";
import QRCode from "qrcode";
import prisma from "../lib/prisma";
import { AuthRequest } from "../middlewares/auth.middleware";
import {
  cleanPermissions, countAdminManagers, forgetAdminAccess, getAdminAccess, isAdminRole,
  PERMISSIONS, permissionsFor, ROLE_PERMISSIONS,
} from "../lib/adminAccess";
import { generateInviteCode, hashInviteCode, inviteExpiry, normalizeEmail, normalizeInviteCode } from "../lib/business";
import { sendAdminInviteEmail } from "../lib/email.service";
import { signSetupToken, verifySetupToken } from "../lib/jwt";
import { validatePassword } from "../lib/password.validator";
import { buildSession, sessionInclude } from "../lib/session";
import { generateTotpSecret, matchTotp, otpauthUrl } from "../lib/totp";
import {
  decryptSecret, deleteSecurity, encryptSecret, getSecurity, maskEmail, methodsOf, newRecoveryCodes,
  rememberDevice, SecurityError, sendEmailCode, twoFactorChallenge, verifyCode,
} from "../lib/twoFactor";

class TeamError extends Error {
  constructor(message: string, public status = 400, public code?: string) { super(message); }
}

const handle =
  <R extends Request>(name: string, fn: (req: R, res: Response) => Promise<unknown>) =>
  async (req: Request, res: Response) => {
    try {
      await fn(req as R, res);
    } catch (e) {
      if (e instanceof TeamError || e instanceof SecurityError)
        return res.status(e.status).json({ message: e.message, ...(e.code ? { code: e.code } : {}) });
      console.error(`${name} error:`, e instanceof Error ? e.message : e);
      res.status(500).json({ message: "Server error" });
    }
  };

async function audit(adminId: string, action: string, targetId: string | undefined, metadata?: object) {
  await prisma.adminAuditLog.create({ data: { adminId, action, targetType: "ADMIN", targetId, metadata } });
}

/** Role, its permissions and the 2FA rule from a request body. */
function readAccess(body: Record<string, unknown> | undefined) {
  const adminRole = body?.adminRole;
  if (!isAdminRole(adminRole)) throw new TeamError("Choose a role");
  const permissions = adminRole === "CUSTOM" ? cleanPermissions(body?.permissions) : [];
  if (adminRole === "CUSTOM" && !permissions.length) throw new TeamError("Choose at least one area for a custom role");
  return { adminRole, permissions, require2fa: body?.require2fa !== false };
}

/** The session, or a request to set up two-step first. */
async function signInOrSetup(userId: string, trustToken: unknown) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, include: sessionInclude });
  const access = await getAdminAccess(userId);
  if (access?.require2fa && !methodsOf(await getSecurity(userId)).length)
    return { status: 403, body: setupRequired(user) };
  const challenge = await twoFactorChallenge(user, trustToken);
  if (challenge) return { status: 403, body: challenge };
  return { status: 200, body: buildSession(user) };
}

export const setupRequired = (user: { id: string; email: string }) => ({
  code: "TWO_FACTOR_SETUP_REQUIRED",
  message: "Your account needs two-step verification. Please set it up to continue.",
  setupToken: signSetupToken(user.id),
  email: maskEmail(user.email),
});

// ── Me ─────────────────────────────────────────────────────────
export const getAdminMe = handle<AuthRequest>("getAdminMe", async (req, res) => {
  const [user, access, security] = await Promise.all([
    prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { id: true, name: true, email: true, role: true, phone: true, avatarUrl: true },
    }),
    getAdminAccess(req.user!.id),
    getSecurity(req.user!.id),
  ]);
  if (!user || !access) throw new TeamError("This admin account is no longer active", 401);
  res.json({ ...user, ...access, twoFactorOn: methodsOf(security).length > 0 });
});

// ── Team ───────────────────────────────────────────────────────
export const listTeam = handle<AuthRequest>("listTeam", async (req, res) => {
  const [admins, invites] = await Promise.all([
    prisma.user.findMany({
      where: { role: "ADMIN", isDeleted: false },
      orderBy: { createdAt: "asc" },
      select: {
        id: true, name: true, email: true, avatarUrl: true, isActive: true, createdAt: true,
        adminProfile: true,
        security: { select: { emailEnabled: true, totpEnabled: true } },
      },
    }),
    prisma.adminInvite.findMany({
      where: { acceptedAt: null, revokedAt: null },
      orderBy: { createdAt: "desc" },
      select: { id: true, email: true, name: true, adminRole: true, permissions: true, require2fa: true, expiresAt: true, createdAt: true },
    }),
  ]);
  const now = Date.now();
  res.json({
    admins: admins.map((a) => {
      const role: AdminRole = a.adminProfile?.adminRole ?? "SUPER_ADMIN";
      return {
        id: a.id, name: a.name, email: a.email, avatarUrl: a.avatarUrl, isActive: a.isActive, createdAt: a.createdAt,
        adminRole: role,
        permissions: permissionsFor(role, a.adminProfile?.permissions ?? []),
        require2fa: a.adminProfile?.require2fa ?? false,
        twoFactor: methodsOf(a.security),
        isYou: a.id === req.user!.id,
      };
    }),
    invites: invites.map((i) => ({ ...i, expired: i.expiresAt.getTime() < now })),
    roles: ROLE_PERMISSIONS,
    permissions: PERMISSIONS,
  });
});

export const inviteAdmin = handle<AuthRequest>("inviteAdmin", async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 80) : "";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new TeamError("Enter a valid email address");
  if (!name) throw new TeamError("Enter their name");
  const access = readAccess(req.body);

  const existing = await prisma.user.findUnique({ where: { email }, select: { role: true } });
  if (existing)
    throw new TeamError(
      existing.role === "ADMIN"
        ? "This person is already an admin."
        : "This email already has a customer or driver account. Please invite a different email for admin work.",
      409,
    );

  const code = generateInviteCode();
  const expiresAt = inviteExpiry();
  // One open invitation per email: a new one replaces the old.
  await prisma.adminInvite.updateMany({ where: { email, acceptedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
  const invite = await prisma.adminInvite.create({
    data: { email, name, ...access, codeHash: hashInviteCode(code), expiresAt, invitedById: req.user!.id },
  });
  const inviter = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true } });
  await sendAdminInviteEmail(email, { name, inviterName: inviter?.name ?? "An admin", adminRole: access.adminRole, code, expiresAt, require2fa: access.require2fa });
  await audit(req.user!.id, "INVITE_ADMIN", invite.id, { email, adminRole: access.adminRole });
  // The code is shown once, in case the email doesn't arrive.
  res.status(201).json({ message: `Invitation sent to ${email}`, inviteId: invite.id, code, expiresAt });
});

export const resendAdminInvite = handle<AuthRequest>("resendAdminInvite", async (req, res) => {
  const invite = await prisma.adminInvite.findFirst({ where: { id: req.params.id, acceptedAt: null, revokedAt: null } });
  if (!invite) throw new TeamError("This invitation is no longer open", 404);
  const code = generateInviteCode();
  const expiresAt = inviteExpiry();
  await prisma.adminInvite.update({ where: { id: invite.id }, data: { codeHash: hashInviteCode(code), expiresAt } });
  const inviter = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { name: true } });
  await sendAdminInviteEmail(invite.email, { name: invite.name, inviterName: inviter?.name ?? "An admin", adminRole: invite.adminRole, code, expiresAt, require2fa: invite.require2fa });
  await audit(req.user!.id, "RESEND_ADMIN_INVITE", invite.id, { email: invite.email });
  res.json({ message: `New code sent to ${invite.email}`, code, expiresAt });
});

export const revokeAdminInvite = handle<AuthRequest>("revokeAdminInvite", async (req, res) => {
  const done = await prisma.adminInvite.updateMany({
    where: { id: req.params.id, acceptedAt: null, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (!done.count) throw new TeamError("This invitation is no longer open", 404);
  await audit(req.user!.id, "REVOKE_ADMIN_INVITE", req.params.id);
  res.json({ message: "Invitation cancelled" });
});

/** The admin being changed; never yourself, so nobody locks themselves out. */
async function otherAdmin(req: AuthRequest) {
  if (req.params.userId === req.user!.id) throw new TeamError("You can't change your own access. Ask another admin who manages the team.", 403);
  const user = await prisma.user.findFirst({
    where: { id: req.params.userId, role: "ADMIN", isDeleted: false },
    select: { id: true, name: true, email: true, isActive: true },
  });
  if (!user) throw new TeamError("Admin not found", 404);
  return user;
}

/** At least one active admin must still be able to manage the team. */
async function keepAManager(changingUserId: string, stillManages: boolean) {
  if (stillManages) return;
  if ((await countAdminManagers(changingUserId)) < 1)
    throw new TeamError("At least one active admin must be able to manage admins.", 409);
}

export const updateAdminAccess = handle<AuthRequest>("updateAdminAccess", async (req, res) => {
  const target = await otherAdmin(req);
  const access = readAccess(req.body);
  await keepAManager(target.id, permissionsFor(access.adminRole, access.permissions).includes("admins"));
  await prisma.adminProfile.upsert({
    where: { userId: target.id },
    update: access,
    create: { userId: target.id, ...access },
  });
  forgetAdminAccess(target.id);
  await audit(req.user!.id, "UPDATE_ADMIN_ACCESS", target.id, access);
  res.json({ message: `${target.name}'s access was updated` });
});

export const setAdminActive = handle<AuthRequest>("setAdminActive", async (req, res) => {
  const target = await otherAdmin(req);
  const isActive = req.body?.isActive === true;
  if (!isActive) {
    const access = await getAdminAccess(target.id);
    await keepAManager(target.id, !access?.permissions.includes("admins"));
  }
  await prisma.user.update({ where: { id: target.id }, data: { isActive } });
  forgetAdminAccess(target.id);
  await audit(req.user!.id, isActive ? "REACTIVATE_ADMIN" : "DEACTIVATE_ADMIN", target.id);
  res.json({ message: isActive ? `${target.name} can sign in again` : `${target.name} no longer has access` });
});

/** For a lost phone: clears their two-step methods and remembered browsers. */
export const resetAdminTwoFactor = handle<AuthRequest>("resetAdminTwoFactor", async (req, res) => {
  const target = await otherAdmin(req);
  await deleteSecurity(target.id);
  await audit(req.user!.id, "RESET_ADMIN_2FA", target.id);
  res.json({ message: `${target.name}'s two-step verification was reset. They'll set it up again at their next sign-in if it's required.` });
});

// ── Accepting an invitation (no session yet) ───────────────────
async function openInvite(emailInput: unknown, codeInput: unknown) {
  const email = normalizeEmail(emailInput);
  const code = normalizeInviteCode(codeInput);
  const invite = email && code.length === 8
    ? await prisma.adminInvite.findFirst({ where: { email, codeHash: hashInviteCode(code), acceptedAt: null, revokedAt: null } })
    : null;
  if (!invite) throw new TeamError("That email and code don't match an open invitation.", 400, "INVITE_INVALID");
  if (invite.expiresAt.getTime() < Date.now())
    throw new TeamError("This invitation has expired. Ask the admin who invited you to send a new code.", 400, "INVITE_EXPIRED");
  return invite;
}

export const checkAdminInvite = handle("checkAdminInvite", async (req, res) => {
  const invite = await openInvite(req.body?.email, req.body?.code);
  res.json({ name: invite.name, adminRole: invite.adminRole, require2fa: invite.require2fa });
});

export const acceptAdminInvite = handle("acceptAdminInvite", async (req, res) => {
  const invite = await openInvite(req.body?.email, req.body?.code);
  const name = (typeof req.body?.name === "string" && req.body.name.trim().slice(0, 80)) || invite.name;
  const password = String(req.body?.password ?? "");
  const check = validatePassword(password);
  if (!check.valid) return res.status(400).json({ message: "Password does not meet requirements", errors: check.errors });

  if (await prisma.user.findUnique({ where: { email: invite.email }, select: { id: true } }))
    throw new TeamError("This email already has an account. Ask the admin who invited you to use a different email.", 409);

  const hashed = await bcrypt.hash(password, 12);
  const userId = await prisma.$transaction(async (tx) => {
    // Conditional, so the same code can't be used twice at once.
    const claimed = await tx.adminInvite.updateMany({ where: { id: invite.id, acceptedAt: null, revokedAt: null }, data: { acceptedAt: new Date() } });
    if (!claimed.count) throw new TeamError("This invitation has already been used.", 409, "INVITE_INVALID");
    const user = await tx.user.create({
      data: {
        email: invite.email, name, password: hashed, role: "ADMIN", isVerified: true, authProvider: "email",
        adminProfile: {
          create: { adminRole: invite.adminRole, permissions: invite.permissions, require2fa: invite.require2fa, invitedById: invite.invitedById },
        },
      },
    });
    return user.id;
  });
  await audit(invite.invitedById, "ADMIN_JOINED", userId, { email: invite.email, adminRole: invite.adminRole });

  const result = await signInOrSetup(userId, req.body?.trustToken);
  res.status(result.status).json(result.body);
});

// ── Required two-step setup (with a setup token, before any session) ──
async function setupUser(token: unknown) {
  let id: string;
  try {
    id = verifySetupToken(String(token ?? ""));
  } catch {
    throw new TeamError("This setup has expired. Please sign in again.", 400, "SETUP_EXPIRED");
  }
  const user = await prisma.user.findUnique({ where: { id }, include: sessionInclude });
  if (!user || user.role !== "ADMIN" || !user.isActive || user.isDeleted)
    throw new TeamError("This setup is no longer valid. Please sign in again.", 400, "SETUP_EXPIRED");
  if (methodsOf(await getSecurity(id)).length)
    throw new TeamError("Two-step verification is already on. Please sign in again.", 400, "SETUP_EXPIRED");
  return user;
}

export const setupTotpStart = handle("setupTotpStart", async (req, res) => {
  const user = await setupUser(req.body?.setupToken);
  const secret = generateTotpSecret();
  await prisma.userSecurity.upsert({
    where: { userId: user.id },
    update: { totpPending: encryptSecret(secret) },
    create: { userId: user.id, totpPending: encryptSecret(secret) },
  });
  const url = otpauthUrl(secret, user.email);
  res.json({ secret, qr: await QRCode.toDataURL(url, { margin: 1, width: 360 }) });
});

export const setupTotpConfirm = handle("setupTotpConfirm", async (req, res) => {
  const user = await setupUser(req.body?.setupToken);
  const security = await getSecurity(user.id);
  if (!security?.totpPending) throw new TeamError("Please start the authenticator setup again.");
  const step = matchTotp(decryptSecret(security.totpPending), String(req.body?.code ?? "").replace(/\s/g, ""), null);
  if (step === null) throw new TeamError("That code is incorrect. Please check the app and try again.");
  const { codes, hashes } = newRecoveryCodes();
  await prisma.userSecurity.update({
    where: { userId: user.id },
    data: { totpEnabled: true, totpSecret: security.totpPending, totpPending: null, totpLastStep: step, recoveryCodes: hashes },
  });
  const { trustToken } = await rememberDevice(user.id, req.body?.device, { verified: true });
  res.json({ ...buildSession(user), trustToken, recoveryCodes: codes });
});

export const setupEmailSend = handle("setupEmailSend", async (req, res) => {
  const user = await setupUser(req.body?.setupToken);
  await sendEmailCode(user);
  res.json({ message: "A verification code has been sent to your email." });
});

export const setupEmailConfirm = handle("setupEmailConfirm", async (req, res) => {
  const user = await setupUser(req.body?.setupToken);
  await verifyCode(user.id, req.body?.code);
  await prisma.userSecurity.update({ where: { userId: user.id }, data: { emailEnabled: true } });
  const { trustToken } = await rememberDevice(user.id, req.body?.device, { verified: true });
  res.json({ ...buildSession(user), trustToken });
});
