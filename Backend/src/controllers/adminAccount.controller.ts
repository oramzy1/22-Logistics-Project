// An admin's own account in the dashboard: email, and whether the tour was seen.
// Name, photo and password use /api/users; two-step verification uses /api/security.
import bcrypt from "bcryptjs";
import { Response } from "express";
import prisma from "../lib/prisma";
import { generateCode } from "../lib/ids";
import { sendVerificationEmail } from "../lib/email.service";
import { forgetDevices, sha256 } from "../lib/twoFactor";
import { AuthRequest } from "../middlewares/auth.middleware";

const TOUR_SEEN = "VIEW_TOUR";
const serverError = (res: Response, where: string, e: unknown) => {
  console.error(`${where} error:`, e instanceof Error ? e.message : e);
  return res.status(500).json({ message: "Server error" });
};

// Kept in the audit log, so it follows the account to any browser or computer.
export const getTourSeen = async (req: AuthRequest, res: Response) => {
  try {
    const seen = await prisma.adminAuditLog.findFirst({ where: { adminId: req.user!.id, action: TOUR_SEEN }, select: { id: true } });
    res.json({ seen: !!seen });
  } catch (e) {
    serverError(res, "getTourSeen", e);
  }
};

export const markTourSeen = async (req: AuthRequest, res: Response) => {
  try {
    const adminId = req.user!.id;
    const seen = await prisma.adminAuditLog.findFirst({ where: { adminId, action: TOUR_SEEN }, select: { id: true } });
    if (!seen) await prisma.adminAuditLog.create({ data: { adminId, action: TOUR_SEEN, targetType: "USER", targetId: adminId } });
    res.json({ seen: true });
  } catch (e) {
    serverError(res, "markTourSeen", e);
  }
};

/** The address changes only once the code sent to the new one is entered, so a typo can't lock an admin out. */
export const requestAdminEmailChange = async (req: AuthRequest, res: Response) => {
  try {
    const newEmail = String(req.body?.newEmail ?? "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) return res.status(400).json({ message: "Please enter a valid email address" });

    const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { id: true, password: true } });
    if (!user?.password || !(await bcrypt.compare(String(req.body?.password ?? ""), user.password)))
      return res.status(400).json({ message: "Incorrect password" });
    if (await prisma.user.findUnique({ where: { email: newEmail }, select: { id: true } }))
      return res.status(400).json({ message: "Email already in use" });

    const { code, hashed, expiry } = generateCode();
    await prisma.user.update({
      where: { id: user.id },
      data: { pendingEmail: newEmail, pendingEmailToken: hashed, pendingEmailExpiry: expiry },
    });
    await sendVerificationEmail(newEmail, code);
    res.json({ message: `A code was sent to ${newEmail}` });
  } catch (e) {
    serverError(res, "requestAdminEmailChange", e);
  }
};

export const confirmAdminEmailChange = async (req: AuthRequest, res: Response) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { id: true, pendingEmail: true, pendingEmailToken: true, pendingEmailExpiry: true },
    });
    const ok =
      user?.pendingEmail && user.pendingEmailExpiry && user.pendingEmailExpiry > new Date() &&
      user.pendingEmailToken === sha256(String(req.body?.code ?? ""));
    if (!ok) return res.status(400).json({ message: "That code is incorrect or has expired." });

    await prisma.user.update({
      where: { id: user.id },
      data: { email: user.pendingEmail!, pendingEmail: null, pendingEmailToken: null, pendingEmailExpiry: null },
    });
    await forgetDevices(user.id);
    res.json({ message: "Email changed", email: user.pendingEmail });
  } catch (e) {
    if ((e as { code?: string })?.code === "P2002") return res.status(400).json({ message: "Email already in use" });
    serverError(res, "confirmAdminEmailChange", e);
  }
};
