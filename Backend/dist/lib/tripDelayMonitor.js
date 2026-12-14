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
exports.checkTripDelays = checkTripDelays;
// backend/src/lib/tripDelayMonitor.ts
const prisma_1 = __importDefault(require("./prisma"));
const notifications_1 = require("./notifications");
const socket_1 = require("./socket");
const email_service_1 = require("./email.service"); // add this template
const DELAY_THRESHOLD_MINUTES = 15;
const checkedBookings = new Set(); // in-memory dedup per server restart
function checkTripDelays() {
    return __awaiter(this, void 0, void 0, function* () {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q;
        const now = new Date();
        const thresholdAgo = new Date(now.getTime() - DELAY_THRESHOLD_MINUTES * 60000);
        // Find ACCEPTED bookings where scheduledAt was 15+ min ago but trip hasn't started
        const delayedBookings = yield prisma_1.default.booking.findMany({
            where: {
                status: "ACCEPTED", // driver assigned but not started
                scheduledAt: { lte: thresholdAgo },
                // acceptedByDriverAt exists means driver is assigned
                acceptedByDriverAt: { not: null },
            },
            include: {
                driver: { select: { name: true, phone: true } },
                customer: { select: { name: true } },
            },
        });
        for (const booking of delayedBookings) {
            if (checkedBookings.has(booking.id))
                continue; // already notified
            checkedBookings.add(booking.id);
            const delayMinutes = Math.floor((now.getTime() - new Date(booking.scheduledAt).getTime()) / 60000);
            try {
                yield (0, notifications_1.notifyAdmins)("⚠️ Trip Delay Alert", `Driver ${(_b = (_a = booking.driver) === null || _a === void 0 ? void 0 : _a.name) !== null && _b !== void 0 ? _b : "Unknown"} has not started booking ${booking.trackingId} - ${delayMinutes} min late. Customer: ${(_c = booking.customer) === null || _c === void 0 ? void 0 : _c.name}. Driver phone: ${(_e = (_d = booking.driver) === null || _d === void 0 ? void 0 : _d.phone) !== null && _e !== void 0 ? _e : "N/A"}`, "TRIP_DELAY", booking.id);
                (0, socket_1.emitToAdmin)("admin:trip_delay", {
                    bookingId: booking.id,
                    trackingId: booking.trackingId,
                    driverName: (_f = booking.driver) === null || _f === void 0 ? void 0 : _f.name,
                    driverPhone: (_g = booking.driver) === null || _g === void 0 ? void 0 : _g.phone,
                    customerName: (_h = booking.customer) === null || _h === void 0 ? void 0 : _h.name,
                    delayMinutes,
                    scheduledAt: booking.scheduledAt,
                });
            }
            catch (e) {
                console.error("Trip delay notification failed:", e);
            }
            const adminUsers = yield prisma_1.default.user.findMany({
                where: { role: "ADMIN", isActive: true },
                select: { email: true },
            });
            for (const admin of adminUsers) {
                (0, email_service_1.sendTripDelayEmail)(admin.email, (_k = (_j = booking.driver) === null || _j === void 0 ? void 0 : _j.name) !== null && _k !== void 0 ? _k : "Unknown", (_l = booking.trackingId) !== null && _l !== void 0 ? _l : booking.id, delayMinutes, (_o = (_m = booking.driver) === null || _m === void 0 ? void 0 : _m.phone) !== null && _o !== void 0 ? _o : "N/A", (_q = (_p = booking.customer) === null || _p === void 0 ? void 0 : _p.name) !== null && _q !== void 0 ? _q : "Unknown");
            }
        }
    });
}
