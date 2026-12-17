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
exports.getPublicAddOns = exports.deleteAddOn = exports.updateAddOn = exports.createAddOn = exports.getAdminAddOns = exports.assignPromoToUsers = exports.getAuditLog = exports.recordPromoUsage = exports.validatePromoCode = exports.deletePromo = exports.togglePromo = exports.getAllPromos = exports.createPromo = exports.deleteInterstateRateHandler = exports.upsertInterstateRateHandler = exports.setServiceAreaHandler = exports.getPublicServiceAreas = exports.getPublicInterstateRates = exports.getPublicPrices = exports.updateSettings = exports.getSettings = exports.getAllDrivers = exports.adminCancelBooking = exports.getAllBookings = exports.adminDeleteUser = exports.setUserActiveStatus = exports.updateUserRole = exports.getUserById = exports.getAllUsers = exports.getChartData = exports.getDashboardStats = exports.adminLogin = void 0;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const client_1 = require("@prisma/client");
const enums_1 = require("../lib/enums");
const jwt_1 = require("../lib/jwt");
const prisma_1 = __importDefault(require("../lib/prisma"));
const socket_1 = require("../lib/socket");
const notifications_1 = require("../lib/notifications");
const email_service_1 = require("../lib/email.service");
const redis_1 = require("../lib/redis");
const promo_1 = require("../lib/promo");
const serviceAreas_1 = require("../lib/serviceAreas");
const interstateRates_1 = require("../lib/interstateRates");
// import { Prisma } from "@prisma/client";
// ── Helper: write audit log ─────────────────────────────────────
function audit(adminId, action, targetType, targetId, metadata) {
    return __awaiter(this, void 0, void 0, function* () {
        yield prisma_1.default.adminAuditLog.create({
            data: { adminId, action, targetType, targetId, metadata },
        });
    });
}
// ── AUTH ────────────────────────────────────────────────────────
const adminLogin = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { email, password } = req.body;
        const user = yield prisma_1.default.user.findUnique({
            where: { email: email.trim().toLowerCase() },
        });
        if (!user || user.role !== "ADMIN" || !user.isActive) {
            return res.status(401).json({ message: "Invalid credentials" });
        }
        if (!user.password)
            return res.status(401).json({ message: "Invalid credentials" });
        const match = yield bcryptjs_1.default.compare(password, user.password);
        if (!match)
            return res.status(401).json({ message: "Invalid credentials" });
        const token = (0, jwt_1.signAuthToken)({ id: user.id, role: user.role }, "8h");
        res.json({
            token,
            user: {
                id: user.id,
                name: user.name,
                email: user.email,
                role: user.role,
            },
        });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.adminLogin = adminLogin;
const getDashboardStats = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d, _e, _f, _g, _h;
    try {
        const cached = yield (0, redis_1.cacheGet)("admin:dashboard");
        if (cached)
            return res.json(cached);
        const now = new Date();
        const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        const yesterdayStart = new Date(todayStart.getTime() - 86400000);
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
        const yearStart = new Date(now.getFullYear(), 0, 1);
        const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        const lastMonthEnd = new Date(now.getFullYear(), now.getMonth(), 1);
        const weekAgo = new Date(now.getTime() - 7 * 86400000);
        const [totalBookings, bookingsYesterday, totalRevenueAgg, revenueYesterdayAgg, revenueTodayAgg, revenueThisMonthAgg, revenueLastMonthAgg, revenueThisYearAgg, activeDrivers, pendingLicenses, registeredUsers, registeredUsersThisWeek, pendingBookings, confirmedBookings, cancelledBookings, completedBookings, businessRevenueAgg, individualRevenueAgg, recentTransactions,] = yield Promise.all([
            prisma_1.default.booking.count({ where: { paymentStatus: "PAID" } }),
            prisma_1.default.booking.count({
                where: {
                    paymentStatus: "PAID",
                    createdAt: { gte: yesterdayStart, lt: todayStart },
                },
            }),
            prisma_1.default.booking.aggregate({
                where: { paymentStatus: "PAID" },
                _sum: { totalAmount: true },
            }),
            prisma_1.default.booking.aggregate({
                where: {
                    paymentStatus: "PAID",
                    createdAt: { gte: yesterdayStart, lt: todayStart },
                },
                _sum: { totalAmount: true },
            }),
            prisma_1.default.booking.aggregate({
                where: { paymentStatus: "PAID", createdAt: { gte: todayStart } },
                _sum: { totalAmount: true },
            }),
            prisma_1.default.booking.aggregate({
                where: { paymentStatus: "PAID", createdAt: { gte: monthStart } },
                _sum: { totalAmount: true },
            }),
            prisma_1.default.booking.aggregate({
                where: {
                    paymentStatus: "PAID",
                    createdAt: { gte: lastMonthStart, lt: lastMonthEnd },
                },
                _sum: { totalAmount: true },
            }),
            prisma_1.default.booking.aggregate({
                where: { paymentStatus: "PAID", createdAt: { gte: yearStart } },
                _sum: { totalAmount: true },
            }),
            prisma_1.default.driverProfile.count({ where: { isOnline: true } }),
            // ── FIX: no isDeleted filter on licenseStatus ──
            prisma_1.default.driverProfile.count({ where: { licenseStatus: "PENDING" } }),
            // ── FIX: guard isDeleted with a try - fall back if column missing ──
            prisma_1.default.user.count({
                where: { role: { in: ["INDIVIDUAL", "BUSINESS"] } },
            }),
            prisma_1.default.user.count({
                where: {
                    role: { in: ["INDIVIDUAL", "BUSINESS"] },
                    createdAt: { gte: weekAgo },
                },
            }),
            prisma_1.default.booking.count({ where: { status: "PENDING" } }),
            prisma_1.default.booking.count({
                where: {
                    status: { in: ["AWAITING_DRIVER", "ACCEPTED", "IN_PROGRESS"] },
                },
            }),
            prisma_1.default.booking.count({ where: { status: "CANCELLED" } }),
            prisma_1.default.booking.count({ where: { status: "COMPLETED" } }),
            prisma_1.default.booking.aggregate({
                where: { paymentStatus: "PAID", rideType: "BUSINESS" },
                _sum: { totalAmount: true },
                _count: { id: true },
            }),
            prisma_1.default.booking.aggregate({
                where: { paymentStatus: "PAID", rideType: "INDIVIDUAL" },
                _sum: { totalAmount: true },
                _count: { id: true },
            }),
            prisma_1.default.booking.findMany({
                where: { paymentStatus: "PAID" },
                orderBy: { createdAt: "desc" },
                take: 10,
                include: { customer: { select: { name: true, role: true } } },
            }),
        ]);
        // ── Raw queries in separate try blocks so one failure doesn't kill everything ──
        let weeklyRevenue = [];
        try {
            const raw = yield prisma_1.default.$queryRaw `
        SELECT
          TO_CHAR("createdAt"::date, 'Dy') AS day,
          COALESCE(SUM("totalAmount"), 0)::text AS revenue
        FROM "Booking"
        WHERE "paymentStatus" = 'PAID'
          AND "createdAt" >= NOW() - INTERVAL '7 days'
        GROUP BY "createdAt"::date
        ORDER BY "createdAt"::date ASC
      `;
            weeklyRevenue = raw.map((r) => ({
                day: r.day,
                v: parseFloat(r.revenue),
            }));
        }
        catch (e) {
            console.error("weeklyRevenue query failed:", e);
        }
        const totalRevenue = (_a = totalRevenueAgg._sum.totalAmount) !== null && _a !== void 0 ? _a : 0;
        const revenueToday = (_b = revenueTodayAgg._sum.totalAmount) !== null && _b !== void 0 ? _b : 0;
        const revenueThisMonth = (_c = revenueThisMonthAgg._sum.totalAmount) !== null && _c !== void 0 ? _c : 0;
        const revenueLastMonth = (_d = revenueLastMonthAgg._sum.totalAmount) !== null && _d !== void 0 ? _d : 0;
        const revenueThisYear = (_e = revenueThisYearAgg._sum.totalAmount) !== null && _e !== void 0 ? _e : 0;
        const revenueChangePct = revenueLastMonth > 0
            ? Math.round(((revenueThisMonth - revenueLastMonth) / revenueLastMonth) * 100)
            : 0;
        const responseData = {
            totalBookings,
            bookingsChangeFromYesterday: bookingsYesterday,
            totalRevenue,
            revenueToday,
            revenueThisMonth,
            revenueThisYear,
            revenueChangePct,
            revenueYesterday: (_f = revenueYesterdayAgg._sum.totalAmount) !== null && _f !== void 0 ? _f : 0,
            activeDrivers,
            pendingAssignments: confirmedBookings,
            registeredUsers,
            registeredUsersThisWeek,
            pendingBookings,
            confirmedBookings,
            cancelledBookings,
            completedBookings,
            pendingLicenses,
            businessRevenue: (_g = businessRevenueAgg._sum.totalAmount) !== null && _g !== void 0 ? _g : 0,
            businessTxnCount: businessRevenueAgg._count.id,
            individualRevenue: (_h = individualRevenueAgg._sum.totalAmount) !== null && _h !== void 0 ? _h : 0,
            individualTxnCount: individualRevenueAgg._count.id,
            recentTransactions,
            weeklyRevenue,
        };
        yield (0, redis_1.cacheSet)("admin:dashboard", responseData, 10);
        res.json(responseData);
    }
    catch (error) {
        console.error("getDashboardStats error:", error);
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getDashboardStats = getDashboardStats;
const getChartData = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    try {
        const { period = "7d", rideType } = req.query;
        const periodMap = {
            "7d": {
                start: new Date(Date.now() - 7 * 86400000),
                trunc: "day",
                fmt: "Dy",
            },
            "1m": {
                start: new Date(Date.now() - 30 * 86400000),
                trunc: "day",
                fmt: "DD Mon",
            },
            "6m": {
                start: new Date(Date.now() - 180 * 86400000),
                trunc: "month",
                fmt: "Mon",
            },
            "1y": {
                start: new Date(Date.now() - 365 * 86400000),
                trunc: "month",
                fmt: "Mon YY",
            },
        };
        const { start, trunc, fmt } = (_a = periodMap[period]) !== null && _a !== void 0 ? _a : periodMap["7d"];
        // Whitelist-safe: trunc and fmt come only from our own map above, never user input
        const rideTypeClause = rideType && rideType !== "ALL"
            ? `AND "rideType" = '${rideType === "BUSINESS" ? "BUSINESS" : "INDIVIDUAL"}'`
            : "";
        const [revenueRaw, bookingRaw] = yield Promise.all([
            prisma_1.default.$queryRawUnsafe(`
        SELECT
          TO_CHAR(DATE_TRUNC('${trunc}', "createdAt"), '${fmt}') AS label,
          COALESCE(SUM("totalAmount"), 0)::text AS v
        FROM "Booking"
        WHERE "paymentStatus" = 'PAID'
          AND "createdAt" >= $1
          ${rideTypeClause}
        GROUP BY DATE_TRUNC('${trunc}', "createdAt")
        ORDER BY DATE_TRUNC('${trunc}', "createdAt") ASC
      `, start),
            prisma_1.default.$queryRawUnsafe(`
        SELECT
          TO_CHAR(DATE_TRUNC('${trunc}', "createdAt"), '${fmt}') AS label,
          COUNT(*)::text AS v
        FROM "Booking"
        WHERE "paymentStatus" = 'PAID'
          AND "createdAt" >= $1
          ${rideTypeClause}
        GROUP BY DATE_TRUNC('${trunc}', "createdAt")
        ORDER BY DATE_TRUNC('${trunc}', "createdAt") ASC
      `, start),
        ]);
        const rideTypeWhere = rideType && rideType !== "ALL" ? { rideType: rideType } : {};
        const [scheduled, completed, cancelled] = yield Promise.all([
            prisma_1.default.booking.count({
                where: Object.assign(Object.assign({}, rideTypeWhere), { paymentStatus: "PAID", status: { in: ["AWAITING_DRIVER", "ACCEPTED", "IN_PROGRESS"] }, createdAt: { gte: start } }),
            }),
            prisma_1.default.booking.count({
                where: Object.assign(Object.assign({}, rideTypeWhere), { paymentStatus: "PAID", status: "COMPLETED", createdAt: { gte: start } }),
            }),
            prisma_1.default.booking.count({
                where: Object.assign(Object.assign({}, rideTypeWhere), { paymentStatus: "PAID", status: "CANCELLED", createdAt: { gte: start } }),
            }),
        ]);
        res.json({
            revenueData: revenueRaw.map((r) => ({
                label: r.label,
                v: parseFloat(r.v),
            })),
            bookingData: bookingRaw.map((r) => ({
                label: r.label,
                v: parseInt(r.v),
            })),
            rideBreakdown: { scheduled, completed, cancelled },
        });
    }
    catch (error) {
        console.error("getChartData error:", error);
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getChartData = getChartData;
// ── USER MANAGEMENT ────────────────────────────────────────────
const getAllUsers = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { role, search, page = "1", limit = "20", isActive, dateFrom, dateTo, } = req.query;
        const skip = (parseInt(page) - 1) * parseInt(limit);
        const where = { isDeleted: false };
        if (role) {
            // Unknown values are ignored rather than crashing the Prisma query.
            const roles = role.split(',').filter((r) => (0, enums_1.isEnum)(client_1.Role, r));
            where.role = { in: roles };
        }
        if (isActive !== undefined)
            where.isActive = isActive === "true";
        if (dateFrom || dateTo) {
            where.createdAt = {};
            if (dateFrom)
                where.createdAt.gte = new Date(dateFrom);
            if (dateTo)
                where.createdAt.lte = new Date(new Date(dateTo).setHours(23, 59, 59, 999));
        }
        if (search) {
            where.OR = [
                { name: { contains: search, mode: "insensitive" } },
                { email: { contains: search, mode: "insensitive" } },
            ];
        }
        const [users, total] = yield Promise.all([
            prisma_1.default.user.findMany({
                where,
                skip,
                take: parseInt(limit),
                orderBy: { createdAt: "desc" },
                select: {
                    id: true,
                    email: true,
                    name: true,
                    role: true,
                    phone: true,
                    isActive: true,
                    isVerified: true,
                    createdAt: true,
                    avatarUrl: true,
                    authProvider: true,
                    driverProfile: {
                        select: { licenseStatus: true, isOnline: true, rating: true },
                    },
                    businessProfile: { select: { companyName: true, logoUrl: true } },
                    _count: { select: { bookingsAsCustomer: true } },
                },
            }),
            prisma_1.default.user.count({ where }),
        ]);
        res.json({ users, total, page: parseInt(page), limit: parseInt(limit) });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getAllUsers = getAllUsers;
const getUserById = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const user = yield prisma_1.default.user.findFirst({
            where: { id: req.params.id, isDeleted: false },
            include: {
                driverProfile: true,
                businessProfile: true,
                bookingsAsCustomer: { orderBy: { createdAt: "desc" }, take: 5 },
                _count: {
                    select: { bookingsAsCustomer: true, bookingsAsDriver: true },
                },
            },
        });
        if (!user)
            return res.status(404).json({ message: "User not found" });
        res.json(user);
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getUserById = getUserById;
const updateUserRole = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { role } = req.body;
        const validRoles = ["INDIVIDUAL", "BUSINESS", "DRIVER", "ADMIN"];
        if (!validRoles.includes(role))
            return res.status(400).json({ message: "Invalid role" });
        const updated = yield prisma_1.default.user.update({
            where: { id: req.params.id },
            data: { role },
        });
        yield audit(req.user.id, "UPDATE_ROLE", "USER", req.params.id, {
            newRole: role,
        });
        res.json({ message: "Role updated", user: updated });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.updateUserRole = updateUserRole;
const setUserActiveStatus = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { isActive } = req.body;
        const updated = yield prisma_1.default.user.update({
            where: { id: req.params.id },
            data: { isActive },
        });
        yield audit(req.user.id, isActive ? "REACTIVATE_USER" : "DEACTIVATE_USER", "USER", req.params.id);
        (0, socket_1.getIO)()
            .to(`user:${req.params.id}`)
            .emit("account:status_changed", { isActive });
        res.json({
            message: `User ${isActive ? "activated" : "deactivated"}`,
            user: updated,
        });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.setUserActiveStatus = setUserActiveStatus;
const adminDeleteUser = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { id } = req.params;
        const user = yield prisma_1.default.user.findUnique({
            where: { id },
            include: {
                _count: {
                    select: { bookingsAsCustomer: true, bookingsAsDriver: true },
                },
            },
        });
        if (!user)
            return res.status(404).json({ message: "User not found" });
        const hasHistory = user._count.bookingsAsCustomer > 0 || user._count.bookingsAsDriver > 0;
        if (hasHistory) {
            // Soft delete - anonymize PII, keep booking records intact
            yield prisma_1.default.user.update({
                where: { id },
                data: {
                    isDeleted: true,
                    deletedAt: new Date(),
                    isActive: false,
                    name: "[Deleted User]",
                    email: `deleted_${id}@removed.invalid`,
                    phone: null,
                    avatarUrl: null,
                    password: null,
                    pushToken: null,
                    verificationToken: null,
                    resetToken: null,
                    actionOtp: null,
                },
            });
        }
        else {
            // Hard delete - no booking history, safe to cascade
            yield prisma_1.default.notification.deleteMany({ where: { userId: id } });
            yield prisma_1.default.driverProfile.deleteMany({ where: { userId: id } });
            yield prisma_1.default.businessProfile.deleteMany({ where: { userId: id } });
            yield prisma_1.default.user.delete({ where: { id } });
        }
        yield audit(req.user.id, hasHistory ? "SOFT_DELETE_USER" : "HARD_DELETE_USER", "USER", id);
        res.json({
            message: "User deleted",
            method: hasHistory ? "anonymized" : "hard_deleted",
        });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.adminDeleteUser = adminDeleteUser;
// ── BOOKING MANAGEMENT ─────────────────────────────────────────
const getAllBookings = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { status, rideType, search, page = "1", limit = "20", dateFrom, dateTo, } = req.query;
        const skip = (parseInt(page) - 1) * parseInt(limit);
        const where = {};
        if ((0, enums_1.isEnum)(client_1.BookingStatus, status))
            where.status = status;
        if ((0, enums_1.isEnum)(client_1.Role, rideType))
            where.rideType = rideType;
        if (dateFrom || dateTo) {
            where.createdAt = {};
            if (dateFrom)
                where.createdAt.gte = new Date(dateFrom);
            if (dateTo)
                where.createdAt.lte = new Date(new Date(dateTo).setHours(23, 59, 59, 999));
        }
        if (req.query.customerId)
            where.customerId = req.query.customerId;
        if (search) {
            where.OR = [
                { trackingId: { contains: search, mode: "insensitive" } },
                { customer: { name: { contains: search, mode: "insensitive" } } },
            ];
        }
        const [bookings, total] = yield Promise.all([
            prisma_1.default.booking.findMany({
                where,
                skip,
                take: parseInt(limit),
                orderBy: { createdAt: "desc" },
                include: {
                    customer: {
                        select: { name: true, email: true, role: true, avatarUrl: true },
                    },
                    business: { select: { companyName: true } },
                    member: { select: { name: true, role: true } },
                    driver: {
                        select: {
                            name: true,
                            phone: true,
                            avatarUrl: true,
                            driverProfile: {
                                select: {
                                    brandModel: true,
                                    plateNumber: true,
                                    vehicleColor: true,
                                },
                            },
                        },
                    },
                    extensions: true,
                    upgrade: true,
                },
            }),
            prisma_1.default.booking.count({ where }),
        ]);
        res.json({ bookings, total, page: parseInt(page), limit: parseInt(limit) });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getAllBookings = getAllBookings;
const adminCancelBooking = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { id } = req.params;
        const { reason } = req.body;
        const booking = yield prisma_1.default.booking.findUnique({ where: { id } });
        if (!booking)
            return res.status(404).json({ message: "Booking not found" });
        if (["COMPLETED", "CANCELLED"].includes(booking.status)) {
            return res.status(400).json({ message: "Cannot cancel this booking" });
        }
        const updated = yield prisma_1.default.booking.update({
            where: { id },
            data: {
                status: "CANCELLED",
                cancellationReason: reason !== null && reason !== void 0 ? reason : "Cancelled by admin",
            },
        });
        if (booking.driverId) {
            yield prisma_1.default.driverProfile.update({
                where: { userId: booking.driverId },
                data: { isAvailable: true },
            });
            (0, socket_1.getIO)().to(`user:${booking.driverId}`).emit("booking:updated", updated);
        }
        (0, socket_1.getIO)().to(`user:${booking.customerId}`).emit("booking:updated", updated);
        yield audit(req.user.id, "CANCEL_BOOKING", "BOOKING", id, { reason });
        res.json({ message: "Booking cancelled", booking: updated });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.adminCancelBooking = adminCancelBooking;
// ── DRIVER MANAGEMENT ──────────────────────────────────────────
const getAllDrivers = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { licenseStatus, isOnline, page = "1", limit = "20", dateFrom, dateTo, } = req.query;
        const skip = (parseInt(page) - 1) * parseInt(limit);
        const where = {};
        if ((0, enums_1.isEnum)(client_1.LicenseStatus, licenseStatus))
            where.licenseStatus = licenseStatus;
        if (isOnline !== undefined)
            where.isOnline = isOnline === "true";
        if (dateFrom || dateTo) {
            where.createdAt = {};
            if (dateFrom)
                where.createdAt.gte = new Date(dateFrom);
            if (dateTo)
                where.createdAt.lte = new Date(new Date(dateTo).setHours(23, 59, 59, 999));
        }
        const [drivers, total] = yield Promise.all([
            prisma_1.default.driverProfile.findMany({
                where,
                skip,
                take: parseInt(limit),
                orderBy: { createdAt: "desc" },
                include: {
                    user: {
                        select: {
                            name: true,
                            email: true,
                            phone: true,
                            isActive: true,
                            avatarUrl: true,
                        },
                    },
                },
            }),
            prisma_1.default.driverProfile.count({ where }),
        ]);
        res.json({ drivers, total });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getAllDrivers = getAllDrivers;
// Re-exports verifyDriverLicense from driver controller for convenience
// (it's already admin-only in the driver router)
// ── SETTINGS (PRICING) ─────────────────────────────────────────
const getSettings = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const cached = yield (0, redis_1.cacheGet)("admin:settings");
        if (cached)
            return res.json(cached);
        const settings = (yield prisma_1.default.appSettings.findMany({
            orderBy: { key: "asc" },
        })).filter((s) => !(0, interstateRates_1.isInterstateSettingKey)(s.key) && !(0, serviceAreas_1.isServiceAreaSettingKey)(s.key)); // managed via their own endpoints
        yield (0, redis_1.cacheSet)("admin:settings", settings, 60);
        res.json(settings);
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getSettings = getSettings;
const updateSettings = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const updates = req.body.settings;
        if (!Array.isArray(updates))
            return res.status(400).json({ message: "settings must be an array" });
        const PRICE_KEY = /^(price_|ext_price_|fuel_)/; // all numeric, >= 0
        const bad = updates.filter((u) => !u.key || (0, interstateRates_1.isInterstateSettingKey)(u.key) ||
            (0, serviceAreas_1.isServiceAreaSettingKey)(u.key) || (PRICE_KEY.test(u.key) && !(Number.isFinite(parseFloat(u.value)) && parseFloat(u.value) >= 0)));
        if (bad.length)
            return res.status(400).json({ message: `Invalid value for: ${bad.map((b) => b.key).join(", ")}` });
        const results = yield Promise.all(updates.map(({ key, value }) => prisma_1.default.appSettings.upsert({
            where: { key },
            update: { value, updatedBy: req.user.id },
            create: { key, value, updatedBy: req.user.id },
        })));
        yield audit(req.user.id, "UPDATE_SETTINGS", "SETTINGS", undefined, {
            keys: updates.map((u) => u.key),
        });
        yield (0, redis_1.cacheDel)("public:prices");
        yield (0, redis_1.cacheDel)("admin:settings");
        (0, socket_1.getIO)().emit("prices:updated");
        res.json({ message: "Settings updated", settings: results });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.updateSettings = updateSettings;
// Public endpoint - frontend fetches prices without auth
const getPublicPrices = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const cached = yield (0, redis_1.cacheGet)("public:prices");
        if (cached)
            return res.json(cached);
        const settings = yield prisma_1.default.appSettings.findMany({
            select: { key: true, value: true },
        });
        const prices = {};
        for (const s of settings)
            if (!(0, interstateRates_1.isInterstateSettingKey)(s.key) && !(0, serviceAreas_1.isServiceAreaSettingKey)(s.key))
                prices[s.key] = parseFloat(s.value);
        yield (0, redis_1.cacheSet)("public:prices", prices, 300);
        res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
        res.json(prices);
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getPublicPrices = getPublicPrices;
// ── INTERSTATE RATES (per day) ─────────────────────────────────
const getPublicInterstateRates = (_req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        // Revalidate every time: admin edits must show at once (dashboard and app).
        res.set("Cache-Control", "no-cache");
        res.json(yield (0, interstateRates_1.getInterstateRates)());
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getPublicInterstateRates = getPublicInterstateRates;
// ── SERVICE AREAS (blocked states / LGAs) ──────────────────────
const getPublicServiceAreas = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const states = (yield (0, interstateRates_1.getInterstateRates)()).map((r) => r.state);
        // Revalidate every time: admin edits must show at once (dashboard and app).
        res.set("Cache-Control", "no-cache");
        // ?t=… (admin dashboard) reads straight from the database, never a cached copy.
        res.json(yield (0, serviceAreas_1.getServiceAreas)(states, { fresh: typeof req.query.t === "string" }));
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getPublicServiceAreas = getPublicServiceAreas;
const setServiceAreaHandler = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    try {
        const states = (yield (0, interstateRates_1.getInterstateRates)()).map((r) => r.state);
        const result = yield (0, serviceAreas_1.setAreaBlocked)((_a = req.body) !== null && _a !== void 0 ? _a : {}, states, req.user.id);
        yield audit(req.user.id, result.blocked ? "BLOCK_SERVICE_AREA" : "UNBLOCK_SERVICE_AREA", "SETTINGS", undefined, result);
        (0, socket_1.getIO)().emit("prices:updated");
        res.json({ message: result.blocked ? "Area blocked" : "Area re-opened", area: result });
    }
    catch (error) {
        if (error instanceof serviceAreas_1.ServiceAreaError)
            return res.status(400).json({ message: error.message });
        res.status(500).json({ message: "Server error", error });
    }
});
exports.setServiceAreaHandler = setServiceAreaHandler;
const ratesChanged = () => __awaiter(void 0, void 0, void 0, function* () {
    yield (0, redis_1.cacheDel)("public:prices");
    yield (0, serviceAreas_1.clearServiceAreaCache)(); // the destination list follows the rate table
    (0, socket_1.getIO)().emit("prices:updated");
});
const upsertInterstateRateHandler = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    try {
        const rate = yield (0, interstateRates_1.upsertInterstateRate)((_a = req.body) === null || _a === void 0 ? void 0 : _a.state, (_b = req.body) === null || _b === void 0 ? void 0 : _b.pricePerDay, req.user.id);
        yield audit(req.user.id, "UPSERT_INTERSTATE_RATE", "SETTINGS", undefined, rate);
        yield ratesChanged();
        res.json({ message: "Interstate rate saved", rate });
    }
    catch (error) {
        if (error instanceof interstateRates_1.InterstateRateError)
            return res.status(400).json({ message: error.message });
        res.status(500).json({ message: "Server error", error });
    }
});
exports.upsertInterstateRateHandler = upsertInterstateRateHandler;
const deleteInterstateRateHandler = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    try {
        const state = String((_a = req.params.state) !== null && _a !== void 0 ? _a : "");
        if (!(yield (0, interstateRates_1.deleteInterstateRate)(state)))
            return res.status(404).json({ message: "State not found" });
        yield audit(req.user.id, "DELETE_INTERSTATE_RATE", "SETTINGS", undefined, { state });
        yield ratesChanged();
        res.json({ message: "State removed" });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.deleteInterstateRateHandler = deleteInterstateRateHandler;
// ── PROMO CODES ────────────────────────────────────────────────
const createPromo = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { code, description, discountType, discountValue, minBookingAmount, maxDiscount, usageLimit, expiresAt, targetType, targetUserIds, targetRole, } = req.body;
        const existing = yield prisma_1.default.promoCode.findUnique({
            where: { code: code.toUpperCase() },
        });
        if (existing)
            return res.status(400).json({ message: "Promo code already exists" });
        const promo = yield prisma_1.default.promoCode.create({
            data: {
                code: code.toUpperCase(),
                description,
                discountType,
                discountValue,
                minBookingAmount: minBookingAmount !== null && minBookingAmount !== void 0 ? minBookingAmount : null,
                maxDiscount: maxDiscount !== null && maxDiscount !== void 0 ? maxDiscount : null,
                usageLimit: usageLimit !== null && usageLimit !== void 0 ? usageLimit : null,
                expiresAt: expiresAt ? new Date(expiresAt) : null,
                targetType: targetType !== null && targetType !== void 0 ? targetType : "ALL",
                targetUserIds: targetUserIds !== null && targetUserIds !== void 0 ? targetUserIds : [],
                targetRole: targetRole !== null && targetRole !== void 0 ? targetRole : null,
                createdBy: req.user.id,
            },
        });
        yield audit(req.user.id, "CREATE_PROMO", "SETTINGS", promo.id, {
            code: promo.code,
        });
        res.status(201).json({ message: "Promo created", promo });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.createPromo = createPromo;
const getAllPromos = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const promos = yield prisma_1.default.promoCode.findMany({
            orderBy: { createdAt: "desc" },
            include: {
                _count: { select: { usages: true } },
                // Recent redemptions, shown in the dashboard's auto-assignment log.
                usages: {
                    orderBy: { createdAt: "desc" },
                    take: 20,
                    select: { userId: true, bookingId: true, createdAt: true },
                },
            },
        });
        res.json(promos);
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getAllPromos = getAllPromos;
const togglePromo = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const promo = yield prisma_1.default.promoCode.findUnique({
            where: { id: req.params.id },
        });
        if (!promo)
            return res.status(404).json({ message: "Promo not found" });
        const updated = yield prisma_1.default.promoCode.update({
            where: { id: req.params.id },
            data: { isActive: !promo.isActive },
        });
        yield audit(req.user.id, updated.isActive ? "ENABLE_PROMO" : "DISABLE_PROMO", "SETTINGS", promo.id);
        res.json({
            message: `Promo ${updated.isActive ? "enabled" : "disabled"}`,
            promo: updated,
        });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.togglePromo = togglePromo;
const deletePromo = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        yield prisma_1.default.promoUsage.deleteMany({ where: { promoId: req.params.id } });
        yield prisma_1.default.promoCode.delete({ where: { id: req.params.id } });
        yield audit(req.user.id, "DELETE_PROMO", "SETTINGS", req.params.id);
        res.json({ message: "Promo deleted" });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.deletePromo = deletePromo;
// ── PROMO VALIDATION (called from booking flow) ───────────────
// export const validatePromoCode = async (req: AuthRequest, res: Response) => {
//   try {
//     const { code, bookingAmount } = req.body;
//     const userId = req.user!.id;
//     const user = await prisma.user.findUnique({
//       where: { id: userId },
//       select: { role: true },
//     });
//     const promo = await prisma.promoCode.findUnique({
//       where: { code: code.toUpperCase() },
//     });
//     if (!promo || !promo.isActive)
//       return res
//         .status(404)
//         .json({ message: "Invalid or inactive promo code" });
//     if (promo.expiresAt && new Date() > promo.expiresAt)
//       return res.status(400).json({ message: "Promo code has expired" });
//     if (promo.usageLimit && promo.usedCount >= promo.usageLimit)
//       return res
//         .status(400)
//         .json({ message: "Promo code usage limit reached" });
//     if (promo.minBookingAmount && bookingAmount < promo.minBookingAmount) {
//       return res.status(400).json({
//         message: `Minimum booking amount is ₦${promo.minBookingAmount.toLocaleString()}`,
//       });
//     }
//     // Check targeting
//     if (
//       promo.targetType === "USER_SPECIFIC" &&
//       !promo.targetUserIds.includes(userId)
//     ) {
//       return res
//         .status(403)
//         .json({ message: "This promo code is not available for your account" });
//     }
//     if (promo.targetType === "INDIVIDUAL" && user?.role !== "INDIVIDUAL") {
//       return res
//         .status(403)
//         .json({ message: "This promo is for individual customers only" });
//     }
//     if (promo.targetType === "BUSINESS" && user?.role !== "BUSINESS") {
//       return res
//         .status(403)
//         .json({ message: "This promo is for business customers only" });
//     }
//     // Check if user already used this promo
//     const alreadyUsed = await prisma.promoUsage.findFirst({
//       where: { promoId: promo.id, userId },
//     });
//     if (alreadyUsed)
//       return res
//         .status(400)
//         .json({ message: "You have already used this promo code" });
//     // Calculate discount
//     let discountAmount = 0;
//     if (promo.discountType === "PERCENTAGE") {
//       discountAmount = (bookingAmount * promo.discountValue) / 100;
//       if (promo.maxDiscount)
//         discountAmount = Math.min(discountAmount, promo.maxDiscount);
//     } else {
//       discountAmount = Math.min(promo.discountValue, bookingAmount);
//     }
//     const finalAmount = bookingAmount - discountAmount;
//     res.json({
//       valid: true,
//       discountAmount,
//       finalAmount,
//       promo: { code: promo.code, description: promo.description },
//     });
//   } catch (error) {
//     res.status(500).json({ message: "Server error", error });
//   }
// };
const validatePromoCode = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    try {
        const { code, bookingAmount } = req.body;
        const r = yield (0, promo_1.calculatePromoDiscount)(code, req.user.id, bookingAmount);
        res.json({
            valid: true,
            discountAmount: r.discountAmount,
            finalAmount: r.finalAmount,
            description: (_a = r.promo.description) !== null && _a !== void 0 ? _a : "Promo applied", // ← what the app reads
            promo: { code: r.code, description: r.promo.description },
        });
    }
    catch (error) {
        if (error instanceof promo_1.PromoError)
            return res.status(error.status).json({ message: error.message });
        res.status(500).json({ message: "Server error", error });
    }
});
exports.validatePromoCode = validatePromoCode;
// Call this after successful payment to log promo usage
const recordPromoUsage = (promoCode, userId, bookingId, discountAmount) => __awaiter(void 0, void 0, void 0, function* () {
    const promo = yield prisma_1.default.promoCode.findUnique({
        where: { code: promoCode.toUpperCase() },
    });
    if (!promo)
        return;
    yield prisma_1.default.promoUsage.create({
        data: { promoId: promo.id, userId, bookingId, discountAmount },
    });
    yield prisma_1.default.promoCode.update({
        where: { id: promo.id },
        data: { usedCount: { increment: 1 } },
    });
});
exports.recordPromoUsage = recordPromoUsage;
// ── AUDIT LOG ──────────────────────────────────────────────────
const getAuditLog = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { page = "1", limit = "50" } = req.query;
        const skip = (parseInt(page) - 1) * parseInt(limit);
        const [logs, total] = yield Promise.all([
            prisma_1.default.adminAuditLog.findMany({
                skip,
                take: parseInt(limit),
                orderBy: { createdAt: "desc" },
                include: { admin: { select: { name: true, email: true } } },
            }),
            prisma_1.default.adminAuditLog.count(),
        ]);
        res.json({ logs, total });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getAuditLog = getAuditLog;
const assignPromoToUsers = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { userIds, 
        // Existing promo path
        promoId, 
        // New promo path
        code, description, discountValue, discountType, expiresInDays = 30, 
        // Notification flags
        sendPush = true, sendEmail: doEmail = true, } = req.body;
        if (!(userIds === null || userIds === void 0 ? void 0 : userIds.length)) {
            return res.status(400).json({ message: "No users specified" });
        }
        let promo;
        if (promoId) {
            // ── Use existing promo ──
            promo = yield prisma_1.default.promoCode.findUnique({ where: { id: promoId } });
            if (!promo)
                return res.status(404).json({ message: "Promo not found" });
            if (!promo.isActive)
                return res.status(400).json({ message: "Promo is not active" });
            if (promo.targetType === 'USER_SPECIFIC') {
                const merged = Array.from(new Set([...promo.targetUserIds, ...userIds]));
                promo = yield prisma_1.default.promoCode.update({
                    where: { id: promoId },
                    data: { targetUserIds: merged },
                });
            }
        }
        else {
            // ── Create new promo on the fly ──
            if (!code || discountValue === undefined) {
                return res
                    .status(400)
                    .json({ message: "code and discountValue are required" });
            }
            const upperCode = code.toUpperCase();
            const existing = yield prisma_1.default.promoCode.findUnique({
                where: { code: upperCode },
            });
            if (existing)
                return res.status(400).json({ message: "Promo code already exists" });
            const expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000);
            promo = yield prisma_1.default.promoCode.create({
                data: {
                    code: upperCode,
                    description: description !== null && description !== void 0 ? description : null,
                    discountType: discountType !== null && discountType !== void 0 ? discountType : "PERCENTAGE",
                    discountValue,
                    usageLimit: userIds.length, // one use per targeted user
                    expiresAt,
                    targetType: "USER_SPECIFIC",
                    targetUserIds: userIds,
                    isActive: true,
                    createdBy: req.user.id,
                },
            });
        }
        // ── Fetch targeted users ──
        const users = yield prisma_1.default.user.findMany({
            where: { id: { in: userIds }, isDeleted: false, isActive: true },
            select: { id: true, email: true, name: true },
        });
        if (!users.length) {
            return res.status(404).json({ message: "No valid users found" });
        }
        // ── Notify each user ──
        yield Promise.allSettled(users.map((u) => __awaiter(void 0, void 0, void 0, function* () {
            var _a, _b, _c;
            if (sendPush) {
                yield (0, notifications_1.createNotification)(u.id, "🎉 You have a new promo!", `${(_a = promo.description) !== null && _a !== void 0 ? _a : "Special offer"} - Code: ${promo.code}`, "PROMO_GRANTED", undefined);
            }
            if (doEmail) {
                yield (0, email_service_1.sendPromoEmail)(u.email, u.name, promo.code, (_b = promo.description) !== null && _b !== void 0 ? _b : "Special offer just for you", promo.discountValue, promo.discountType, (_c = promo.expiresAt) !== null && _c !== void 0 ? _c : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000));
            }
        })));
        yield audit(req.user.id, "ASSIGN_PROMO", "SETTINGS", promo.id, {
            userIds,
            code: promo.code,
            notifiedPush: sendPush,
            notifiedEmail: doEmail,
        });
        res.status(201).json({
            message: `Promo "${promo.code}" assigned and ${sendPush || doEmail ? "notifications sent" : "no notifications sent"} to ${users.length} user(s)`,
            promo,
            notifiedCount: users.length,
        });
    }
    catch (error) {
        console.error("assignPromoToUsers error:", error);
        res.status(500).json({ message: "Server error", error });
    }
});
exports.assignPromoToUsers = assignPromoToUsers;
const slugify = (s) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const bustAddOns = () => __awaiter(void 0, void 0, void 0, function* () { yield (0, redis_1.cacheDel)("public:addons"); (0, socket_1.getIO)().emit("addons:updated"); });
const getAdminAddOns = (_req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        res.json(yield prisma_1.default.addOn.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }));
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getAdminAddOns = getAdminAddOns;
const createAddOn = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { label, price, sortOrder = 0 } = req.body;
        const p = Number(price);
        const key = slugify(label !== null && label !== void 0 ? label : "");
        if (!key || !Number.isFinite(p) || p < 0)
            return res.status(400).json({ message: "A label and a non-negative price are required" });
        if (yield prisma_1.default.addOn.findUnique({ where: { key } }))
            return res.status(400).json({ message: "An add-on with this name already exists" });
        const addOn = yield prisma_1.default.addOn.create({ data: { key, label: label.trim(), price: p, sortOrder } });
        yield bustAddOns();
        yield audit(req.user.id, "CREATE_ADDON", "SETTINGS", addOn.id, { key, price: p });
        res.status(201).json(addOn);
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.createAddOn = createAddOn;
const updateAddOn = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { label, price, isActive, sortOrder } = req.body;
        const data = {};
        if (label !== undefined)
            data.label = String(label).trim();
        if (price !== undefined) {
            const p = Number(price);
            if (!Number.isFinite(p) || p < 0)
                return res.status(400).json({ message: "Invalid price" });
            data.price = p;
        }
        if (isActive !== undefined)
            data.isActive = !!isActive;
        if (sortOrder !== undefined)
            data.sortOrder = Number(sortOrder);
        const addOn = yield prisma_1.default.addOn.update({ where: { id: req.params.id }, data });
        yield bustAddOns();
        yield audit(req.user.id, "UPDATE_ADDON", "SETTINGS", addOn.id, data);
        res.json(addOn);
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.updateAddOn = updateAddOn;
const deleteAddOn = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        // Safe to hard-delete: bookings store add-on labels as strings, not FK references.
        yield prisma_1.default.addOn.delete({ where: { id: req.params.id } });
        yield bustAddOns();
        yield audit(req.user.id, "DELETE_ADDON", "SETTINGS", req.params.id);
        res.json({ message: "Add-on deleted" });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.deleteAddOn = deleteAddOn;
// Public: mobile apps
const getPublicAddOns = (_req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const cached = yield (0, redis_1.cacheGet)("public:addons");
        if (cached)
            return res.json(cached);
        const addOns = yield prisma_1.default.addOn.findMany({
            where: { isActive: true },
            orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
            select: { key: true, label: true, price: true },
        });
        yield (0, redis_1.cacheSet)("public:addons", addOns, 300);
        res.json(addOns);
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getPublicAddOns = getPublicAddOns;
