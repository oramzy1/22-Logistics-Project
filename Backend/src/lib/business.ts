// Business accounts: the company owner plus invited staff ("delegates").
//
// Roles and access:
//   OWNER    the account that created the business (BusinessProfile.user)
//   ADMIN    manage staff; see all company schedules, reports, usage, invoices
//   MANAGER  see their department's schedules, reports, usage, invoices
//   STAFF    schedule rides; see their own schedules and invoices
// A member's Company Trips store businessId, memberId and department, which is
// what reports group by. Their Personal Trips store none of these, so they
// never reach company schedules, reports, invoices, usage or limits.
import crypto from "crypto";
import { MemberRole, Prisma } from "@prisma/client";
import prisma from "./prisma";

export type BusinessRole = "OWNER" | MemberRole;

export type BusinessContext = {
  userId: string;
  businessId: string;
  /** The company owner's user id (their pre-staff-feature trips belong to the company too). */
  ownerUserId: string;
  companyName: string;
  logoUrl: string | null;
  role: BusinessRole;
  memberId: string | null;
  department: string | null;
  monthlyLimit: number | null;
};

export class BusinessError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export const canManageTeam = (role: BusinessRole) => role === "OWNER" || role === "ADMIN";
export const canViewCompany = (role: BusinessRole) => role === "OWNER" || role === "ADMIN";

/** The company this user schedules for, and their role in it (null = not a business user). */
export async function getBusinessContext(userId: string): Promise<BusinessContext | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      role: true,
      businessProfile: { select: { id: true, companyName: true, logoUrl: true } },
      memberships: {
        where: { status: "ACTIVE" },
        select: {
          id: true, role: true, department: true, monthlyLimit: true,
          business: { select: { id: true, userId: true, companyName: true, logoUrl: true, user: { select: { isActive: true, isDeleted: true } } } },
        },
        take: 1,
      },
    },
  });
  if (!user) return null;
  if (user.role === "BUSINESS" && user.businessProfile) {
    const b = user.businessProfile;
    return {
      userId, businessId: b.id, ownerUserId: userId, companyName: b.companyName, logoUrl: b.logoUrl ?? null,
      role: "OWNER", memberId: null, department: null, monthlyLimit: null,
    };
  }
  const m = user.memberships[0];
  // A deactivated / deleted company account switches its staff off too.
  if (!m || !m.business.user.isActive || m.business.user.isDeleted) return null;
  return {
    userId, businessId: m.business.id, ownerUserId: m.business.userId, companyName: m.business.companyName, logoUrl: m.business.logoUrl ?? null,
    role: m.role, memberId: m.id, department: m.department ?? null, monthlyLimit: m.monthlyLimit ?? null,
  };
}

/**
 * Which company bookings this person may see. Company-wide also covers the
 * owner's business-mode trips from before staff accounts existed (rideType
 * BUSINESS, no businessId); trips the owner makes in Individual Mode are
 * rideType INDIVIDUAL and stay personal.
 */
export function bookingScope(ctx: BusinessContext): Prisma.BookingWhereInput {
  if (canViewCompany(ctx.role))
    return {
      OR: [
        { businessId: ctx.businessId },
        { businessId: null, customerId: ctx.ownerUserId, rideType: "BUSINESS" },
      ],
    };
  if (ctx.role === "MANAGER" && ctx.department)
    return { businessId: ctx.businessId, OR: [{ department: ctx.department }, { customerId: ctx.userId }] };
  return { businessId: ctx.businessId, customerId: ctx.userId };
}

/**
 * Who a new booking belongs to. Owners: their account mode decides. Staff:
 * the "Company Trip" / "Personal Trip" choice (older app builds don't send
 * it and keep booking company trips).
 */
export function resolveTripProfile(
  ctx: BusinessContext | null,
  tripProfile: unknown,
): { business: BusinessContext | null; error?: string } {
  if (tripProfile === "PERSONAL" && ctx?.memberId) return { business: null };
  if (tripProfile === "COMPANY" && !ctx)
    return {
      business: null,
      error: "You no longer have access to schedule company trips. Please select Personal Trip or contact your company administrator.",
    };
  return { business: ctx };
}

/** Which members this person may see in usage/report breakdowns. */
export function memberScope(ctx: BusinessContext): Prisma.BusinessMemberWhereInput {
  if (canViewCompany(ctx.role)) return { businessId: ctx.businessId };
  if (ctx.role === "MANAGER" && ctx.department) return { businessId: ctx.businessId, department: ctx.department };
  return { businessId: ctx.businessId, userId: ctx.userId };
}

// ── Account mode rules ─────────────────────────────────────────
type ProfileLike = {
  companyName?: string | null;
  companyEmail?: string | null;
  companyAddress?: string | null;
  companyPhone?: string | null;
} | null | undefined;

/** A business profile with the details a company account needs (older quick-switch profiles lack them). */
export const isBusinessProfileComplete = (p: ProfileLike) =>
  !!p && [p.companyName, p.companyEmail, p.companyAddress, p.companyPhone].every((v) => typeof v === "string" && v.trim().length > 0);

/** Active or suspended staff membership; it ties the account to that company. */
export const staffMembershipOf = (userId: string) =>
  prisma.businessMember.findFirst({
    where: { userId, status: { in: ["ACTIVE", "SUSPENDED"] } },
    select: { id: true, business: { select: { companyName: true } } },
  });

export const staffCantOwnMessage = (companyName: string) =>
  `This account is staff of ${companyName}, so it can't become a business account. ` +
  `It can once the company removes you (or you leave), or you can register your business with a different email.`;

// ── Invitation codes ───────────────────────────────────────────
// 8 characters, no look-alikes (0/O, 1/I/L). Stored hashed; valid 7 days.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const INVITE_TTL_DAYS = 7;

export function generateInviteCode(): string {
  let code = "";
  for (let i = 0; i < 8; i++) code += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return code;
}
export const normalizeInviteCode = (code: unknown) =>
  typeof code === "string" ? code.toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
export const hashInviteCode = (code: string) =>
  crypto.createHash("sha256").update(normalizeInviteCode(code)).digest("hex");
export const inviteExpiry = (from = new Date()) => new Date(from.getTime() + INVITE_TTL_DAYS * 86_400_000);

export const normalizeEmail = (email: unknown) => (typeof email === "string" ? email.trim().toLowerCase() : "");

// ── Calendar months in Nigerian time (WAT = UTC+1, no DST) ─────
const WAT_OFFSET_MS = 60 * 60 * 1000;

/** "YYYY-MM" for the month containing `date`, in Lagos time. */
export function monthKey(date = new Date()): string {
  const d = new Date(date.getTime() + WAT_OFFSET_MS);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** [start, end) of a "YYYY-MM" month in Lagos time. Invalid input → current month. */
export function monthRange(key?: unknown): { key: string; start: Date; end: Date } {
  const k = typeof key === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(key) ? key : monthKey();
  const [y, m] = k.split("-").map(Number);
  const start = new Date(Date.UTC(y, m - 1, 1) - WAT_OFFSET_MS);
  const end = new Date(Date.UTC(y, m, 1) - WAT_OFFSET_MS);
  return { key: k, start, end };
}

/** Paid company spend by a member in the month containing `at`. */
export async function memberSpendThisMonth(memberId: string, at = new Date()): Promise<number> {
  const { start, end } = monthRange(monthKey(at));
  const r = await prisma.booking.aggregate({
    where: { memberId, paymentStatus: "PAID", createdAt: { gte: start, lt: end } },
    _sum: { totalAmount: true },
  });
  return r._sum.totalAmount ?? 0;
}
