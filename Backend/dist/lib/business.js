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
exports.normalizeEmail = exports.inviteExpiry = exports.hashInviteCode = exports.normalizeInviteCode = exports.INVITE_TTL_DAYS = exports.staffCantOwnMessage = exports.staffMembershipOf = exports.isBusinessProfileComplete = exports.canViewCompany = exports.canManageTeam = exports.BusinessError = void 0;
exports.getBusinessContext = getBusinessContext;
exports.bookingScope = bookingScope;
exports.memberScope = memberScope;
exports.generateInviteCode = generateInviteCode;
exports.monthKey = monthKey;
exports.monthRange = monthRange;
exports.memberSpendThisMonth = memberSpendThisMonth;
// Business accounts: the company owner plus invited staff ("delegates").
//
// Roles and access:
//   OWNER    the account that created the business (BusinessProfile.user)
//   ADMIN    manage staff; see all company schedules, reports, usage, invoices
//   MANAGER  see their department's schedules, reports, usage, invoices
//   STAFF    schedule rides; see their own schedules and invoices
// Every booking a member makes is a company booking (businessId, memberId and
// the member's department are stored on it), which is what reports group by.
const crypto_1 = __importDefault(require("crypto"));
const prisma_1 = __importDefault(require("./prisma"));
class BusinessError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.status = status;
    }
}
exports.BusinessError = BusinessError;
const canManageTeam = (role) => role === "OWNER" || role === "ADMIN";
exports.canManageTeam = canManageTeam;
const canViewCompany = (role) => role === "OWNER" || role === "ADMIN";
exports.canViewCompany = canViewCompany;
/** The company this user schedules for, and their role in it (null = not a business user). */
function getBusinessContext(userId) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a, _b, _c, _d;
        const user = yield prisma_1.default.user.findUnique({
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
        if (!user)
            return null;
        if (user.role === "BUSINESS" && user.businessProfile) {
            const b = user.businessProfile;
            return {
                userId, businessId: b.id, ownerUserId: userId, companyName: b.companyName, logoUrl: (_a = b.logoUrl) !== null && _a !== void 0 ? _a : null,
                role: "OWNER", memberId: null, department: null, monthlyLimit: null,
            };
        }
        const m = user.memberships[0];
        // A deactivated / deleted company account switches its staff off too.
        if (!m || !m.business.user.isActive || m.business.user.isDeleted)
            return null;
        return {
            userId, businessId: m.business.id, ownerUserId: m.business.userId, companyName: m.business.companyName, logoUrl: (_b = m.business.logoUrl) !== null && _b !== void 0 ? _b : null,
            role: m.role, memberId: m.id, department: (_c = m.department) !== null && _c !== void 0 ? _c : null, monthlyLimit: (_d = m.monthlyLimit) !== null && _d !== void 0 ? _d : null,
        };
    });
}
/**
 * Which company bookings this person may see. Company-wide also covers the
 * owner's business-mode trips from before staff accounts existed (rideType
 * BUSINESS, no businessId); trips the owner makes in Individual Mode are
 * rideType INDIVIDUAL and stay personal.
 */
function bookingScope(ctx) {
    if ((0, exports.canViewCompany)(ctx.role))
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
/** Which members this person may see in usage/report breakdowns. */
function memberScope(ctx) {
    if ((0, exports.canViewCompany)(ctx.role))
        return { businessId: ctx.businessId };
    if (ctx.role === "MANAGER" && ctx.department)
        return { businessId: ctx.businessId, department: ctx.department };
    return { businessId: ctx.businessId, userId: ctx.userId };
}
/** A business profile with the details a company account needs (older quick-switch profiles lack them). */
const isBusinessProfileComplete = (p) => !!p && [p.companyName, p.companyEmail, p.companyAddress, p.companyPhone].every((v) => typeof v === "string" && v.trim().length > 0);
exports.isBusinessProfileComplete = isBusinessProfileComplete;
/** Active or suspended staff membership; it ties the account to that company. */
const staffMembershipOf = (userId) => prisma_1.default.businessMember.findFirst({
    where: { userId, status: { in: ["ACTIVE", "SUSPENDED"] } },
    select: { id: true, business: { select: { companyName: true } } },
});
exports.staffMembershipOf = staffMembershipOf;
const staffCantOwnMessage = (companyName) => `This account is staff of ${companyName}, so it can't become a business account. ` +
    `It can once the company removes you (or you leave), or you can register your business with a different email.`;
exports.staffCantOwnMessage = staffCantOwnMessage;
// ── Invitation codes ───────────────────────────────────────────
// 8 characters, no look-alikes (0/O, 1/I/L). Stored hashed; valid 7 days.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
exports.INVITE_TTL_DAYS = 7;
function generateInviteCode() {
    let code = "";
    for (let i = 0; i < 8; i++)
        code += CODE_ALPHABET[crypto_1.default.randomInt(CODE_ALPHABET.length)];
    return code;
}
const normalizeInviteCode = (code) => typeof code === "string" ? code.toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
exports.normalizeInviteCode = normalizeInviteCode;
const hashInviteCode = (code) => crypto_1.default.createHash("sha256").update((0, exports.normalizeInviteCode)(code)).digest("hex");
exports.hashInviteCode = hashInviteCode;
const inviteExpiry = (from = new Date()) => new Date(from.getTime() + exports.INVITE_TTL_DAYS * 86400000);
exports.inviteExpiry = inviteExpiry;
const normalizeEmail = (email) => (typeof email === "string" ? email.trim().toLowerCase() : "");
exports.normalizeEmail = normalizeEmail;
// ── Calendar months in Nigerian time (WAT = UTC+1, no DST) ─────
const WAT_OFFSET_MS = 60 * 60 * 1000;
/** "YYYY-MM" for the month containing `date`, in Lagos time. */
function monthKey(date = new Date()) {
    const d = new Date(date.getTime() + WAT_OFFSET_MS);
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
/** [start, end) of a "YYYY-MM" month in Lagos time. Invalid input → current month. */
function monthRange(key) {
    const k = typeof key === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(key) ? key : monthKey();
    const [y, m] = k.split("-").map(Number);
    const start = new Date(Date.UTC(y, m - 1, 1) - WAT_OFFSET_MS);
    const end = new Date(Date.UTC(y, m, 1) - WAT_OFFSET_MS);
    return { key: k, start, end };
}
/** Paid company spend by a member in the month containing `at`. */
function memberSpendThisMonth(memberId_1) {
    return __awaiter(this, arguments, void 0, function* (memberId, at = new Date()) {
        var _a;
        const { start, end } = monthRange(monthKey(at));
        const r = yield prisma_1.default.booking.aggregate({
            where: { memberId, paymentStatus: "PAID", createdAt: { gte: start, lt: end } },
            _sum: { totalAmount: true },
        });
        return (_a = r._sum.totalAmount) !== null && _a !== void 0 ? _a : 0;
    });
}
