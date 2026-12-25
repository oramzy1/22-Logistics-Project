import bcrypt from "bcryptjs";
import { Request, Response } from "express";
import { AddOn, BookingStatus, LicenseStatus, Prisma, PromoCode, Role } from "@prisma/client";
import { isEnum } from "../lib/enums";
import { buildSession } from "../lib/session";
import { getSecurity, methodsOf, twoFactorChallenge } from "../lib/twoFactor";
import { forgetAdminAccess, getAdminAccess } from "../lib/adminAccess";
import { forgetSwitches, isSwitchKey } from "../lib/appSwitches";
import { refundTransaction } from "../lib/paystack";
import { setupRequired } from "./adminTeam.controller";
import { nudgeWaitlist } from "../lib/fleetDispatch";
import prisma from "../lib/prisma";
import { getIO } from "../lib/socket";
import { AuthRequest } from "../middlewares/auth.middleware";
import { createNotification } from "../lib/notifications";
import { sendPromoEmail } from "../lib/email.service";
import { cacheDel, cacheGet, cacheSet } from "../lib/redis";
import { calculatePromoDiscount, parsePromoInput, PromoError } from "../lib/promo";
import {
  clearServiceAreaCache,
  getServiceAreas,
  isServiceAreaSettingKey,
  ServiceAreaError,
  setAreaBlocked,
} from "../lib/serviceAreas";
import {
  deleteInterstateRate,
  getInterstateRates,
  InterstateRateError,
  isInterstateSettingKey,
  upsertInterstateRate,
} from "../lib/interstateRates";

// import { Prisma } from "@prisma/client";

// ── Helper: write audit log ─────────────────────────────────────
async function audit(
  adminId: string,
  action: string,
  targetType: string,
  targetId?: string,
  metadata?: object,
) {
  await prisma.adminAuditLog.create({
    data: { adminId, action, targetType, targetId, metadata },
  });
}

// ── AUTH ────────────────────────────────────────────────────────
export const adminLogin = async (req: Request, res: Response) => {
  try {
    const { email, password } = req.body ?? {};
    if (typeof email !== "string" || typeof password !== "string")
      return res.status(401).json({ message: "Invalid credentials" });
    const user = await prisma.user.findUnique({
      where: { email: email.trim().toLowerCase() },
    });

    if (!user || user.role !== "ADMIN" || !user.isActive || user.isDeleted) {
      return res.status(401).json({ message: "Invalid credentials" });
    }
    if (!user.password)
      return res.status(401).json({ message: "Invalid credentials" });

    const match = await bcrypt.compare(password, user.password);
    if (!match) return res.status(401).json({ message: "Invalid credentials" });

    // An admin required to use two-step verification sets it up before any session.
    const access = await getAdminAccess(user.id);
    if (access?.require2fa && !methodsOf(await getSecurity(user.id)).length)
      return res.status(403).json(setupRequired(user));

    const challenge = await twoFactorChallenge(user, req.body.trustToken);
    if (challenge) return res.status(403).json(challenge);

    const { token, user: signedIn } = buildSession({ ...user, driverProfile: null, businessProfile: null });
    res.json({ token, user: signedIn });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const getDashboardStats = async (req: AuthRequest, res: Response) => {
  try {
    const cached = await cacheGet("admin:dashboard");
    if (cached) return res.json(cached);
    const now = new Date();
    const todayStart = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    );
    const yesterdayStart = new Date(todayStart.getTime() - 86400000);
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const yearStart = new Date(now.getFullYear(), 0, 1);
    const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const lastMonthEnd = new Date(now.getFullYear(), now.getMonth(), 1);
    const weekAgo = new Date(now.getTime() - 7 * 86400000);

    const [
      totalBookings,
      bookingsYesterday,
      totalRevenueAgg,
      revenueYesterdayAgg,
      revenueTodayAgg,
      revenueThisMonthAgg,
      revenueLastMonthAgg,
      revenueThisYearAgg,
      activeDrivers,
      pendingLicenses,
      registeredUsers,
      registeredUsersThisWeek,
      pendingBookings,
      confirmedBookings,
      cancelledBookings,
      completedBookings,
      businessRevenueAgg,
      individualRevenueAgg,
      recentTransactions,
    ] = await Promise.all([
      prisma.booking.count({ where: { paymentStatus: "PAID" } }),
      prisma.booking.count({
        where: {
          paymentStatus: "PAID",
          createdAt: { gte: yesterdayStart, lt: todayStart },
        },
      }),
      prisma.booking.aggregate({
        where: { paymentStatus: "PAID" },
        _sum: { totalAmount: true },
      }),
      prisma.booking.aggregate({ 
        where: {
          paymentStatus: "PAID",
          createdAt: { gte: yesterdayStart, lt: todayStart },
        },
        _sum: { totalAmount: true },
      }),
      prisma.booking.aggregate({
        where: { paymentStatus: "PAID", createdAt: { gte: todayStart } },
        _sum: { totalAmount: true },
      }),
      prisma.booking.aggregate({
        where: { paymentStatus: "PAID", createdAt: { gte: monthStart } },
        _sum: { totalAmount: true },
      }),
      prisma.booking.aggregate({
        where: {
          paymentStatus: "PAID",
          createdAt: { gte: lastMonthStart, lt: lastMonthEnd },
        },
        _sum: { totalAmount: true },
      }),
      prisma.booking.aggregate({
        where: { paymentStatus: "PAID", createdAt: { gte: yearStart } },
        _sum: { totalAmount: true },
      }),
      prisma.driverProfile.count({ where: { isOnline: true } }),
      // ── FIX: no isDeleted filter on licenseStatus ──
      prisma.driverProfile.count({ where: { licenseStatus: "PENDING" } }),
      // ── FIX: guard isDeleted with a try - fall back if column missing ──
      prisma.user.count({
        where: { role: { in: ["INDIVIDUAL", "BUSINESS"] } },
      }),
      prisma.user.count({
        where: {
          role: { in: ["INDIVIDUAL", "BUSINESS"] },
          createdAt: { gte: weekAgo },
        },
      }),
      prisma.booking.count({ where: { status: "PENDING" } }),
      prisma.booking.count({
        where: {
          status: { in: ["AWAITING_DRIVER", "ACCEPTED", "IN_PROGRESS"] },
        },
      }),
      prisma.booking.count({ where: { status: "CANCELLED" } }),
      prisma.booking.count({ where: { status: "COMPLETED" } }),
      prisma.booking.aggregate({
        where: { paymentStatus: "PAID", rideType: "BUSINESS" },
        _sum: { totalAmount: true },
        _count: { id: true },
      }),
      prisma.booking.aggregate({
        where: { paymentStatus: "PAID", rideType: "INDIVIDUAL" },
        _sum: { totalAmount: true },
        _count: { id: true },
      }),
      prisma.booking.findMany({
        where: { paymentStatus: "PAID" },
        orderBy: { createdAt: "desc" },
        take: 10,
        include: { customer: { select: { name: true, role: true } } },
      }),
    ]);

    // ── Raw queries in separate try blocks so one failure doesn't kill everything ──
    let weeklyRevenue: { day: string; v: number }[] = [];
    try {
      const raw = await prisma.$queryRaw<{ day: string; revenue: string }[]>`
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
    } catch (e) {
      console.error("weeklyRevenue query failed:", e);
    }

    const totalRevenue = totalRevenueAgg._sum.totalAmount ?? 0;
    const revenueToday = revenueTodayAgg._sum.totalAmount ?? 0;
    const revenueThisMonth = revenueThisMonthAgg._sum.totalAmount ?? 0;
    const revenueLastMonth = revenueLastMonthAgg._sum.totalAmount ?? 0;
    const revenueThisYear = revenueThisYearAgg._sum.totalAmount ?? 0;

    const revenueChangePct =
      revenueLastMonth > 0
        ? Math.round(
            ((revenueThisMonth - revenueLastMonth) / revenueLastMonth) * 100,
          )
        : 0;

    const refundsPending = await prisma.booking.count({ where: { refundRequested: true, paymentStatus: "PAID" } });

    const responseData = {
      refundsPending,
      totalBookings,
      bookingsChangeFromYesterday: bookingsYesterday,
      totalRevenue,
      revenueToday,
      revenueThisMonth,
      revenueThisYear,
      revenueChangePct,
      revenueYesterday: revenueYesterdayAgg._sum.totalAmount ?? 0,
      activeDrivers,
      pendingAssignments: confirmedBookings,
      registeredUsers,
      registeredUsersThisWeek,
      pendingBookings,
      confirmedBookings,
      cancelledBookings,
      completedBookings,
      pendingLicenses,
      businessRevenue: businessRevenueAgg._sum.totalAmount ?? 0,
      businessTxnCount: businessRevenueAgg._count.id,
      individualRevenue: individualRevenueAgg._sum.totalAmount ?? 0,
      individualTxnCount: individualRevenueAgg._count.id,
      recentTransactions,
      weeklyRevenue,
    };

    await cacheSet("admin:dashboard", responseData, 10);

    res.json(responseData);
  } catch (error) {
    console.error("getDashboardStats error:", error);
    res.status(500).json({ message: "Server error", error });
  }
};
export const getChartData = async (req: AuthRequest, res: Response) => {
  try {
    const { period = "7d", rideType } = req.query as Record<string, string>;

    const periodMap: Record<
      string,
      { start: Date; trunc: string; fmt: string }
    > = {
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

    const { start, trunc, fmt } = periodMap[period] ?? periodMap["7d"];

    // Whitelist-safe: trunc and fmt come only from our own map above, never user input
    const rideTypeClause =
      rideType && rideType !== "ALL"
        ? `AND "rideType" = '${rideType === "BUSINESS" ? "BUSINESS" : "INDIVIDUAL"}'`
        : "";

    const [revenueRaw, bookingRaw] = await Promise.all([
      prisma.$queryRawUnsafe<{ label: string; v: string }[]>(
        `
        SELECT
          TO_CHAR(DATE_TRUNC('${trunc}', "createdAt"), '${fmt}') AS label,
          COALESCE(SUM("totalAmount"), 0)::text AS v
        FROM "Booking"
        WHERE "paymentStatus" = 'PAID'
          AND "createdAt" >= $1
          ${rideTypeClause}
        GROUP BY DATE_TRUNC('${trunc}', "createdAt")
        ORDER BY DATE_TRUNC('${trunc}', "createdAt") ASC
      `,
        start,
      ),
      prisma.$queryRawUnsafe<{ label: string; v: string }[]>(
        `
        SELECT
          TO_CHAR(DATE_TRUNC('${trunc}', "createdAt"), '${fmt}') AS label,
          COUNT(*)::text AS v
        FROM "Booking"
        WHERE "paymentStatus" = 'PAID'
          AND "createdAt" >= $1
          ${rideTypeClause}
        GROUP BY DATE_TRUNC('${trunc}', "createdAt")
        ORDER BY DATE_TRUNC('${trunc}', "createdAt") ASC
      `,
        start,
      ),
    ]);

    const rideTypeWhere: Prisma.BookingWhereInput =
      rideType && rideType !== "ALL" ? { rideType: rideType as Role } : {};
    const [scheduled, completed, cancelled] = await Promise.all([
      prisma.booking.count({
        where: {
          ...rideTypeWhere,
          paymentStatus: "PAID",
          status: { in: ["AWAITING_DRIVER", "ACCEPTED", "IN_PROGRESS"] },
          createdAt: { gte: start },
        },
      }),
      prisma.booking.count({
        where: {
          ...rideTypeWhere,
          paymentStatus: "PAID",
          status: "COMPLETED",
          createdAt: { gte: start },
        },
      }),
      prisma.booking.count({
        where: {
          ...rideTypeWhere,
          paymentStatus: "PAID",
          status: "CANCELLED",
          createdAt: { gte: start },
        },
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
  } catch (error) {
    console.error("getChartData error:", error);
    res.status(500).json({ message: "Server error", error });
  }
};

// ── USER MANAGEMENT ────────────────────────────────────────────
export const getAllUsers = async (req: AuthRequest, res: Response) => {
  try {
    const {
      role,
      search,
      page = "1",
      limit = "20",
      isActive,
      dateFrom,
      dateTo,
    } = req.query as Record<string, string>;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const where: Prisma.UserWhereInput = { isDeleted: false };
    if (role) {
  // Unknown values are ignored rather than crashing the Prisma query.
  const roles = role.split(',').filter((r: string): r is Role => isEnum(Role, r));
  where.role = { in: roles };
}
    if (isActive !== undefined) where.isActive = isActive === "true";
    if (dateFrom || dateTo) {
      where.createdAt = {};
      if (dateFrom) where.createdAt.gte = new Date(dateFrom);
      if (dateTo)
        where.createdAt.lte = new Date(
          new Date(dateTo).setHours(23, 59, 59, 999),
        );
    }
    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { email: { contains: search, mode: "insensitive" } },
      ];
    }

    const [users, total] = await Promise.all([
      prisma.user.findMany({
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
      prisma.user.count({ where }),
    ]);

    res.json({ users, total, page: parseInt(page), limit: parseInt(limit) });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const getUserById = async (req: AuthRequest, res: Response) => {
  try {
    const user = await prisma.user.findFirst({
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
    if (!user) return res.status(404).json({ message: "User not found" });
    res.json(user);
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const updateUserRole = async (req: AuthRequest, res: Response) => {
  try {
    const { role } = req.body;
    // Admins are added only by invitation (Admin Team), so every admin has a role.
    const validRoles = ["INDIVIDUAL", "BUSINESS", "DRIVER"];
    if (!validRoles.includes(role))
      return res.status(400).json({ message: "Invalid role. Add admins from Admin Team." });
    const current = await prisma.user.findUnique({ where: { id: req.params.id }, select: { role: true } });
    if (!current) return res.status(404).json({ message: "User not found" });
    if (current.role === "ADMIN")
      return res.status(400).json({ message: "Manage admin accounts from Admin Team." });

    const updated = await prisma.user.update({
      where: { id: req.params.id },
      data: { role },
    });
    await audit(req.user!.id, "UPDATE_ROLE", "USER", req.params.id, {
      newRole: role,
    });
    res.json({ message: "Role updated", user: updated });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const setUserActiveStatus = async (req: AuthRequest, res: Response) => {
  try {
    const { isActive } = req.body;
    const target = await prisma.user.findUnique({ where: { id: req.params.id }, select: { role: true } });
    if (target?.role === "ADMIN")
      return res.status(400).json({ message: "Manage admin accounts from Admin Team." });
    const updated = await prisma.user.update({
      where: { id: req.params.id },
      data: { isActive },
    });
    await audit(
      req.user!.id,
      isActive ? "REACTIVATE_USER" : "DEACTIVATE_USER",
      "USER",
      req.params.id,
    );
    getIO()
      .to(`user:${req.params.id}`)
      .emit("account:status_changed", { isActive });
    res.json({
      message: `User ${isActive ? "activated" : "deactivated"}`,
      user: updated,
    });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const adminDeleteUser = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const user = await prisma.user.findUnique({
      where: { id },
      include: {
        _count: {
          select: { bookingsAsCustomer: true, bookingsAsDriver: true },
        },
      },
    });
    if (!user) return res.status(404).json({ message: "User not found" });
    if (user.role === "ADMIN")
      return res.status(400).json({ message: "Manage admin accounts from Admin Team." });

    const hasHistory =
      user._count.bookingsAsCustomer > 0 || user._count.bookingsAsDriver > 0;

    if (hasHistory) {
      // Soft delete - anonymize PII, keep booking records intact
      await prisma.user.update({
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
    } else {
      // Hard delete - no booking history, safe to cascade
      await prisma.notification.deleteMany({ where: { userId: id } });
      await prisma.driverProfile.deleteMany({ where: { userId: id } });
      await prisma.businessProfile.deleteMany({ where: { userId: id } });
      await prisma.user.delete({ where: { id } });
    }

    await audit(
      req.user!.id,
      hasHistory ? "SOFT_DELETE_USER" : "HARD_DELETE_USER",
      "USER",
      id,
    );
    res.json({
      message: "User deleted",
      method: hasHistory ? "anonymized" : "hard_deleted",
    });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

// ── BOOKING MANAGEMENT ─────────────────────────────────────────
export const getAllBookings = async (req: AuthRequest, res: Response) => {
  try {
    const {
      status,
      rideType,
      search,
      page = "1",
      limit = "20",
      dateFrom,
      dateTo,
    } = req.query as Record<string, string>;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const where: Prisma.BookingWhereInput = {};
    if (isEnum(BookingStatus, status)) where.status = status;
    if (isEnum(Role, rideType)) where.rideType = rideType;
    if (dateFrom || dateTo) {
      where.createdAt = {};
      if (dateFrom) where.createdAt.gte = new Date(dateFrom);
      if (dateTo)
        where.createdAt.lte = new Date(
          new Date(dateTo).setHours(23, 59, 59, 999),
        );
    }
    if (req.query.customerId) where.customerId = req.query.customerId as string;
    // Refund queue: asked for and still paid, or already refunded.
    if (req.query.refund === "pending") Object.assign(where, { refundRequested: true, paymentStatus: "PAID" });
    if (req.query.refund === "refunded") where.paymentStatus = "REFUNDED";
    if (search) {
      where.OR = [
        { trackingId: { contains: search, mode: "insensitive" } },
        { customer: { name: { contains: search, mode: "insensitive" } } },
      ];
    }

    const [bookings, total] = await Promise.all([
      prisma.booking.findMany({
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
          vehicle: { select: { id: true, code: true, brand: true, model: true, type: true, color: true, plateNumber: true } },
        },
      }),
      prisma.booking.count({ where }),
    ]);

    res.json({ bookings, total, page: parseInt(page), limit: parseInt(limit) });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const adminCancelBooking = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { reason } = req.body;

    const booking = await prisma.booking.findUnique({ where: { id } });
    if (!booking) return res.status(404).json({ message: "Booking not found" });
    if (["COMPLETED", "CANCELLED"].includes(booking.status)) {
      return res.status(400).json({ message: "Cannot cancel this booking" });
    }

    const updated = await prisma.booking.update({
      where: { id },
      data: {
        status: "CANCELLED",
        cancellationReason: reason ?? "Cancelled by admin",
        // Paid trips we cancel are owed back: they join the refund queue.
        ...(booking.paymentStatus === "PAID" ? { refundRequested: true } : {}),
      },
    });

    if (booking.driverId) {
      await prisma.driverProfile.update({
        where: { userId: booking.driverId },
        data: { isAvailable: true },
      });
      getIO().to(`user:${booking.driverId}`).emit("booking:updated", updated);
    }
    getIO().to(`user:${booking.customerId}`).emit("booking:updated", updated);

    await audit(req.user!.id, "CANCEL_BOOKING", "BOOKING", id, { reason });
    nudgeWaitlist();
    res.json({ message: "Booking cancelled", booking: updated });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

// ── REFUNDS ────────────────────────────────────────────────────
// action "paystack": refund the full payment through Paystack now.
// action "manual":   it was already refunded in Paystack (or by bank transfer).
// action "decline":  no refund is due; the request leaves the queue.
// Extension and upgrade payments are separate Paystack transactions and are
// not included: refund those in Paystack if they are owed too.
export const resolveRefund = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const action = req.body?.action;
    const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 500) : "";
    if (!["paystack", "manual", "decline"].includes(action))
      return res.status(400).json({ message: "Choose how to resolve this refund" });
    if (action === "decline" && !note)
      return res.status(400).json({ message: "Please give the customer a reason" });

    const booking = await prisma.booking.findUnique({ where: { id } });
    if (!booking) return res.status(404).json({ message: "Booking not found" });
    if (booking.paymentStatus !== "PAID")
      return res.status(400).json({ message: booking.paymentStatus === "REFUNDED" ? "This booking was already refunded" : "This booking was never paid" });
    if (action !== "manual" && booking.status !== "CANCELLED")
      return res.status(400).json({ message: "Cancel the booking before refunding it" });

    let paystackStatus: string | undefined;
    if (action === "paystack") {
      if (!booking.paymentRef) return res.status(400).json({ message: "This booking has no Paystack reference. Refund it in Paystack, then choose 'Already refunded'." });
      try {
        paystackStatus = (await refundTransaction(booking.paymentRef, note || undefined)).status;
      } catch (e) {
        const msg = (e as { response?: { data?: { message?: string } } }).response?.data?.message;
        return res.status(502).json({ message: `Paystack didn't accept the refund${msg ? `: ${msg}` : ""}. Nothing was changed.` });
      }
    }

    // Only a booking still paid changes, so two admins can't refund it twice.
    const changed = await prisma.booking.updateMany({
      where: { id, paymentStatus: "PAID" },
      data: action === "decline" ? { refundRequested: false } : { paymentStatus: "REFUNDED", refundRequested: false },
    });
    if (!changed.count) return res.status(409).json({ message: "Another admin already resolved this refund" });

    const amount = `₦${booking.totalAmount.toLocaleString("en-NG")}`;
    await createNotification(
      booking.customerId,
      action === "decline" ? "Refund Request Declined" : "Refund Processed",
      action === "decline"
        ? `Your refund request for booking ${booking.trackingId ?? ""} was declined: ${note}`
        : `Your refund of ${amount} for booking ${booking.trackingId ?? ""} has been processed. It can take 3 to 10 working days to reach your account, depending on your bank.`,
      "REFUND",
      id,
    );
    await audit(req.user!.id, action === "decline" ? "DECLINE_REFUND" : "REFUND_BOOKING", "BOOKING", id, {
      action, note, amount: booking.totalAmount, paystackStatus,
    });
    await cacheDel("admin:dashboard");
    getIO().to(`user:${booking.customerId}`).emit("booking:updated", { id, paymentStatus: action === "decline" ? "PAID" : "REFUNDED" });
    res.json({ message: action === "decline" ? "Refund request declined" : "Refund recorded", paystackStatus });
  } catch (error) {
    console.error("resolveRefund error:", error instanceof Error ? error.message : error);
    res.status(500).json({ message: "Server error" });
  }
};

// ── DRIVER MANAGEMENT ──────────────────────────────────────────
export const getAllDrivers = async (req: AuthRequest, res: Response) => {
  try {
    const {
      licenseStatus,
      isOnline,
      page = "1",
      limit = "20",
      dateFrom,
      dateTo,
    } = req.query as Record<string, string>;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const where: Prisma.DriverProfileWhereInput = {};
    if (isEnum(LicenseStatus, licenseStatus)) where.licenseStatus = licenseStatus;
    if (isOnline !== undefined) where.isOnline = isOnline === "true";

    if (dateFrom || dateTo) {
      where.createdAt = {};
      if (dateFrom) where.createdAt.gte = new Date(dateFrom);
      if (dateTo)
        where.createdAt.lte = new Date(
          new Date(dateTo).setHours(23, 59, 59, 999),
        );
    }

    const [drivers, total] = await Promise.all([
      prisma.driverProfile.findMany({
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
      prisma.driverProfile.count({ where }),
    ]);

    res.json({ drivers, total });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

// Re-exports verifyDriverLicense from driver controller for convenience
// (it's already admin-only in the driver router)

// ── SETTINGS (PRICING) ─────────────────────────────────────────
// "Reminder sent" markers share this table (lib/reminderSchedule.ts) and contain
// booking ids, so they stay out of the settings and public price lists.
const NOT_REMINDER_MARKERS = { NOT: { key: { startsWith: "reminder:" } } };

export const getSettings = async (req: AuthRequest, res: Response) => {
  try {
    const cached = await cacheGet("admin:settings");
    if (cached) return res.json(cached);
    const settings = (await prisma.appSettings.findMany({
      where: NOT_REMINDER_MARKERS,
      orderBy: { key: "asc" },
    })).filter((s) => !isInterstateSettingKey(s.key) && !isServiceAreaSettingKey(s.key) && !s.key.startsWith("fleet_")); // managed via their own endpoints
    await cacheSet("admin:settings", settings, 60);
    res.json(settings);
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const updateSettings = async (req: AuthRequest, res: Response) => {
  try {
    const updates: { key: string; value: string }[] = req.body.settings;
    if (!Array.isArray(updates))
      return res.status(400).json({ message: "settings must be an array" });

      const PRICE_KEY = /^(price_|ext_price_|fuel_)/; // all numeric, >= 0
    const bad = updates.filter(
      (u) => !u.key || isInterstateSettingKey(u.key) ||
        isServiceAreaSettingKey(u.key) || u.key.startsWith("fleet_") || (PRICE_KEY.test(u.key) && !(Number.isFinite(parseFloat(u.value)) && parseFloat(u.value) >= 0)) ||
        (isSwitchKey(u.key) && u.value !== "true" && u.value !== "false"),
    );
    if (bad.length)
      return res.status(400).json({ message: `Invalid value for: ${bad.map((b) => b.key).join(", ")}` });

    const results = await Promise.all(
      updates.map(({ key, value }) =>
        prisma.appSettings.upsert({
          where: { key },
          update: { value, updatedBy: req.user!.id },
          create: { key, value, updatedBy: req.user!.id },
        }),
      ),
    );

    await audit(req.user!.id, "UPDATE_SETTINGS", "SETTINGS", undefined, {
      keys: updates.map((u) => u.key),
    });
    await cacheDel("public:prices");
    await cacheDel("admin:settings")
    if (updates.some((u) => isSwitchKey(u.key))) await forgetSwitches();
    getIO().emit("prices:updated");
    res.json({ message: "Settings updated", settings: results });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

// Public endpoint - frontend fetches prices without auth
export const getPublicPrices = async (req: Request, res: Response) => {
  try {
    const cached = await cacheGet<Record<string, number>>("public:prices");
    if (cached) return res.json(cached);

    const settings = await prisma.appSettings.findMany({
      where: NOT_REMINDER_MARKERS,
      select: { key: true, value: true },
    });
    const prices: Record<string, number> = {};
    for (const s of settings)
      if (!isInterstateSettingKey(s.key) && !isServiceAreaSettingKey(s.key) && !isSwitchKey(s.key) && !s.key.startsWith("fleet_")) prices[s.key] = parseFloat(s.value);

    await cacheSet("public:prices", prices, 300);
  res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300');
    res.json(prices);
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

// ── INTERSTATE RATES (per day) ─────────────────────────────────
export const getPublicInterstateRates = async (_req: Request, res: Response) => {
  try {
    // Revalidate every time: admin edits must show at once (dashboard and app).
    res.set("Cache-Control", "no-cache");
    res.json(await getInterstateRates());
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

// ── SERVICE AREAS (blocked states / LGAs) ──────────────────────
export const getPublicServiceAreas = async (req: Request, res: Response) => {
  try {
    const states = (await getInterstateRates()).map((r) => r.state);
    // Revalidate every time: admin edits must show at once (dashboard and app).
    res.set("Cache-Control", "no-cache");
    // ?t=… (admin dashboard) reads straight from the database, never a cached copy.
    res.json(await getServiceAreas(states, { fresh: typeof req.query.t === "string" }));
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const setServiceAreaHandler = async (req: AuthRequest, res: Response) => {
  try {
    const states = (await getInterstateRates()).map((r) => r.state);
    const result = await setAreaBlocked(req.body ?? {}, states, req.user!.id);
    await audit(req.user!.id, result.blocked ? "BLOCK_SERVICE_AREA" : "UNBLOCK_SERVICE_AREA", "SETTINGS", undefined, result);
    getIO().emit("prices:updated");
    res.json({ message: result.blocked ? "Area blocked" : "Area re-opened", area: result });
  } catch (error) {
    if (error instanceof ServiceAreaError) return res.status(400).json({ message: error.message });
    res.status(500).json({ message: "Server error", error });
  }
};

const ratesChanged = async () => {
  await cacheDel("public:prices");
  await clearServiceAreaCache(); // the destination list follows the rate table
  getIO().emit("prices:updated");
};

export const upsertInterstateRateHandler = async (req: AuthRequest, res: Response) => {
  try {
    const rate = await upsertInterstateRate(req.body?.state, req.body?.pricePerDay, req.user!.id);
    await audit(req.user!.id, "UPSERT_INTERSTATE_RATE", "SETTINGS", undefined, rate);
    await ratesChanged();
    res.json({ message: "Interstate rate saved", rate });
  } catch (error) {
    if (error instanceof InterstateRateError) return res.status(400).json({ message: error.message });
    res.status(500).json({ message: "Server error", error });
  }
};

export const deleteInterstateRateHandler = async (req: AuthRequest, res: Response) => {
  try {
    const state = String(req.params.state ?? "");
    if (!(await deleteInterstateRate(state))) return res.status(404).json({ message: "State not found" });
    await audit(req.user!.id, "DELETE_INTERSTATE_RATE", "SETTINGS", undefined, { state });
    await ratesChanged();
    res.json({ message: "State removed" });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

// ── PROMO CODES ────────────────────────────────────────────────
export const createPromo = async (req: AuthRequest, res: Response) => {
  try {
    const code = String(req.body.code ?? "").trim().toUpperCase();
    if (!code) return res.status(400).json({ message: "Promo code is required" });
    const data = parsePromoInput(req.body);

    const existing = await prisma.promoCode.findUnique({ where: { code } });
    if (existing)
      return res.status(400).json({ message: "Promo code already exists" });

    const promo = await prisma.promoCode.create({
      data: {
        ...data,
        code,
        targetRole: req.body.targetRole ?? null,
        createdBy: req.user!.id,
      },
    });

    await audit(req.user!.id, "CREATE_PROMO", "SETTINGS", promo.id, {
      code: promo.code,
    });
    res.status(201).json({ message: "Promo created", promo });
  } catch (error) {
    if (error instanceof PromoError) return res.status(error.status).json({ message: error.message });
    res.status(500).json({ message: "Server error", error });
  }
};

// Everything except the code itself, which bookings refer to by name.
export const updatePromo = async (req: AuthRequest, res: Response) => {
  try {
    const current = await prisma.promoCode.findUnique({ where: { id: req.params.id } });
    if (!current) return res.status(404).json({ message: "Promo not found" });

    const data = parsePromoInput(req.body, current);
    const promo = await prisma.promoCode.update({ where: { id: current.id }, data });
    await audit(req.user!.id, "UPDATE_PROMO", "SETTINGS", promo.id, {
      code: promo.code,
      fields: Object.keys(req.body ?? {}),
    });
    res.json({ message: "Promo updated", promo });
  } catch (error) {
    if (error instanceof PromoError) return res.status(error.status).json({ message: error.message });
    res.status(500).json({ message: "Server error", error });
  }
};

export const getAllPromos = async (req: AuthRequest, res: Response) => {
  try {
    const promos = await prisma.promoCode.findMany({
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
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const togglePromo = async (req: AuthRequest, res: Response) => {
  try {
    const promo = await prisma.promoCode.findUnique({
      where: { id: req.params.id },
    });
    if (!promo) return res.status(404).json({ message: "Promo not found" });

    const updated = await prisma.promoCode.update({
      where: { id: req.params.id },
      data: { isActive: !promo.isActive },
    });
    await audit(
      req.user!.id,
      updated.isActive ? "ENABLE_PROMO" : "DISABLE_PROMO",
      "SETTINGS",
      promo.id,
    );
    res.json({
      message: `Promo ${updated.isActive ? "enabled" : "disabled"}`,
      promo: updated,
    });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const deletePromo = async (req: AuthRequest, res: Response) => {
  try {
    await prisma.promoUsage.deleteMany({ where: { promoId: req.params.id } });
    await prisma.promoCode.delete({ where: { id: req.params.id } });
    await audit(req.user!.id, "DELETE_PROMO", "SETTINGS", req.params.id);
    res.json({ message: "Promo deleted" });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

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

export const validatePromoCode = async (req: AuthRequest, res: Response) => {
  try {
    const { code, bookingAmount } = req.body;
    const r = await calculatePromoDiscount(code, req.user!.id, bookingAmount);
    res.json({
      valid: true,
      discountAmount: r.discountAmount,
      finalAmount: r.finalAmount,
      description: r.promo.description ?? "Promo applied", // ← what the app reads
      promo: { code: r.code, description: r.promo.description },
    });
  } catch (error) {
    if (error instanceof PromoError) return res.status(error.status).json({ message: error.message });
    res.status(500).json({ message: "Server error", error });
  }
};

// Call this after successful payment to log promo usage
export const recordPromoUsage = async (
  promoCode: string,
  userId: string,
  bookingId: string,
  discountAmount: number,
) => {
  const promo = await prisma.promoCode.findUnique({
    where: { code: promoCode.toUpperCase() },
  });
  if (!promo) return;
  await prisma.promoUsage.create({
    data: { promoId: promo.id, userId, bookingId, discountAmount },
  });
  await prisma.promoCode.update({
    where: { id: promo.id },
    data: { usedCount: { increment: 1 } },
  });
};

// ── AUDIT LOG ──────────────────────────────────────────────────
export const getAuditLog = async (req: AuthRequest, res: Response) => {
  try {
    const { page = "1", limit = "50" } = req.query as Record<string, string>;
    const skip = (parseInt(page) - 1) * parseInt(limit);

    const [logs, total] = await Promise.all([
      prisma.adminAuditLog.findMany({
        where: { action: { not: "VIEW_TOUR" } }, // only remembers that the tour was shown
        skip,
        take: parseInt(limit),
        orderBy: { createdAt: "desc" },
        include: { admin: { select: { name: true, email: true } } },
      }),
      prisma.adminAuditLog.count({ where: { action: { not: "VIEW_TOUR" } } }),
    ]);
    res.json({ logs, total });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};


export const assignPromoToUsers = async (req: AuthRequest, res: Response) => {
  try {
    const {
      userIds,
      // Existing promo path
      promoId,
      // New promo path
      code,
      description,
      discountValue,
      discountType,
      expiresInDays = 30,
      // Notification flags
      sendPush = true,
      sendEmail: doEmail = true,
    } = req.body;

    if (!userIds?.length) {
      return res.status(400).json({ message: "No users specified" });
    }

    let promo: PromoCode | null;

    if (promoId) {
      // ── Use existing promo ──
      promo = await prisma.promoCode.findUnique({ where: { id: promoId } });
      if (!promo) return res.status(404).json({ message: "Promo not found" });
      if (!promo.isActive)
        return res.status(400).json({ message: "Promo is not active" });
      if (promo.targetType === 'USER_SPECIFIC') {
    const merged = Array.from(new Set([...promo.targetUserIds, ...userIds]));
    promo = await prisma.promoCode.update({
      where: { id: promoId },
      data: { targetUserIds: merged },
    });
  }
    } else {
      // ── Create new promo on the fly ──
      if (!code || discountValue === undefined) {
        return res
          .status(400)
          .json({ message: "code and discountValue are required" });
      }
      const upperCode = code.toUpperCase();
      const existing = await prisma.promoCode.findUnique({
        where: { code: upperCode },
      });
      if (existing)
        return res.status(400).json({ message: "Promo code already exists" });

      const expiresAt = new Date(
        Date.now() + expiresInDays * 24 * 60 * 60 * 1000,
      );

      promo = await prisma.promoCode.create({
        data: {
          code: upperCode,
          description: description ?? null,
          discountType: discountType ?? "PERCENTAGE",
          discountValue,
          usageLimit: userIds.length, // one use per targeted user
          expiresAt,
          targetType: "USER_SPECIFIC",
          targetUserIds: userIds,
          isActive: true,
          createdBy: req.user!.id,
        },
      });
    }

    // ── Fetch targeted users ──
    const users = await prisma.user.findMany({
      where: { id: { in: userIds }, isDeleted: false, isActive: true },
      select: { id: true, email: true, name: true },
    });

    if (!users.length) {
      return res.status(404).json({ message: "No valid users found" });
    }

    // ── Notify each user ──
    await Promise.allSettled(
      users.map(async (u) => {
        if (sendPush) {
          await createNotification(
            u.id,
            "New Promo Code Available",
            `${promo.description ?? "Special offer"} (code: ${promo.code})`,
            "PROMO_GRANTED",
            undefined,
          );
        }

        if (doEmail) {
          await sendPromoEmail(
            u.email,
            u.name,
            promo.code,
            promo.description ?? "Special offer just for you",
            promo.discountValue,
            promo.discountType,
            promo.expiresAt ?? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
          );
        }
      }),
    );

    await audit(req.user!.id, "ASSIGN_PROMO", "SETTINGS", promo.id, {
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
  } catch (error) {
    console.error("assignPromoToUsers error:", error);
    res.status(500).json({ message: "Server error", error });
  }
};


const slugify = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
const bustAddOns = async () => { await cacheDel("public:addons"); getIO().emit("addons:updated"); };

export const getAdminAddOns = async (_req: AuthRequest, res: Response) => {
  try {
    res.json(await prisma.addOn.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }));
  } catch (error) { res.status(500).json({ message: "Server error", error }); }
};

export const createAddOn = async (req: AuthRequest, res: Response) => {
  try {
    const { label, price, sortOrder = 0 } = req.body;
    const p = Number(price);
    const key = slugify(label ?? "");
    if (!key || !Number.isFinite(p) || p < 0)
      return res.status(400).json({ message: "A label and a non-negative price are required" });
    if (await prisma.addOn.findUnique({ where: { key } }))
      return res.status(400).json({ message: "An add-on with this name already exists" });

    const addOn = await prisma.addOn.create({ data: { key, label: label.trim(), price: p, sortOrder } });
    await bustAddOns();
    await audit(req.user!.id, "CREATE_ADDON", "SETTINGS", addOn.id, { key, price: p });
    res.status(201).json(addOn);
  } catch (error) { res.status(500).json({ message: "Server error", error }); }
};

export const updateAddOn = async (req: AuthRequest, res: Response) => {
  try {
    const { label, price, isActive, sortOrder } = req.body;
    const data: Prisma.AddOnUpdateInput = {};
    if (label !== undefined) data.label = String(label).trim();
    if (price !== undefined) {
      const p = Number(price);
      if (!Number.isFinite(p) || p < 0) return res.status(400).json({ message: "Invalid price" });
      data.price = p;
    }
    if (isActive !== undefined) data.isActive = !!isActive;
    if (sortOrder !== undefined) data.sortOrder = Number(sortOrder);

    const addOn = await prisma.addOn.update({ where: { id: req.params.id }, data });
    await bustAddOns();
    await audit(req.user!.id, "UPDATE_ADDON", "SETTINGS", addOn.id, data);
    res.json(addOn);
  } catch (error) { res.status(500).json({ message: "Server error", error }); }
};

export const deleteAddOn = async (req: AuthRequest, res: Response) => {
  try {
    // Safe to hard-delete: bookings store add-on labels as strings, not FK references.
    await prisma.addOn.delete({ where: { id: req.params.id } });
    await bustAddOns();
    await audit(req.user!.id, "DELETE_ADDON", "SETTINGS", req.params.id);
    res.json({ message: "Add-on deleted" });
  } catch (error) { res.status(500).json({ message: "Server error", error }); }
};

// Public: mobile apps
export const getPublicAddOns = async (_req: Request, res: Response) => {
  try {
    const cached = await cacheGet<AddOn[]>("public:addons");
    if (cached) return res.json(cached);
    const addOns = await prisma.addOn.findMany({
      where: { isActive: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      select: { key: true, label: true, price: true },
    });
    await cacheSet("public:addons", addOns, 300);
    res.json(addOns);
  } catch (error) { res.status(500).json({ message: "Server error", error }); }
};
