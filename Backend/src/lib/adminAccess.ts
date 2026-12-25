// Admin roles and what each may open in the dashboard.
// An admin with no AdminProfile row has full access, so accounts from before
// roles existed (and a database without the table yet) keep working.
import type { AdminRole } from "@prisma/client";
import prisma from "./prisma";

/** One per dashboard area. Holding one gives full use of that area. */
export const PERMISSIONS = [
  "dashboard",
  "bookings",
  "drivers",
  "fleet",
  "live_trips",
  "users",
  "payments",
  "promotions",
  "demographics",
  "support",
  "settings",
  "admins",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const ADMIN_ROLES = ["SUPER_ADMIN", "OPERATIONS", "FINANCE", "SUPPORT", "CUSTOM"] as const satisfies readonly AdminRole[];

export const ROLE_PERMISSIONS: Record<AdminRole, readonly Permission[]> = {
  SUPER_ADMIN: PERMISSIONS,
  OPERATIONS: ["dashboard", "bookings", "drivers", "fleet", "live_trips", "users", "support", "demographics"],
  FINANCE: ["dashboard", "bookings", "payments", "promotions", "demographics"],
  SUPPORT: ["dashboard", "bookings", "live_trips", "users", "support"],
  CUSTOM: [],
};

export const isAdminRole = (v: unknown): v is AdminRole => (ADMIN_ROLES as readonly string[]).includes(v as string);

/** Keeps only known permissions, without repeats. */
export const cleanPermissions = (v: unknown): Permission[] =>
  Array.isArray(v) ? PERMISSIONS.filter((p) => v.includes(p)) : [];

export const permissionsFor = (role: AdminRole, custom: readonly string[]): Permission[] =>
  role === "CUSTOM" ? cleanPermissions(custom) : [...ROLE_PERMISSIONS[role]];

export type AdminAccess = {
  adminRole: AdminRole;
  permissions: Permission[];
  require2fa: boolean;
};

const FULL: AdminAccess = { adminRole: "SUPER_ADMIN", permissions: [...PERMISSIONS], require2fa: false };

/** Table not created yet (schema not pushed). */
const isMissingTable = (e: unknown) => (e as { code?: string })?.code === "P2021";

// A short memory so each request doesn't query again. Cleared on every change
// made here; another server instance may lag by up to this long.
const TTL_MS = 15_000;
const cache = new Map<string, { at: number; access: AdminAccess | null }>();
export const forgetAdminAccess = (userId?: string) => (userId ? cache.delete(userId) : cache.clear());

/** Access of an active admin, or null for anyone else (customer, deactivated, deleted). */
export async function getAdminAccess(userId: string): Promise<AdminAccess | null> {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.access;

  const access = await loadAccess(userId);
  cache.set(userId, { at: Date.now(), access });
  return access;
}

async function loadAccess(userId: string): Promise<AdminAccess | null> {
  const base = { role: true, isActive: true, isDeleted: true } as const;
  let user: { role: string; isActive: boolean; isDeleted: boolean; adminProfile?: { adminRole: AdminRole; permissions: string[]; require2fa: boolean } | null } | null;
  try {
    user = await prisma.user.findUnique({ where: { id: userId }, select: { ...base, adminProfile: true } });
  } catch (e) {
    if (!isMissingTable(e)) throw e;
    user = await prisma.user.findUnique({ where: { id: userId }, select: base });
  }
  if (!user || user.role !== "ADMIN" || !user.isActive || user.isDeleted) return null;
  const p = user.adminProfile;
  if (!p) return FULL;
  return { adminRole: p.adminRole, permissions: permissionsFor(p.adminRole, p.permissions), require2fa: p.require2fa };
}

/** Active admins who can manage other admins, counting accounts without a profile. */
export async function countAdminManagers(excludeUserId?: string): Promise<number> {
  const admins = await prisma.user.findMany({
    where: { role: "ADMIN", isActive: true, isDeleted: false, ...(excludeUserId ? { id: { not: excludeUserId } } : {}) },
    select: { adminProfile: { select: { adminRole: true, permissions: true } } },
  });
  return admins.filter((a) => !a.adminProfile || permissionsFor(a.adminProfile.adminRole, a.adminProfile.permissions).includes("admins")).length;
}

/** Whether this admin must keep two-step verification on. */
export async function mustKeepTwoFactor(userId: string): Promise<boolean> {
  return (await getAdminAccess(userId))?.require2fa ?? false;
}
