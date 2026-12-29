// What the apps receive after a successful sign-in, whichever way it happened.
import type { Prisma } from "@prisma/client";
import { signAuthToken } from "./jwt";

export const sessionInclude = { driverProfile: true, businessProfile: true } satisfies Prisma.UserInclude;
export type SessionUser = Prisma.UserGetPayload<{ include: typeof sessionInclude }>;

/** "Stay signed in" choices in the apps, in days. 0 = sign in every time the app opens. */
export const SESSION_DAY_OPTIONS = [0, 1, 7, 14, 30, 90];

/**
 * How long a sign-in lasts. Admins: always 8 hours. App users choose; with
 * "every time" the app drops the session when it closes, and the token itself
 * only lasts 12 hours in case the app is left open.
 */
export function sessionLifetime(role: string, sessionDays: number | null | undefined): string {
  if (role === "ADMIN") return "8h";
  const days = SESSION_DAY_OPTIONS.includes(sessionDays ?? 1) ? (sessionDays ?? 1) : 1;
  return days === 0 ? "12h" : `${days}d`;
}

export const sessionToken = (user: { id: string; role: string; sessionDays?: number | null }) =>
  signAuthToken({ id: user.id, role: user.role }, sessionLifetime(user.role, user.sessionDays));

export function buildSession(user: SessionUser) {
  // Extra steps the app still has to ask for
  const needsLicenseUpload = user.role === "DRIVER" && !user.driverProfile?.licenseImageUrl;
  const needsBusinessProfile = user.role === "BUSINESS" && !user.businessProfile;
  return {
    token: sessionToken(user),
    sessionDays: user.sessionDays,
    needsProfileCompletion: needsLicenseUpload || needsBusinessProfile,
    needsLicenseUpload,
    needsBusinessProfile,
    user: {
      id: user.id,
      email: user.email,
      phone: user.phone,
      name: user.name,
      role: user.role,
      authProvider: user.authProvider,
      avatarUrl: user.avatarUrl ?? null,
      isActive: user.isActive,
      isVerified: user.isVerified,
      sessionDays: user.sessionDays,
      businessProfile: user.businessProfile ? { logoUrl: user.businessProfile.logoUrl ?? null } : null,
      driverProfile: user.driverProfile ?? null,
    },
  };
}

/** Each app only signs in its own kind of account; null when allowed. */
export function wrongAppMessage(role: string, appType: unknown): string | null {
  if (appType === "admin-dashboard" && role !== "ADMIN") return "This account is not an admin account.";
  if (appType === "driver-app" && role !== "DRIVER")
    return "This account is not a driver account. Please use the correct app.";
  if (appType === "user-app" && role === "DRIVER") return "Driver accounts must use the Driver app to sign in.";
  return null;
}
