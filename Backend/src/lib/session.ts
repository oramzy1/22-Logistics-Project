// What the apps receive after a successful sign-in, whichever way it happened.
import type { Prisma } from "@prisma/client";
import { signAuthToken } from "./jwt";

export const sessionInclude = { driverProfile: true, businessProfile: true } satisfies Prisma.UserInclude;
export type SessionUser = Prisma.UserGetPayload<{ include: typeof sessionInclude }>;

export function buildSession(user: SessionUser) {
  // Extra steps the app still has to ask for
  const needsLicenseUpload = user.role === "DRIVER" && !user.driverProfile?.licenseImageUrl;
  const needsBusinessProfile = user.role === "BUSINESS" && !user.businessProfile;
  return {
    token: signAuthToken({ id: user.id, role: user.role }, user.role === "ADMIN" ? "8h" : "1d"),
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
