// Business accounts: staff (delegates), company schedules, reports, monthly
// usage and invoices. Access rules live in lib/business.ts.
import { BookingStatus, MemberRole, MemberStatus, Prisma } from "@prisma/client";
import { Response } from "express";
import prisma from "../lib/prisma";
import { AuthRequest } from "../middlewares/auth.middleware";
import { createNotification } from "../lib/notifications";
import { sendBusinessInviteEmail } from "../lib/email.service";
import { isEnum } from "../lib/enums";
import {
  BusinessContext,
  BusinessError,
  bookingScope,
  canManageTeam,
  canViewCompany,
  generateInviteCode,
  getBusinessContext,
  hashInviteCode,
  inviteExpiry,
  isBusinessProfileComplete,
  memberScope,
  monthRange,
  normalizeEmail,
  normalizeInviteCode,
} from "../lib/business";

const MEMBER_ROLE_LABEL: Record<MemberRole, string> = { ADMIN: "an Administrator", MANAGER: "a Manager", STAFF: "a Staff member" };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MANAGEABLE_ROLES: MemberRole[] = ["ADMIN", "MANAGER", "STAFF"];

const fail = (res: Response, error: unknown) => {
  if (error instanceof BusinessError) return res.status(error.status).json({ message: error.message });
  console.error("Business API error:", error instanceof Error ? error.message : error);
  return res.status(500).json({ message: "Server error" });
};

async function requireContext(req: AuthRequest): Promise<BusinessContext> {
  const ctx = await getBusinessContext(req.user!.id);
  if (!ctx) throw new BusinessError("This feature is for business accounts.", 403);
  return ctx;
}

const cleanText = (v: unknown, max = 60) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");
const parseLimit = (v: unknown): number | null | undefined => {
  if (v === undefined) return undefined;
  if (v === null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) throw new BusinessError("Monthly limit must be a positive amount, or empty for no limit");
  return Math.round(n);
};

const memberSelect = {
  id: true, email: true, name: true, role: true, department: true, monthlyLimit: true,
  status: true, inviteExpiresAt: true, joinedAt: true, createdAt: true,
  user: { select: { id: true, phone: true, avatarUrl: true } },
} satisfies Prisma.BusinessMemberSelect;

// ── Who am I in a company ─────────────────────────────────────
export const getMyBusiness = async (req: AuthRequest, res: Response) => {
  try {
    const [ctx, profile] = await Promise.all([
      getBusinessContext(req.user!.id),
      prisma.businessProfile.findUnique({
        where: { userId: req.user!.id },
        select: { companyName: true, companyEmail: true, companyAddress: true, companyPhone: true },
      }),
    ]);
    // ownsBusiness: has company details on file (in either mode) → can't be invited as staff.
    const ownsBusiness = isBusinessProfileComplete(profile);
    if (!ctx) return res.json({ business: null, ownsBusiness });
    res.json({
      ownsBusiness,
      business: {
        ...ctx,
        permissions: {
          manageTeam: canManageTeam(ctx.role),
          viewCompany: canViewCompany(ctx.role),
          viewDepartment: ctx.role === "MANAGER" && !!ctx.department,
        },
      },
    });
  } catch (e) {
    fail(res, e);
  }
};

const pendingInviteWhere = (user: { id: string; email: string }): Prisma.BusinessMemberWhereInput => ({
  OR: [{ userId: user.id }, { email: normalizeEmail(user.email) }],
  status: "INVITED",
  inviteExpiresAt: { gt: new Date() },
});

/** Pending invitations attached to this account (or sent to its email). */
export const getMyInvitations = async (req: AuthRequest, res: Response) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { id: true, email: true } });
    if (!user) return res.status(404).json({ message: "User not found" });
    const invites = await prisma.businessMember.findMany({
      where: pendingInviteWhere(user),
      select: {
        id: true, role: true, department: true, inviteExpiresAt: true,
        business: { select: { companyName: true, logoUrl: true } },
        invitedBy: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
    });
    res.json(invites);
  } catch (e) {
    fail(res, e);
  }
};

// ── Joining / leaving ─────────────────────────────────────────
type Joiner = { id: string; email: string; name: string; role: string; isVerified: boolean };

/** Who may become staff: an Individual account with no company of its own and no other company. */
async function assertCanJoin(user: Joiner) {
  if (user.role !== "INDIVIDUAL")
    throw new BusinessError(
      user.role === "BUSINESS"
        ? "Business accounts can't join a company as staff. Use a different email for your staff account."
        : "This account type can't join a company.",
      403,
    );
  const profile = await prisma.businessProfile.findUnique({
    where: { userId: user.id },
    select: { companyName: true, companyEmail: true, companyAddress: true, companyPhone: true },
  });
  if (isBusinessProfileComplete(profile))
    throw new BusinessError(
      "This account has its own business profile, so it can't also be a company's staff. Use a different email for your staff account.",
      403,
    );
  if (await getBusinessContext(user.id))
    throw new BusinessError("You're already part of a company. Leave it first to join another.", 409);
}

/** Turns a pending invitation into an active membership (atomically) and tells the company. */
async function activateInvite(
  user: Joiner,
  invite: { id: string; role: MemberRole; invitedById: string; inviteExpiresAt: Date | null; business: { companyName: string; userId: string } },
) {
  if (!invite.inviteExpiresAt || invite.inviteExpiresAt < new Date())
    throw new BusinessError("This invitation has expired. Ask your company administrator to resend it.", 410);
  const { count } = await prisma.businessMember.updateMany({
    where: { id: invite.id, status: "INVITED" },
    data: { status: "ACTIVE", userId: user.id, joinedAt: new Date(), inviteCodeHash: null, inviteExpiresAt: null },
  });
  if (count !== 1) throw new BusinessError("This invitation has already been used.", 409);
  await Promise.all(
    [...new Set([invite.invitedById, invite.business.userId])].map((uid) =>
      createNotification(uid, "New Staff Member", `${user.name} joined ${invite.business.companyName} as ${MEMBER_ROLE_LABEL[invite.role]}.`, "BUSINESS_MEMBER"),
    ),
  );
  return getBusinessContext(user.id);
}

const joinerSelect = { id: true, email: true, name: true, role: true, isVerified: true } as const;
const inviteInclude = { business: { select: { companyName: true, userId: true } } } as const;

/** Join with the 8-character code from the invitation email. */
export const joinBusiness = async (req: AuthRequest, res: Response) => {
  try {
    const code = normalizeInviteCode(req.body?.code);
    if (code.length !== 8) throw new BusinessError("Enter the 8-character invitation code from your email.");
    const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: joinerSelect });
    if (!user) throw new BusinessError("User not found", 404);
    await assertCanJoin(user);

    const invite = await prisma.businessMember.findFirst({
      where: { ...pendingInviteWhere(user), inviteExpiresAt: undefined, inviteCodeHash: hashInviteCode(code) },
      include: inviteInclude,
    });
    // Same message whether the code is wrong or belongs to another email.
    if (!invite) throw new BusinessError("Invalid invitation code. Make sure you signed in with the email the invite was sent to.");
    const business = await activateInvite(user, invite);
    res.json({ message: `You've joined ${invite.business.companyName}`, business });
  } catch (e) {
    fail(res, e);
  }
};

/**
 * Accept an invitation attached to this account without typing the code.
 * Safe because the invite is tied to this (verified) account or its email.
 */
export const acceptInvitation = async (req: AuthRequest, res: Response) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: joinerSelect });
    if (!user) throw new BusinessError("User not found", 404);
    if (!user.isVerified) throw new BusinessError("Verify your email first, or use the code from the invitation email.", 403);
    await assertCanJoin(user);
    const invite = await prisma.businessMember.findFirst({
      where: { ...pendingInviteWhere(user), inviteExpiresAt: undefined, id: req.params.id },
      include: inviteInclude,
    });
    if (!invite) throw new BusinessError("Invitation not found", 404);
    const business = await activateInvite(user, invite);
    res.json({ message: `You've joined ${invite.business.companyName}`, business });
  } catch (e) {
    fail(res, e);
  }
};

export const declineInvitation = async (req: AuthRequest, res: Response) => {
  try {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { id: true, email: true, name: true } });
    if (!user) throw new BusinessError("User not found", 404);
    const invite = await prisma.businessMember.findFirst({
      where: { ...pendingInviteWhere(user), inviteExpiresAt: undefined, id: req.params.id },
      include: inviteInclude,
    });
    if (!invite) throw new BusinessError("Invitation not found", 404);
    await prisma.businessMember.update({
      where: { id: invite.id },
      data: { status: "REMOVED", userId: null, inviteCodeHash: null, inviteExpiresAt: null },
    });
    await createNotification(
      invite.invitedById,
      "Invitation Declined",
      `${user.name} declined the invitation to join ${invite.business.companyName}.`,
      "BUSINESS_MEMBER",
    );
    res.json({ message: "Invitation declined" });
  } catch (e) {
    fail(res, e);
  }
};

export const leaveBusiness = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await requireContext(req);
    if (!ctx.memberId) throw new BusinessError("The company owner can't leave the company.", 400);
    await prisma.businessMember.update({ where: { id: ctx.memberId }, data: { status: "REMOVED" } });
    res.json({ message: `You've left ${ctx.companyName}` });
  } catch (e) {
    fail(res, e);
  }
};

// ── Team management ───────────────────────────────────────────
export const listMembers = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await requireContext(req);
    if (!canManageTeam(ctx.role) && ctx.role !== "MANAGER") throw new BusinessError("You don't have access to the team list.", 403);
    const members = await prisma.businessMember.findMany({
      where: { ...memberScope(ctx), status: { not: "REMOVED" } },
      select: memberSelect,
      orderBy: [{ status: "asc" }, { name: "asc" }],
    });
    const departments = await prisma.businessMember.findMany({
      where: { businessId: ctx.businessId, department: { not: null }, status: { not: "REMOVED" } },
      distinct: ["department"],
      select: { department: true },
    });
    res.json({ members, departments: departments.map((d) => d.department).filter(Boolean) });
  } catch (e) {
    fail(res, e);
  }
};

function assertCanAssignRole(ctx: BusinessContext, role: MemberRole) {
  if (role === "ADMIN" && ctx.role !== "OWNER") throw new BusinessError("Only the company owner can add administrators.", 403);
}

async function sendInvite(memberId: string, inviterName: string) {
  const code = generateInviteCode();
  const expiresAt = inviteExpiry();
  const m = await prisma.businessMember.update({
    where: { id: memberId },
    data: { status: "INVITED", inviteCodeHash: hashInviteCode(code), inviteExpiresAt: expiresAt },
    include: { business: { select: { companyName: true } } },
  });
  await sendBusinessInviteEmail(m.email, {
    name: m.name, companyName: m.business.companyName, inviterName, role: m.role, department: m.department, code, expiresAt,
  });
  return m;
}

export const inviteMember = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await requireContext(req);
    if (!canManageTeam(ctx.role)) throw new BusinessError("Only company administrators can invite staff.", 403);

    const email = normalizeEmail(req.body?.email);
    const name = cleanText(req.body?.name);
    const department = cleanText(req.body?.department) || null;
    const role: MemberRole = isEnum(MemberRole, req.body?.role) ? req.body.role : "STAFF";
    const monthlyLimit = parseLimit(req.body?.monthlyLimit) ?? null;
    if (!name) throw new BusinessError("Enter the staff member's name.");
    if (!EMAIL_RE.test(email)) throw new BusinessError("Enter a valid email address.");
    assertCanAssignRole(ctx, role);
    if (role === "MANAGER" && !department) throw new BusinessError("Managers need a department.");

    const [inviter, owner, existingUser] = await Promise.all([
      prisma.user.findUnique({ where: { id: ctx.userId }, select: { name: true } }),
      prisma.businessProfile.findUnique({ where: { id: ctx.businessId }, select: { user: { select: { email: true } } } }),
      prisma.user.findFirst({
        where: { email: { equals: email, mode: "insensitive" } },
        select: {
          id: true, role: true,
          businessProfile: { select: { companyName: true, companyEmail: true, companyAddress: true, companyPhone: true } },
          memberships: { where: { status: { in: ["ACTIVE", "SUSPENDED"] } }, select: { businessId: true }, take: 1 },
        },
      }),
    ]);
    if (normalizeEmail(owner?.user.email) === email) throw new BusinessError("That's the company owner's email.");
    if (existingUser) {
      // A business owner's account stays a business account; staff need their own.
      if (existingUser.role === "BUSINESS" || isBusinessProfileComplete(existingUser.businessProfile))
        throw new BusinessError("That email belongs to a business account. Invite a different email for this staff member.");
      if (existingUser.role !== "INDIVIDUAL") throw new BusinessError("That email can't be added as staff.");
      if (existingUser.memberships.length && existingUser.memberships[0].businessId !== ctx.businessId)
        throw new BusinessError("That person is already part of another company.", 409);
    }

    const existing = await prisma.businessMember.findUnique({
      where: { businessId_email: { businessId: ctx.businessId, email } },
    });
    if (existing && (existing.status === "ACTIVE" || existing.status === "SUSPENDED"))
      throw new BusinessError("This person is already on your team.", 409);

    const member = existing
      ? await prisma.businessMember.update({
          where: { id: existing.id },
          data: { name, role, department, monthlyLimit, invitedById: ctx.userId, userId: existingUser?.id ?? null, joinedAt: null },
        })
      : await prisma.businessMember.create({
          // Existing account: the invitation is attached to it right away
          // (shows in their app to accept with one tap).
          data: { businessId: ctx.businessId, email, name, role, department, monthlyLimit, invitedById: ctx.userId, userId: existingUser?.id ?? null },
        });
    await sendInvite(member.id, inviter?.name ?? ctx.companyName);
    if (existingUser)
      await createNotification(
        existingUser.id,
        "Company Invitation",
        `${ctx.companyName} has invited you to join as ${MEMBER_ROLE_LABEL[role]}. Go to Account → Join a Company to respond.`,
        "BUSINESS_MEMBER",
      );
    const saved = await prisma.businessMember.findUnique({ where: { id: member.id }, select: memberSelect });
    res.status(201).json({ message: `Invitation sent to ${email}`, member: saved });
  } catch (e) {
    fail(res, e);
  }
};

async function findManagedMember(ctx: BusinessContext, id: string) {
  const m = await prisma.businessMember.findFirst({ where: { id, businessId: ctx.businessId, status: { not: "REMOVED" } } });
  if (!m) throw new BusinessError("Staff member not found", 404);
  if (m.role === "ADMIN" && ctx.role !== "OWNER") throw new BusinessError("Only the company owner can change administrators.", 403);
  if (m.id === ctx.memberId) throw new BusinessError("You can't change your own access.", 403);
  return m;
}

export const updateMember = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await requireContext(req);
    if (!canManageTeam(ctx.role)) throw new BusinessError("Only company administrators can change staff access.", 403);
    const m = await findManagedMember(ctx, req.params.id);

    const data: Prisma.BusinessMemberUpdateInput = {};
    if (req.body?.role !== undefined) {
      if (!isEnum(MemberRole, req.body.role) || !MANAGEABLE_ROLES.includes(req.body.role)) throw new BusinessError("Invalid role");
      assertCanAssignRole(ctx, req.body.role);
      data.role = req.body.role;
    }
    if (req.body?.department !== undefined) data.department = cleanText(req.body.department) || null;
    const limit = parseLimit(req.body?.monthlyLimit);
    if (limit !== undefined) data.monthlyLimit = limit;
    const finalRole = (data.role as MemberRole | undefined) ?? m.role;
    const finalDept = data.department !== undefined ? data.department : m.department;
    if (finalRole === "MANAGER" && !finalDept) throw new BusinessError("Managers need a department.");
    if (req.body?.status !== undefined) {
      const st = req.body.status as MemberStatus;
      if (st !== "ACTIVE" && st !== "SUSPENDED") throw new BusinessError("Status must be ACTIVE or SUSPENDED");
      if (m.status === "INVITED") throw new BusinessError("This person hasn't accepted the invitation yet.");
      data.status = st;
    }
    const member = await prisma.businessMember.update({ where: { id: m.id }, data, select: memberSelect });
    if (m.userId && data.status && data.status !== m.status) {
      await createNotification(
        m.userId,
        data.status === "SUSPENDED" ? "Company Access Suspended" : "Company Access Restored",
        data.status === "SUSPENDED"
          ? `Your administrator has suspended your access to schedule trips for ${ctx.companyName}. You can still schedule personal trips.`
          : `You can now schedule trips for ${ctx.companyName} again.`,
        "BUSINESS_MEMBER",
      );
    }
    res.json({ message: "Staff member updated", member });
  } catch (e) {
    fail(res, e);
  }
};

export const removeMember = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await requireContext(req);
    if (!canManageTeam(ctx.role)) throw new BusinessError("Only company administrators can remove staff.", 403);
    const m = await findManagedMember(ctx, req.params.id);
    await prisma.businessMember.update({
      where: { id: m.id },
      data: { status: "REMOVED", inviteCodeHash: null, inviteExpiresAt: null },
    });
    if (m.userId)
      await createNotification(m.userId, "Company Access Removed", `You can no longer schedule trips for ${ctx.companyName}. You can still schedule personal trips.`, "BUSINESS_MEMBER");
    res.json({ message: "Staff member removed" });
  } catch (e) {
    fail(res, e);
  }
};

export const resendInvite = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await requireContext(req);
    if (!canManageTeam(ctx.role)) throw new BusinessError("Only company administrators can send invitations.", 403);
    const m = await findManagedMember(ctx, req.params.id);
    if (m.status !== "INVITED") throw new BusinessError("This person has already joined.");
    const inviter = await prisma.user.findUnique({ where: { id: ctx.userId }, select: { name: true } });
    await sendInvite(m.id, inviter?.name ?? ctx.companyName);
    res.json({ message: `New invitation sent to ${m.email}` });
  } catch (e) {
    fail(res, e);
  }
};

// ── Schedules, reports, usage, invoices ───────────────────────
const scheduleSelect = {
  id: true, trackingId: true, status: true, paymentStatus: true, packageType: true, airportService: true,
  multiDayTripType: true, duration: true, pickupAddress: true, dropoffAddress: true, scheduledAt: true,
  acceptedByDriverAt: true, arrivedAt: true, startedAt: true, completedAt: true, expectedDropoffAt: true,
  totalAmount: true, discountAmount: true, fuelAddOnAmount: true, fuelLitres: true, addOns: true,
  department: true, createdAt: true, paymentRef: true,
  customer: { select: { id: true, name: true, email: true } },
  member: { select: { id: true, name: true, role: true } },
  driver: { select: { name: true, phone: true, driverProfile: { select: { vehicleType: true, plateNumber: true, vehicleColor: true } } } },
} satisfies Prisma.BookingSelect;

function scheduleFilters(ctx: BusinessContext, q: AuthRequest["query"]): Prisma.BookingWhereInput {
  const { start, end } = monthRange(q.month);
  const where: Prisma.BookingWhereInput = {
    AND: [
      bookingScope(ctx),
      { createdAt: { gte: start, lt: end } },
      // Unpaid drafts older than 30 min are abandoned checkouts, not schedules.
      { NOT: { paymentStatus: "UNPAID", createdAt: { lt: new Date(Date.now() - 30 * 60 * 1000) } } },
    ],
  };
  const and = where.AND as Prisma.BookingWhereInput[];
  if (isEnum(BookingStatus, q.status)) and.push({ status: q.status });
  if (typeof q.memberId === "string" && q.memberId) and.push({ memberId: q.memberId });
  if (typeof q.department === "string" && q.department) and.push({ department: q.department });
  return where;
}

export const listSchedules = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await requireContext(req);
    const where = scheduleFilters(ctx, req.query);
    const page = Math.max(1, Number(req.query.page) || 1);
    const [schedules, total] = await Promise.all([
      prisma.booking.findMany({ where, select: scheduleSelect, orderBy: { scheduledAt: "desc" }, skip: (page - 1) * 30, take: 30 }),
      prisma.booking.count({ where }),
    ]);
    res.json({ schedules, total, page, pageSize: 30 });
  } catch (e) {
    fail(res, e);
  }
};

export const getScheduleReport = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await requireContext(req);
    const schedule = await prisma.booking.findFirst({
      where: { AND: [bookingScope(ctx), { id: req.params.id }] },
      select: {
        ...scheduleSelect,
        stops: { select: { stopOrder: true, address: true, arrivedAt: true }, orderBy: { stopOrder: "asc" } },
        extensions: { where: { paymentStatus: "PAID" }, select: { hours: true, amount: true, createdAt: true } },
        upgrade: { select: { airportService: true, upgradeAmount: true, paymentStatus: true } },
      },
    });
    if (!schedule) throw new BusinessError("Schedule not found", 404);
    res.json(schedule);
  } catch (e) {
    fail(res, e);
  }
};

/** Report rows for a month: schedule, staff, department, driver, stops, timestamps, amount, fuel. */
export const getReports = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await requireContext(req);
    const { key } = monthRange(req.query.month);
    const rows = await prisma.booking.findMany({
      where: { AND: [scheduleFilters(ctx, req.query), { paymentStatus: "PAID" }] },
      select: {
        ...scheduleSelect,
        stops: { select: { stopOrder: true, address: true, arrivedAt: true }, orderBy: { stopOrder: "asc" } },
      },
      orderBy: { scheduledAt: "asc" },
      take: 500,
    });
    res.json({ month: key, companyName: ctx.companyName, rows });
  } catch (e) {
    fail(res, e);
  }
};

export const getUsage = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await requireContext(req);
    const { key, start, end } = monthRange(req.query.month);
    const paid = await prisma.booking.findMany({
      where: { AND: [bookingScope(ctx), { paymentStatus: "PAID", createdAt: { gte: start, lt: end } }] },
      select: {
        totalAmount: true, fuelAddOnAmount: true, fuelLitres: true, status: true, department: true,
        customerId: true, memberId: true, customer: { select: { name: true } },
      },
    });
    const members = await prisma.businessMember.findMany({
      where: { ...memberScope(ctx), status: { in: ["ACTIVE", "SUSPENDED"] } },
      select: { id: true, name: true, department: true, monthlyLimit: true, userId: true },
    });

    const sum = (xs: typeof paid) => ({
      trips: xs.length,
      completed: xs.filter((b) => b.status === "COMPLETED").length,
      spend: xs.reduce((s, b) => s + b.totalAmount, 0),
      fuelSpend: xs.reduce((s, b) => s + (b.fuelAddOnAmount ?? 0), 0),
      fuelLitres: Math.round(xs.reduce((s, b) => s + (b.fuelLitres ?? 0), 0) * 10) / 10,
    });

    const byDept = new Map<string, typeof paid>();
    for (const b of paid) {
      const d = b.department ?? (b.memberId ? "No department" : "Company owner");
      byDept.set(d, [...(byDept.get(d) ?? []), b]);
    }
    const byPerson = new Map<string, { name: string; rows: typeof paid }>();
    for (const b of paid) {
      const cur = byPerson.get(b.customerId) ?? { name: b.customer.name, rows: [] };
      cur.rows.push(b);
      byPerson.set(b.customerId, cur);
    }
    const staff = members.map((m) => {
      const rows = m.userId ? byPerson.get(m.userId)?.rows.filter((r) => r.memberId === m.id) ?? [] : [];
      const s = sum(rows);
      return {
        memberId: m.id, name: m.name, department: m.department, monthlyLimit: m.monthlyLimit, ...s,
        remaining: m.monthlyLimit != null ? Math.max(0, m.monthlyLimit - s.spend) : null,
      };
    });

    res.json({
      month: key,
      totals: sum(paid),
      departments: [...byDept.entries()].map(([department, rows]) => ({ department, ...sum(rows) })).sort((a, b) => b.spend - a.spend),
      staff: staff.sort((a, b) => b.spend - a.spend),
    });
  } catch (e) {
    fail(res, e);
  }
};

export const getInvoices = async (req: AuthRequest, res: Response) => {
  try {
    const ctx = await requireContext(req);
    const { key } = monthRange(req.query.month);
    const [company, invoices] = await Promise.all([
      prisma.businessProfile.findUnique({
        where: { id: ctx.businessId },
        select: { companyName: true, companyEmail: true, companyAddress: true, companyPhone: true, cacNumber: true, logoUrl: true },
      }),
      prisma.booking.findMany({
        where: { AND: [scheduleFilters(ctx, req.query), { paymentStatus: "PAID" }] },
        select: scheduleSelect,
        orderBy: { createdAt: "asc" },
        take: 500,
      }),
    ]);
    res.json({ month: key, company, invoices, scope: canViewCompany(ctx.role) ? "company" : ctx.role === "MANAGER" ? "department" : "own" });
  } catch (e) {
    fail(res, e);
  }
};
