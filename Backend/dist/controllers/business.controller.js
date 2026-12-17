"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getInvoices = exports.getUsage = exports.getReports = exports.getScheduleReport = exports.listSchedules = exports.resendInvite = exports.removeMember = exports.updateMember = exports.inviteMember = exports.listMembers = exports.leaveBusiness = exports.declineInvitation = exports.acceptInvitation = exports.joinBusiness = exports.getMyInvitations = exports.getMyBusiness = void 0;
// Business accounts: staff (delegates), company schedules, reports, monthly
// usage and invoices. Access rules live in lib/business.ts.
const client_1 = require("@prisma/client");
const prisma_1 = __importDefault(require("../lib/prisma"));
const notifications_1 = require("../lib/notifications");
const email_service_1 = require("../lib/email.service");
const enums_1 = require("../lib/enums");
const business_1 = require("../lib/business");
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MANAGEABLE_ROLES = ["ADMIN", "MANAGER", "STAFF"];
const fail = (res, error) => {
    if (error instanceof business_1.BusinessError)
        return res.status(error.status).json({ message: error.message });
    console.error("Business API error:", error instanceof Error ? error.message : error);
    return res.status(500).json({ message: "Server error" });
};
function requireContext(req) {
    return __awaiter(this, void 0, void 0, function* () {
        const ctx = yield (0, business_1.getBusinessContext)(req.user.id);
        if (!ctx)
            throw new business_1.BusinessError("This feature is for business accounts.", 403);
        return ctx;
    });
}
const cleanText = (v, max = 60) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");
const parseLimit = (v) => {
    if (v === undefined)
        return undefined;
    if (v === null || v === "")
        return null;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0)
        throw new business_1.BusinessError("Monthly limit must be a positive amount, or empty for no limit");
    return Math.round(n);
};
const memberSelect = {
    id: true, email: true, name: true, role: true, department: true, monthlyLimit: true,
    status: true, inviteExpiresAt: true, joinedAt: true, createdAt: true,
    user: { select: { id: true, phone: true, avatarUrl: true } },
};
// ── Who am I in a company ─────────────────────────────────────
const getMyBusiness = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const [ctx, profile] = yield Promise.all([
            (0, business_1.getBusinessContext)(req.user.id),
            prisma_1.default.businessProfile.findUnique({
                where: { userId: req.user.id },
                select: { companyName: true, companyEmail: true, companyAddress: true, companyPhone: true },
            }),
        ]);
        // ownsBusiness: has company details on file (in either mode) → can't be invited as staff.
        const ownsBusiness = (0, business_1.isBusinessProfileComplete)(profile);
        if (!ctx)
            return res.json({ business: null, ownsBusiness });
        res.json({
            ownsBusiness,
            business: Object.assign(Object.assign({}, ctx), { permissions: {
                    manageTeam: (0, business_1.canManageTeam)(ctx.role),
                    viewCompany: (0, business_1.canViewCompany)(ctx.role),
                    viewDepartment: ctx.role === "MANAGER" && !!ctx.department,
                } }),
        });
    }
    catch (e) {
        fail(res, e);
    }
});
exports.getMyBusiness = getMyBusiness;
const pendingInviteWhere = (user) => ({
    OR: [{ userId: user.id }, { email: (0, business_1.normalizeEmail)(user.email) }],
    status: "INVITED",
    inviteExpiresAt: { gt: new Date() },
});
/** Pending invitations attached to this account (or sent to its email). */
const getMyInvitations = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const user = yield prisma_1.default.user.findUnique({ where: { id: req.user.id }, select: { id: true, email: true } });
        if (!user)
            return res.status(404).json({ message: "User not found" });
        const invites = yield prisma_1.default.businessMember.findMany({
            where: pendingInviteWhere(user),
            select: {
                id: true, role: true, department: true, inviteExpiresAt: true,
                business: { select: { companyName: true, logoUrl: true } },
                invitedBy: { select: { name: true } },
            },
            orderBy: { createdAt: "desc" },
        });
        res.json(invites);
    }
    catch (e) {
        fail(res, e);
    }
});
exports.getMyInvitations = getMyInvitations;
/** Who may become staff: an Individual account with no company of its own and no other company. */
function assertCanJoin(user) {
    return __awaiter(this, void 0, void 0, function* () {
        if (user.role !== "INDIVIDUAL")
            throw new business_1.BusinessError(user.role === "BUSINESS"
                ? "Business accounts can't join a company as staff. Use a different email for your staff account."
                : "This account type can't join a company.", 403);
        const profile = yield prisma_1.default.businessProfile.findUnique({
            where: { userId: user.id },
            select: { companyName: true, companyEmail: true, companyAddress: true, companyPhone: true },
        });
        if ((0, business_1.isBusinessProfileComplete)(profile))
            throw new business_1.BusinessError("This account has its own business profile, so it can't also be a company's staff. Use a different email for your staff account.", 403);
        if (yield (0, business_1.getBusinessContext)(user.id))
            throw new business_1.BusinessError("You're already part of a company. Leave it first to join another.", 409);
    });
}
/** Turns a pending invitation into an active membership (atomically) and tells the company. */
function activateInvite(user, invite) {
    return __awaiter(this, void 0, void 0, function* () {
        if (!invite.inviteExpiresAt || invite.inviteExpiresAt < new Date())
            throw new business_1.BusinessError("This invitation has expired. Ask your company administrator to resend it.", 410);
        const { count } = yield prisma_1.default.businessMember.updateMany({
            where: { id: invite.id, status: "INVITED" },
            data: { status: "ACTIVE", userId: user.id, joinedAt: new Date(), inviteCodeHash: null, inviteExpiresAt: null },
        });
        if (count !== 1)
            throw new business_1.BusinessError("This invitation has already been used.", 409);
        yield Promise.all([...new Set([invite.invitedById, invite.business.userId])].map((uid) => (0, notifications_1.createNotification)(uid, "Staff joined", `${user.name} joined ${invite.business.companyName} as ${invite.role.toLowerCase()}.`, "BUSINESS_MEMBER")));
        return (0, business_1.getBusinessContext)(user.id);
    });
}
const joinerSelect = { id: true, email: true, name: true, role: true, isVerified: true };
const inviteInclude = { business: { select: { companyName: true, userId: true } } };
/** Join with the 8-character code from the invitation email. */
const joinBusiness = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    try {
        const code = (0, business_1.normalizeInviteCode)((_a = req.body) === null || _a === void 0 ? void 0 : _a.code);
        if (code.length !== 8)
            throw new business_1.BusinessError("Enter the 8-character invitation code from your email.");
        const user = yield prisma_1.default.user.findUnique({ where: { id: req.user.id }, select: joinerSelect });
        if (!user)
            throw new business_1.BusinessError("User not found", 404);
        yield assertCanJoin(user);
        const invite = yield prisma_1.default.businessMember.findFirst({
            where: Object.assign(Object.assign({}, pendingInviteWhere(user)), { inviteExpiresAt: undefined, inviteCodeHash: (0, business_1.hashInviteCode)(code) }),
            include: inviteInclude,
        });
        // Same message whether the code is wrong or belongs to another email.
        if (!invite)
            throw new business_1.BusinessError("Invalid invitation code. Make sure you signed in with the email the invite was sent to.");
        const business = yield activateInvite(user, invite);
        res.json({ message: `You've joined ${invite.business.companyName}`, business });
    }
    catch (e) {
        fail(res, e);
    }
});
exports.joinBusiness = joinBusiness;
/**
 * Accept an invitation attached to this account without typing the code.
 * Safe because the invite is tied to this (verified) account or its email.
 */
const acceptInvitation = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const user = yield prisma_1.default.user.findUnique({ where: { id: req.user.id }, select: joinerSelect });
        if (!user)
            throw new business_1.BusinessError("User not found", 404);
        if (!user.isVerified)
            throw new business_1.BusinessError("Verify your email first, or use the code from the invitation email.", 403);
        yield assertCanJoin(user);
        const invite = yield prisma_1.default.businessMember.findFirst({
            where: Object.assign(Object.assign({}, pendingInviteWhere(user)), { inviteExpiresAt: undefined, id: req.params.id }),
            include: inviteInclude,
        });
        if (!invite)
            throw new business_1.BusinessError("Invitation not found", 404);
        const business = yield activateInvite(user, invite);
        res.json({ message: `You've joined ${invite.business.companyName}`, business });
    }
    catch (e) {
        fail(res, e);
    }
});
exports.acceptInvitation = acceptInvitation;
const declineInvitation = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const user = yield prisma_1.default.user.findUnique({ where: { id: req.user.id }, select: { id: true, email: true, name: true } });
        if (!user)
            throw new business_1.BusinessError("User not found", 404);
        const invite = yield prisma_1.default.businessMember.findFirst({
            where: Object.assign(Object.assign({}, pendingInviteWhere(user)), { inviteExpiresAt: undefined, id: req.params.id }),
            include: inviteInclude,
        });
        if (!invite)
            throw new business_1.BusinessError("Invitation not found", 404);
        yield prisma_1.default.businessMember.update({
            where: { id: invite.id },
            data: { status: "REMOVED", userId: null, inviteCodeHash: null, inviteExpiresAt: null },
        });
        yield (0, notifications_1.createNotification)(invite.invitedById, "Invitation declined", `${user.name} declined the invitation to join ${invite.business.companyName}.`, "BUSINESS_MEMBER");
        res.json({ message: "Invitation declined" });
    }
    catch (e) {
        fail(res, e);
    }
});
exports.declineInvitation = declineInvitation;
const leaveBusiness = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const ctx = yield requireContext(req);
        if (!ctx.memberId)
            throw new business_1.BusinessError("The company owner can't leave the company.", 400);
        yield prisma_1.default.businessMember.update({ where: { id: ctx.memberId }, data: { status: "REMOVED" } });
        res.json({ message: `You've left ${ctx.companyName}` });
    }
    catch (e) {
        fail(res, e);
    }
});
exports.leaveBusiness = leaveBusiness;
// ── Team management ───────────────────────────────────────────
const listMembers = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const ctx = yield requireContext(req);
        if (!(0, business_1.canManageTeam)(ctx.role) && ctx.role !== "MANAGER")
            throw new business_1.BusinessError("You don't have access to the team list.", 403);
        const members = yield prisma_1.default.businessMember.findMany({
            where: Object.assign(Object.assign({}, (0, business_1.memberScope)(ctx)), { status: { not: "REMOVED" } }),
            select: memberSelect,
            orderBy: [{ status: "asc" }, { name: "asc" }],
        });
        const departments = yield prisma_1.default.businessMember.findMany({
            where: { businessId: ctx.businessId, department: { not: null }, status: { not: "REMOVED" } },
            distinct: ["department"],
            select: { department: true },
        });
        res.json({ members, departments: departments.map((d) => d.department).filter(Boolean) });
    }
    catch (e) {
        fail(res, e);
    }
});
exports.listMembers = listMembers;
function assertCanAssignRole(ctx, role) {
    if (role === "ADMIN" && ctx.role !== "OWNER")
        throw new business_1.BusinessError("Only the company owner can add administrators.", 403);
}
function sendInvite(memberId, inviterName) {
    return __awaiter(this, void 0, void 0, function* () {
        const code = (0, business_1.generateInviteCode)();
        const expiresAt = (0, business_1.inviteExpiry)();
        const m = yield prisma_1.default.businessMember.update({
            where: { id: memberId },
            data: { status: "INVITED", inviteCodeHash: (0, business_1.hashInviteCode)(code), inviteExpiresAt: expiresAt },
            include: { business: { select: { companyName: true } } },
        });
        yield (0, email_service_1.sendBusinessInviteEmail)(m.email, {
            name: m.name, companyName: m.business.companyName, inviterName, role: m.role, department: m.department, code, expiresAt,
        });
        return m;
    });
}
const inviteMember = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d, _e, _f, _g, _h, _j;
    try {
        const ctx = yield requireContext(req);
        if (!(0, business_1.canManageTeam)(ctx.role))
            throw new business_1.BusinessError("Only company administrators can invite staff.", 403);
        const email = (0, business_1.normalizeEmail)((_a = req.body) === null || _a === void 0 ? void 0 : _a.email);
        const name = cleanText((_b = req.body) === null || _b === void 0 ? void 0 : _b.name);
        const department = cleanText((_c = req.body) === null || _c === void 0 ? void 0 : _c.department) || null;
        const role = (0, enums_1.isEnum)(client_1.MemberRole, (_d = req.body) === null || _d === void 0 ? void 0 : _d.role) ? req.body.role : "STAFF";
        const monthlyLimit = (_f = parseLimit((_e = req.body) === null || _e === void 0 ? void 0 : _e.monthlyLimit)) !== null && _f !== void 0 ? _f : null;
        if (!name)
            throw new business_1.BusinessError("Enter the staff member's name.");
        if (!EMAIL_RE.test(email))
            throw new business_1.BusinessError("Enter a valid email address.");
        assertCanAssignRole(ctx, role);
        if (role === "MANAGER" && !department)
            throw new business_1.BusinessError("Managers need a department.");
        const [inviter, owner, existingUser] = yield Promise.all([
            prisma_1.default.user.findUnique({ where: { id: ctx.userId }, select: { name: true } }),
            prisma_1.default.businessProfile.findUnique({ where: { id: ctx.businessId }, select: { user: { select: { email: true } } } }),
            prisma_1.default.user.findFirst({
                where: { email: { equals: email, mode: "insensitive" } },
                select: {
                    id: true, role: true,
                    businessProfile: { select: { companyName: true, companyEmail: true, companyAddress: true, companyPhone: true } },
                    memberships: { where: { status: { in: ["ACTIVE", "SUSPENDED"] } }, select: { businessId: true }, take: 1 },
                },
            }),
        ]);
        if ((0, business_1.normalizeEmail)(owner === null || owner === void 0 ? void 0 : owner.user.email) === email)
            throw new business_1.BusinessError("That's the company owner's email.");
        if (existingUser) {
            // A business owner's account stays a business account; staff need their own.
            if (existingUser.role === "BUSINESS" || (0, business_1.isBusinessProfileComplete)(existingUser.businessProfile))
                throw new business_1.BusinessError("That email belongs to a business account. Invite a different email for this staff member.");
            if (existingUser.role !== "INDIVIDUAL")
                throw new business_1.BusinessError("That email can't be added as staff.");
            if (existingUser.memberships.length && existingUser.memberships[0].businessId !== ctx.businessId)
                throw new business_1.BusinessError("That person is already part of another company.", 409);
        }
        const existing = yield prisma_1.default.businessMember.findUnique({
            where: { businessId_email: { businessId: ctx.businessId, email } },
        });
        if (existing && (existing.status === "ACTIVE" || existing.status === "SUSPENDED"))
            throw new business_1.BusinessError("This person is already on your team.", 409);
        const member = existing
            ? yield prisma_1.default.businessMember.update({
                where: { id: existing.id },
                data: { name, role, department, monthlyLimit, invitedById: ctx.userId, userId: (_g = existingUser === null || existingUser === void 0 ? void 0 : existingUser.id) !== null && _g !== void 0 ? _g : null, joinedAt: null },
            })
            : yield prisma_1.default.businessMember.create({
                // Existing account: the invitation is attached to it right away
                // (shows in their app to accept with one tap).
                data: { businessId: ctx.businessId, email, name, role, department, monthlyLimit, invitedById: ctx.userId, userId: (_h = existingUser === null || existingUser === void 0 ? void 0 : existingUser.id) !== null && _h !== void 0 ? _h : null },
            });
        yield sendInvite(member.id, (_j = inviter === null || inviter === void 0 ? void 0 : inviter.name) !== null && _j !== void 0 ? _j : ctx.companyName);
        if (existingUser)
            yield (0, notifications_1.createNotification)(existingUser.id, "Company invitation", `${ctx.companyName} invited you to schedule rides as ${role.toLowerCase()}. Open Account → Join a Company to accept.`, "BUSINESS_MEMBER");
        const saved = yield prisma_1.default.businessMember.findUnique({ where: { id: member.id }, select: memberSelect });
        res.status(201).json({ message: `Invitation sent to ${email}`, member: saved });
    }
    catch (e) {
        fail(res, e);
    }
});
exports.inviteMember = inviteMember;
function findManagedMember(ctx, id) {
    return __awaiter(this, void 0, void 0, function* () {
        const m = yield prisma_1.default.businessMember.findFirst({ where: { id, businessId: ctx.businessId, status: { not: "REMOVED" } } });
        if (!m)
            throw new business_1.BusinessError("Staff member not found", 404);
        if (m.role === "ADMIN" && ctx.role !== "OWNER")
            throw new business_1.BusinessError("Only the company owner can change administrators.", 403);
        if (m.id === ctx.memberId)
            throw new business_1.BusinessError("You can't change your own access.", 403);
        return m;
    });
}
const updateMember = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d, _e;
    try {
        const ctx = yield requireContext(req);
        if (!(0, business_1.canManageTeam)(ctx.role))
            throw new business_1.BusinessError("Only company administrators can change staff access.", 403);
        const m = yield findManagedMember(ctx, req.params.id);
        const data = {};
        if (((_a = req.body) === null || _a === void 0 ? void 0 : _a.role) !== undefined) {
            if (!(0, enums_1.isEnum)(client_1.MemberRole, req.body.role) || !MANAGEABLE_ROLES.includes(req.body.role))
                throw new business_1.BusinessError("Invalid role");
            assertCanAssignRole(ctx, req.body.role);
            data.role = req.body.role;
        }
        if (((_b = req.body) === null || _b === void 0 ? void 0 : _b.department) !== undefined)
            data.department = cleanText(req.body.department) || null;
        const limit = parseLimit((_c = req.body) === null || _c === void 0 ? void 0 : _c.monthlyLimit);
        if (limit !== undefined)
            data.monthlyLimit = limit;
        const finalRole = (_d = data.role) !== null && _d !== void 0 ? _d : m.role;
        const finalDept = data.department !== undefined ? data.department : m.department;
        if (finalRole === "MANAGER" && !finalDept)
            throw new business_1.BusinessError("Managers need a department.");
        if (((_e = req.body) === null || _e === void 0 ? void 0 : _e.status) !== undefined) {
            const st = req.body.status;
            if (st !== "ACTIVE" && st !== "SUSPENDED")
                throw new business_1.BusinessError("Status must be ACTIVE or SUSPENDED");
            if (m.status === "INVITED")
                throw new business_1.BusinessError("This person hasn't accepted the invitation yet.");
            data.status = st;
        }
        const member = yield prisma_1.default.businessMember.update({ where: { id: m.id }, data, select: memberSelect });
        if (m.userId && data.status && data.status !== m.status) {
            yield (0, notifications_1.createNotification)(m.userId, data.status === "SUSPENDED" ? "Company access paused" : "Company access restored", data.status === "SUSPENDED"
                ? `Your access to schedule for ${ctx.companyName} has been paused by your administrator.`
                : `You can schedule rides for ${ctx.companyName} again.`, "BUSINESS_MEMBER");
        }
        res.json({ message: "Staff member updated", member });
    }
    catch (e) {
        fail(res, e);
    }
});
exports.updateMember = updateMember;
const removeMember = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const ctx = yield requireContext(req);
        if (!(0, business_1.canManageTeam)(ctx.role))
            throw new business_1.BusinessError("Only company administrators can remove staff.", 403);
        const m = yield findManagedMember(ctx, req.params.id);
        yield prisma_1.default.businessMember.update({
            where: { id: m.id },
            data: { status: "REMOVED", inviteCodeHash: null, inviteExpiresAt: null },
        });
        if (m.userId)
            yield (0, notifications_1.createNotification)(m.userId, "Removed from company", `You no longer schedule rides for ${ctx.companyName}.`, "BUSINESS_MEMBER");
        res.json({ message: "Staff member removed" });
    }
    catch (e) {
        fail(res, e);
    }
});
exports.removeMember = removeMember;
const resendInvite = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    try {
        const ctx = yield requireContext(req);
        if (!(0, business_1.canManageTeam)(ctx.role))
            throw new business_1.BusinessError("Only company administrators can send invitations.", 403);
        const m = yield findManagedMember(ctx, req.params.id);
        if (m.status !== "INVITED")
            throw new business_1.BusinessError("This person has already joined.");
        const inviter = yield prisma_1.default.user.findUnique({ where: { id: ctx.userId }, select: { name: true } });
        yield sendInvite(m.id, (_a = inviter === null || inviter === void 0 ? void 0 : inviter.name) !== null && _a !== void 0 ? _a : ctx.companyName);
        res.json({ message: `New invitation sent to ${m.email}` });
    }
    catch (e) {
        fail(res, e);
    }
});
exports.resendInvite = resendInvite;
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
};
function scheduleFilters(ctx, q) {
    const { start, end } = (0, business_1.monthRange)(q.month);
    const where = {
        AND: [
            (0, business_1.bookingScope)(ctx),
            { createdAt: { gte: start, lt: end } },
            // Unpaid drafts older than 30 min are abandoned checkouts, not schedules.
            { NOT: { paymentStatus: "UNPAID", createdAt: { lt: new Date(Date.now() - 30 * 60 * 1000) } } },
        ],
    };
    const and = where.AND;
    if ((0, enums_1.isEnum)(client_1.BookingStatus, q.status))
        and.push({ status: q.status });
    if (typeof q.memberId === "string" && q.memberId)
        and.push({ memberId: q.memberId });
    if (typeof q.department === "string" && q.department)
        and.push({ department: q.department });
    return where;
}
const listSchedules = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const ctx = yield requireContext(req);
        const where = scheduleFilters(ctx, req.query);
        const page = Math.max(1, Number(req.query.page) || 1);
        const [schedules, total] = yield Promise.all([
            prisma_1.default.booking.findMany({ where, select: scheduleSelect, orderBy: { scheduledAt: "desc" }, skip: (page - 1) * 30, take: 30 }),
            prisma_1.default.booking.count({ where }),
        ]);
        res.json({ schedules, total, page, pageSize: 30 });
    }
    catch (e) {
        fail(res, e);
    }
});
exports.listSchedules = listSchedules;
const getScheduleReport = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const ctx = yield requireContext(req);
        const schedule = yield prisma_1.default.booking.findFirst({
            where: { AND: [(0, business_1.bookingScope)(ctx), { id: req.params.id }] },
            select: Object.assign(Object.assign({}, scheduleSelect), { stops: { select: { stopOrder: true, address: true, arrivedAt: true }, orderBy: { stopOrder: "asc" } }, extensions: { where: { paymentStatus: "PAID" }, select: { hours: true, amount: true, createdAt: true } }, upgrade: { select: { airportService: true, upgradeAmount: true, paymentStatus: true } } }),
        });
        if (!schedule)
            throw new business_1.BusinessError("Schedule not found", 404);
        res.json(schedule);
    }
    catch (e) {
        fail(res, e);
    }
});
exports.getScheduleReport = getScheduleReport;
/** Report rows for a month: schedule, staff, department, driver, stops, timestamps, amount, fuel. */
const getReports = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const ctx = yield requireContext(req);
        const { key } = (0, business_1.monthRange)(req.query.month);
        const rows = yield prisma_1.default.booking.findMany({
            where: { AND: [scheduleFilters(ctx, req.query), { paymentStatus: "PAID" }] },
            select: Object.assign(Object.assign({}, scheduleSelect), { stops: { select: { stopOrder: true, address: true, arrivedAt: true }, orderBy: { stopOrder: "asc" } } }),
            orderBy: { scheduledAt: "asc" },
            take: 500,
        });
        res.json({ month: key, companyName: ctx.companyName, rows });
    }
    catch (e) {
        fail(res, e);
    }
});
exports.getReports = getReports;
const getUsage = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c;
    try {
        const ctx = yield requireContext(req);
        const { key, start, end } = (0, business_1.monthRange)(req.query.month);
        const paid = yield prisma_1.default.booking.findMany({
            where: { AND: [(0, business_1.bookingScope)(ctx), { paymentStatus: "PAID", createdAt: { gte: start, lt: end } }] },
            select: {
                totalAmount: true, fuelAddOnAmount: true, fuelLitres: true, status: true, department: true,
                customerId: true, memberId: true, customer: { select: { name: true } },
            },
        });
        const members = yield prisma_1.default.businessMember.findMany({
            where: Object.assign(Object.assign({}, (0, business_1.memberScope)(ctx)), { status: { in: ["ACTIVE", "SUSPENDED"] } }),
            select: { id: true, name: true, department: true, monthlyLimit: true, userId: true },
        });
        const sum = (xs) => ({
            trips: xs.length,
            completed: xs.filter((b) => b.status === "COMPLETED").length,
            spend: xs.reduce((s, b) => s + b.totalAmount, 0),
            fuelSpend: xs.reduce((s, b) => { var _a; return s + ((_a = b.fuelAddOnAmount) !== null && _a !== void 0 ? _a : 0); }, 0),
            fuelLitres: Math.round(xs.reduce((s, b) => { var _a; return s + ((_a = b.fuelLitres) !== null && _a !== void 0 ? _a : 0); }, 0) * 10) / 10,
        });
        const byDept = new Map();
        for (const b of paid) {
            const d = (_a = b.department) !== null && _a !== void 0 ? _a : (b.memberId ? "No department" : "Company owner");
            byDept.set(d, [...((_b = byDept.get(d)) !== null && _b !== void 0 ? _b : []), b]);
        }
        const byPerson = new Map();
        for (const b of paid) {
            const cur = (_c = byPerson.get(b.customerId)) !== null && _c !== void 0 ? _c : { name: b.customer.name, rows: [] };
            cur.rows.push(b);
            byPerson.set(b.customerId, cur);
        }
        const staff = members.map((m) => {
            var _a, _b;
            const rows = m.userId ? (_b = (_a = byPerson.get(m.userId)) === null || _a === void 0 ? void 0 : _a.rows.filter((r) => r.memberId === m.id)) !== null && _b !== void 0 ? _b : [] : [];
            const s = sum(rows);
            return Object.assign(Object.assign({ memberId: m.id, name: m.name, department: m.department, monthlyLimit: m.monthlyLimit }, s), { remaining: m.monthlyLimit != null ? Math.max(0, m.monthlyLimit - s.spend) : null });
        });
        res.json({
            month: key,
            totals: sum(paid),
            departments: [...byDept.entries()].map(([department, rows]) => (Object.assign({ department }, sum(rows)))).sort((a, b) => b.spend - a.spend),
            staff: staff.sort((a, b) => b.spend - a.spend),
        });
    }
    catch (e) {
        fail(res, e);
    }
});
exports.getUsage = getUsage;
const getInvoices = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const ctx = yield requireContext(req);
        const { key } = (0, business_1.monthRange)(req.query.month);
        const [company, invoices] = yield Promise.all([
            prisma_1.default.businessProfile.findUnique({
                where: { id: ctx.businessId },
                select: { companyName: true, companyEmail: true, companyAddress: true, companyPhone: true, cacNumber: true, logoUrl: true },
            }),
            prisma_1.default.booking.findMany({
                where: { AND: [scheduleFilters(ctx, req.query), { paymentStatus: "PAID" }] },
                select: scheduleSelect,
                orderBy: { createdAt: "asc" },
                take: 500,
            }),
        ]);
        res.json({ month: key, company, invoices, scope: (0, business_1.canViewCompany)(ctx.role) ? "company" : ctx.role === "MANAGER" ? "department" : "own" });
    }
    catch (e) {
        fail(res, e);
    }
});
exports.getInvoices = getInvoices;
