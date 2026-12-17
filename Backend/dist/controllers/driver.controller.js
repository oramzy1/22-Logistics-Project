"use strict";
// backend/src/controllers/driver.controller.ts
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
exports.endTrip = exports.getAvailableDrivers = exports.assignDriverToBooking = exports.verifyDriverLicense = exports.startTrip = exports.arriveAtPickup = exports.getActiveTrip = exports.getDriverTripHistory = exports.respondToRideRequest = exports.getMyRideRequests = exports.setAvailability = exports.setOnlineStatus = exports.updateDriverProfile = exports.getDriverProfile = exports.uploadLicense = exports.registerDriver = void 0;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const ids_1 = require("../lib/ids");
const email_service_1 = require("../lib/email.service");
const socket_1 = require("../lib/socket");
const prisma_1 = __importDefault(require("../lib/prisma"));
const notifications_1 = require("../lib/notifications");
const promoMilestones_1 = require("../lib/promoMilestones");
const tripLabels_1 = require("../lib/tripLabels");
const email_service_2 = require("../lib/email.service");
// ── REGISTRATION ──────────────────────────────────────────────
const registerDriver = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { name, email, phone, password, licenseNumber } = req.body;
        const existing = yield prisma_1.default.user.findUnique({ where: { email } });
        if (existing)
            return res.status(400).json({ message: "Email already registered" });
        const hashedPassword = yield bcryptjs_1.default.hash(password, 10);
        const { code, hashed, expiry } = (0, ids_1.generateCode)();
        const licenseImageUrl = req.file ? req.file.path : null;
        const user = yield prisma_1.default.user.create({
            data: {
                email,
                password: hashedPassword,
                name,
                role: "DRIVER",
                phone,
                verificationToken: hashed,
                verificationExpiry: expiry,
                driverProfile: {
                    create: {
                        licenseNumber: licenseNumber !== null && licenseNumber !== void 0 ? licenseNumber : null,
                        licenseImageUrl: licenseImageUrl, // 3. Store the image instantly!
                        licenseStatus: licenseImageUrl ? "PENDING" : "REJECTED",
                    },
                },
            },
        });
        try {
            yield (0, email_service_1.sendVerificationEmail)(email, code);
        }
        catch (e) {
            console.error("Email send failed:", e);
        }
        try {
            yield (0, email_service_1.sendWelcomeEmail)(email, name, "DRIVER"); // or 'BUSINESS' / 'DRIVER'
        }
        catch (e) {
            console.error("Welcome email failed:", e);
        }
        res.status(201).json({
            message: "Driver registered. Check your email for the verification code.",
            email,
        });
    }
    catch (error) {
        console.error("Driver register error:", error);
        res.status(500).json({ message: "Server error", error });
    }
});
exports.registerDriver = registerDriver;
// ── LICENSE UPLOAD ─────────────────────────────────────────────
const uploadLicense = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        if (!req.file)
            return res.status(400).json({ message: "No file uploaded" });
        const licenseImageUrl = req.file.path;
        yield prisma_1.default.driverProfile.update({
            where: { userId: req.user.id },
            data: { licenseImageUrl, licenseStatus: "PENDING" },
        });
        res.json({
            message: "License uploaded. Pending admin verification.",
            licenseImageUrl,
        });
        (0, socket_1.emitToAdmin)("admin:license_submitted", {
            driverId: req.user.id,
            licenseImageUrl,
        });
        yield (0, notifications_1.notifyAdmins)("License Review Needed", "A driver submitted a license for verification", "LICENSE_SUBMITTED", req.user.id);
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.uploadLicense = uploadLicense;
// ── GET DRIVER PROFILE ─────────────────────────────────────────
const getDriverProfile = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const profile = yield prisma_1.default.driverProfile.findUnique({
            where: { userId: req.user.id },
            include: {
                user: {
                    select: { name: true, email: true, phone: true, avatarUrl: true },
                },
            },
        });
        if (!profile)
            return res.status(404).json({ message: "Driver profile not found" });
        res.json(profile);
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getDriverProfile = getDriverProfile;
const updateDriverProfile = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { vehicleType, brandModel, plateNumber, vehicleColor, workingHours } = req.body;
        const profile = yield prisma_1.default.driverProfile.update({
            where: { userId: req.user.id },
            data: {
                vehicleType,
                brandModel,
                plateNumber,
                vehicleColor,
                workingHours,
            },
        });
        res.json({ message: "Profile updated", profile });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.updateDriverProfile = updateDriverProfile;
// ── TOGGLE ONLINE STATUS ────────────────────────────────────────
const setOnlineStatus = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { status } = req.body;
        const profile = yield prisma_1.default.driverProfile.update({
            where: { userId: req.user.id },
            data: {
                onlineStatus: status,
                isOnline: status !== "OFFLINE",
                isAvailable: status === "ONLINE",
            },
        });
        // Broadcast status change so admin dashboard updates in real-time
        (0, socket_1.getIO)().emit("driver:status_changed", {
            driverProfileId: profile.id,
            isOnline: profile.isOnline,
            isAvailable: profile.isAvailable,
        });
        (0, socket_1.emitToAdmin)(profile.isOnline ? "admin:driver_online" : "admin:driver_offline", { driverProfileId: profile.id, isAvailable: profile.isAvailable });
        if (profile.isOnline) {
            yield (0, notifications_1.notifyAdmins)("Driver Online", "A driver is now available for assignments", "DRIVER_ONLINE", undefined);
        }
        res.json({ message: `Status updated to ${status}`, profile });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.setOnlineStatus = setOnlineStatus;
// ── TOGGLE AVAILABILITY ─────────────────────────────────────────
const setAvailability = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { isAvailable } = req.body;
        const profile = yield prisma_1.default.driverProfile.findUnique({
            where: { userId: req.user.id },
        });
        if (!profile)
            return res.status(404).json({ message: "Profile not found" });
        if (!profile.isOnline && isAvailable) {
            return res
                .status(400)
                .json({ message: "You must be online to set availability" });
        }
        const updated = yield prisma_1.default.driverProfile.update({
            where: { userId: req.user.id },
            data: { isAvailable },
        });
        (0, socket_1.getIO)().emit("driver:availability_changed", {
            driverProfileId: updated.id,
            isAvailable: updated.isAvailable,
        });
        res.json({ message: `Availability updated`, profile: updated });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.setAvailability = setAvailability;
// ── GET AVAILABLE RIDE REQUESTS ─────────────────────────────────
// export const getMyRideRequests = async (req: AuthRequest, res: Response) => {
//   try {
//     const profile = await prisma.driverProfile.findUnique({
//       where: { userId: req.user!.id },
//     });
//     if (!profile) return res.status(404).json({ message: 'Profile not found' });
//     const requests = await prisma.rideRequest.findMany({
//       where: {
//         driverProfileId: profile.id,
//         status: 'PENDING',
//         expiresAt: { gt: new Date() }, // not expired
//       },
//       include: {
//         booking: {
//           include: {
//             customer: { select: { name: true, phone: true } },
//           },
//         },
//       },
//       orderBy: { createdAt: 'desc' },
//     });
//     res.json(requests);
//   } catch (error) {
//     res.status(500).json({ message: 'Server error', error });
//   }
// };
const getMyRideRequests = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        // 1. Fetch ALL bookings that are paid but have no driver assigned yet
        const pool = yield prisma_1.default.booking.findMany({
            where: {
                status: "AWAITING_DRIVER",
            },
            include: {
                customer: { select: { name: true, phone: true } },
            },
            orderBy: { createdAt: "desc" },
        });
        res.json(pool); // Send the raw bookings directly
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getMyRideRequests = getMyRideRequests;
const respondToRideRequest = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { requestId } = req.params; // In this case, requestId is actually the Booking ID
        const { action } = req.body;
        const profile = yield prisma_1.default.driverProfile.findUnique({
            where: { userId: req.user.id },
            include: { user: { select: { name: true } } },
        });
        if (!profile)
            return res.status(404).json({ message: "Profile not found" });
        // If they decline, we don't modify the database. We just let them ignore it on the frontend so other drivers can still see it.
        if (action === "DECLINED") {
            return res.json({ message: "Ride ignored locally" });
        }
        if (action === "ACCEPTED") {
            const existingActiveTrip = yield prisma_1.default.booking.findFirst({
                where: {
                    driverId: profile.userId,
                    status: { in: ["ACCEPTED", "IN_PROGRESS", "ARRIVED"] },
                },
            });
            if (existingActiveTrip) {
                return res.status(409).json({
                    message: "You already have an active trip. Please complete it before accepting a new one.",
                });
            }
            const result = yield prisma_1.default.booking.updateMany({
                where: {
                    id: requestId,
                    status: "AWAITING_DRIVER", // guard - atomic check+update in one query
                    driverId: null, // double guard - not yet assigned
                },
                data: {
                    driverId: profile.userId,
                    status: "ACCEPTED",
                    acceptedByDriverAt: new Date(),
                },
            });
            // If count is 0, another driver beat this one to it
            if (result.count === 0) {
                return res.status(409).json({
                    message: "Sorry! Another driver just accepted this ride.",
                });
            }
            // Fetch updated booking for socket emit
            const updated = yield prisma_1.default.booking.findUnique({
                where: { id: requestId },
                include: {
                    driver: {
                        select: {
                            name: true,
                            phone: true,
                            avatarUrl: true,
                            driverProfile: {
                                select: {
                                    brandModel: true,
                                    vehicleColor: true,
                                    plateNumber: true,
                                },
                            },
                        },
                    },
                },
            });
            try {
                (0, socket_1.getIO)()
                    .to(`user:${updated.customerId}`)
                    .emit("booking:updated", updated);
                (0, socket_1.getIO)().emit("ride:removed", updated.id);
            }
            catch (err) {
                console.log("Socket emit failed", err);
            }
            const admins = yield prisma_1.default.user.findMany({
                where: { role: "ADMIN", isActive: true },
                select: { email: true },
            });
            admins.forEach((a) => {
                var _a, _b;
                return (0, email_service_2.sendAdminBookingStatusEmail)(a.email, (_a = updated.trackingId) !== null && _a !== void 0 ? _a : requestId, "", "ACCEPTED", (_b = profile.user) === null || _b === void 0 ? void 0 : _b.name);
            });
            yield prisma_1.default.driverProfile.update({
                where: { id: profile.id },
                data: {
                    isAvailable: false,
                    totalTrips: { increment: 1 },
                    onlineStatus: "AWAY",
                },
            });
            yield (0, notifications_1.createNotification)(updated.customerId, "Driver Assigned!", "A driver has accepted your booking and is on the way.", "DRIVER_ASSIGNED", requestId);
            return res.json({
                message: "Ride accepted successfully",
                booking: updated,
            });
        }
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.respondToRideRequest = respondToRideRequest;
// ── GET DRIVER TRIP HISTORY ─────────────────────────────────────
const getDriverTripHistory = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const trips = yield prisma_1.default.booking.findMany({
            where: {
                driverId: req.user.id,
                status: { in: ["COMPLETED", "CANCELLED"] },
            },
            orderBy: { createdAt: "desc" },
            include: {
                customer: { select: { name: true, phone: true, avatarUrl: true } },
                review: { select: { rating: true, comment: true } },
            },
        });
        res.json(trips);
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getDriverTripHistory = getDriverTripHistory;
// ── GET ACTIVE TRIP ─────────────────────────────────────────────
const getActiveTrip = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const trip = yield prisma_1.default.booking.findFirst({
            where: {
                driverId: req.user.id,
                status: { in: ["ACCEPTED", "IN_PROGRESS", "ARRIVED"] },
            },
            include: {
                customer: { select: { name: true, phone: true, avatarUrl: true } },
                extensions: { where: { paymentStatus: "PAID" } },
                upgrade: true,
                stops: { orderBy: { createdAt: "asc" } },
            },
        });
        res.json(trip !== null && trip !== void 0 ? trip : null);
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getActiveTrip = getActiveTrip;
// ── START TRIP ──────────────────────────────────────────────────
const arriveAtPickup = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d;
    try {
        const { bookingId } = req.params;
        const booking = yield prisma_1.default.booking.findFirst({
            where: { id: bookingId, driverId: req.user.id, status: "ACCEPTED" },
        });
        if (!booking)
            return res
                .status(404)
                .json({ message: "Booking not found or not in accepted state" });
        const updated = yield prisma_1.default.booking.update({
            where: { id: bookingId },
            data: { status: "ARRIVED", arrivedAt: new Date() },
            include: {
                driver: {
                    select: {
                        name: true,
                        phone: true,
                        avatarUrl: true,
                        driverProfile: {
                            select: {
                                brandModel: true,
                                vehicleColor: true,
                                plateNumber: true,
                            },
                        },
                    },
                },
                customer: { select: { email: true, name: true } },
            },
        });
        // Notify customer in-app
        (0, socket_1.getIO)().to(`user:${booking.customerId}`).emit("booking:updated", updated);
        yield (0, notifications_1.createNotification)(booking.customerId, "Driver Arrived!", "Your driver has arrived at the pickup location. Please come out.", "DRIVER_ARRIVED", bookingId);
        // Email customer
        if (updated.customer) {
            (0, email_service_2.sendDriverStatusEmail)(updated.customer.email, updated.customer.name, "ARRIVED", (_b = (_a = updated.driver) === null || _a === void 0 ? void 0 : _a.name) !== null && _b !== void 0 ? _b : "Your driver", (_c = updated.trackingId) !== null && _c !== void 0 ? _c : bookingId);
        }
        // Notify admins
        yield (0, notifications_1.notifyAdmins)("Driver Arrived at Pickup", `Driver arrived for booking ${(_d = updated.trackingId) !== null && _d !== void 0 ? _d : bookingId}`, "BOOKING_UPDATED", bookingId);
        res.json({ message: "Marked as arrived", booking: updated });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.arriveAtPickup = arriveAtPickup;
// ── START TRIP ──────────────────────────────────────────────────
const startTrip = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c;
    try {
        const { bookingId } = req.params;
        const booking = yield prisma_1.default.booking.findFirst({
            where: {
                id: bookingId,
                driverId: req.user.id,
                status: { in: ["ACCEPTED", "ARRIVED"] },
            },
        });
        if (!booking)
            return res
                .status(404)
                .json({ message: "Booking not found or not accepted" });
        const updated = yield prisma_1.default.booking.update({
            where: { id: bookingId },
            data: { status: "IN_PROGRESS", startedAt: new Date() },
            include: {
                driver: {
                    select: {
                        name: true,
                        phone: true,
                        avatarUrl: true,
                        driverProfile: {
                            select: {
                                brandModel: true,
                                vehicleColor: true,
                                plateNumber: true,
                            },
                        },
                    },
                },
            },
        });
        const admins = yield prisma_1.default.user.findMany({
            where: { role: "ADMIN", isActive: true },
            select: { email: true },
        });
        admins.forEach((a) => {
            var _a;
            return (0, email_service_2.sendAdminBookingStatusEmail)(a.email, (_a = updated.trackingId) !== null && _a !== void 0 ? _a : bookingId, "", "IN_PROGRESS");
        });
        // Notify customer
        (0, socket_1.getIO)().to(`user:${booking.customerId}`).emit("booking:updated", updated);
        // Also log for debugging
        console.log(`🚗 startTrip emitted booking:updated to user:${booking.customerId}`, {
            bookingId,
            status: updated.status,
        });
        const customer = yield prisma_1.default.user.findUnique({
            where: { id: booking.customerId },
            select: { email: true, name: true },
        });
        if (customer) {
            (0, email_service_2.sendDriverStatusEmail)(customer.email, customer.name, "IN_PROGRESS", (_b = (_a = updated.driver) === null || _a === void 0 ? void 0 : _a.name) !== null && _b !== void 0 ? _b : "Your driver", (_c = updated.trackingId) !== null && _c !== void 0 ? _c : bookingId);
        }
        yield (0, notifications_1.createNotification)(booking.customerId, "Trip Started", "Your driver has started the trip. Have a safe journey!", "TRIP_STARTED", bookingId);
        res.json({ message: "Trip started", booking: updated });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.startTrip = startTrip;
// ── ADMIN: VERIFY LICENSE ───────────────────────────────────────
const verifyDriverLicense = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { driverProfileId, status, rejectionReason } = req.body;
        // status: 'APPROVED' | 'REJECTED'
        if (!["APPROVED", "REJECTED"].includes(status)) {
            return res.status(400).json({ message: "Invalid status" });
        }
        const profile = yield prisma_1.default.driverProfile.update({
            where: { id: driverProfileId },
            data: { licenseStatus: status },
            include: { user: { select: { id: true, name: true } } },
        });
        // Notify driver in real-time
        (0, socket_1.getIO)()
            .to(`user:${profile.user.id}`)
            .emit("license:verified", { status, rejectionReason });
        yield (0, notifications_1.createNotification)(profile.user.id, status === "APPROVED" ? "License Approved!" : "License Rejected", status === "APPROVED"
            ? "Your driver's license has been verified. You can now receive ride requests."
            : `Your license was rejected. ${rejectionReason !== null && rejectionReason !== void 0 ? rejectionReason : "Please re-upload a valid license."}`, "LICENSE_STATUS", undefined);
        res.json({ message: `License ${status.toLowerCase()}`, profile });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.verifyDriverLicense = verifyDriverLicense;
// ── ADMIN: ASSIGN DRIVER TO BOOKING ────────────────────────────
const assignDriverToBooking = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { bookingId, driverProfileId } = req.body;
        const driverProfile = yield prisma_1.default.driverProfile.findUnique({
            where: { id: driverProfileId },
            include: {
                user: {
                    select: { id: true, name: true, phone: true, avatarUrl: true },
                },
            },
        });
        if (!driverProfile)
            return res.status(404).json({ message: "Driver not found" });
        if (!driverProfile.isOnline)
            return res.status(400).json({ message: "Driver is offline" });
        if (driverProfile.licenseStatus !== "APPROVED")
            return res.status(400).json({ message: "Driver license not verified" });
        const booking = yield prisma_1.default.booking.findUnique({
            where: { id: bookingId },
        });
        if (!booking)
            return res.status(404).json({ message: "Booking not found" });
        if (booking.status !== "AWAITING_DRIVER")
            return res
                .status(400)
                .json({ message: "Booking is not awaiting a driver" });
        const driverBusy = yield prisma_1.default.booking.findFirst({
            where: {
                driverId: driverProfile.userId,
                status: { in: ["ACCEPTED", "ARRIVED", "IN_PROGRESS"] },
            },
            select: { id: true },
        });
        if (driverBusy)
            return res
                .status(409)
                .json({ message: "This driver already has an active trip." });
        // Atomic claim: only succeeds if nobody (another admin or a driver accepting
        // from the pool) assigned the booking between the checks above and now.
        const claimed = yield prisma_1.default.booking.updateMany({
            where: { id: bookingId, status: "AWAITING_DRIVER", driverId: null },
            data: {
                driverId: driverProfile.userId,
                status: "ACCEPTED",
                acceptedByDriverAt: new Date(),
            },
        });
        if (claimed.count === 0)
            return res
                .status(409)
                .json({ message: "This booking was just assigned to another driver." });
        const updated = yield prisma_1.default.booking.findUniqueOrThrow({
            where: { id: bookingId },
            include: {
                customer: { select: { name: true, phone: true } },
                driver: {
                    select: {
                        name: true,
                        phone: true,
                        avatarUrl: true,
                        driverProfile: {
                            select: {
                                brandModel: true,
                                vehicleColor: true,
                                plateNumber: true,
                            },
                        },
                    },
                },
            },
        });
        yield prisma_1.default.driverProfile.update({
            where: { id: driverProfileId },
            data: {
                isAvailable: false,
                onlineStatus: "AWAY",
                totalTrips: { increment: 1 },
            },
        });
        // Notify customer
        (0, socket_1.getIO)().to(`user:${booking.customerId}`).emit("booking:updated", updated);
        // Notify driver
        (0, socket_1.getIO)().to(`user:${driverProfile.userId}`).emit("booking:updated", updated);
        // Remove from pool for all drivers
        (0, socket_1.getIO)().emit("ride:removed", bookingId);
        yield (0, notifications_1.createNotification)(booking.customerId, "Driver Assigned!", `A driver has been assigned to your booking by the admin.`, "DRIVER_ASSIGNED", bookingId);
        // Tell the driver what they've been assigned, not just that something changed.
        yield (0, notifications_1.createNotification)(driverProfile.userId, "New Trip Assigned", `${(0, tripLabels_1.serviceSummary)(updated)} · ${new Date(updated.scheduledAt).toLocaleString("en-NG")} · Pickup: ${updated.pickupAddress}`, "DRIVER_ASSIGNED", bookingId);
        res.json({ message: "Driver assigned successfully", booking: updated });
    }
    catch (error) {
        console.error("Assign driver error:", error);
        res.status(500).json({ message: "Server error", error });
    }
});
exports.assignDriverToBooking = assignDriverToBooking;
// ── GET ALL AVAILABLE DRIVERS (Admin) ──────────────────────────
const getAvailableDrivers = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const drivers = yield prisma_1.default.driverProfile.findMany({
            where: {
                isOnline: true,
                isAvailable: true,
                licenseStatus: "APPROVED",
            },
            include: {
                user: { select: { name: true, phone: true, avatarUrl: true } },
            },
        });
        res.json(drivers);
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getAvailableDrivers = getAvailableDrivers;
const endTrip = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    try {
        const { bookingId } = req.params;
        const booking = yield prisma_1.default.booking.findFirst({
            where: { id: bookingId, driverId: req.user.id, status: "IN_PROGRESS" },
        });
        if (!booking)
            return res
                .status(404)
                .json({ message: "Trip not found or not running." });
        const updated = yield prisma_1.default.booking.update({
            where: { id: bookingId },
            data: { status: "COMPLETED", completedAt: new Date() },
            include: {
                driver: {
                    select: {
                        name: true,
                        phone: true,
                        avatarUrl: true,
                        driverProfile: {
                            select: {
                                brandModel: true,
                                vehicleColor: true,
                                plateNumber: true,
                            },
                        },
                    },
                },
            },
        });
        yield (0, promoMilestones_1.checkAndGrantMilestonePromo)(booking.customerId);
        const customer = yield prisma_1.default.user.findUnique({
            where: { id: booking.customerId },
            select: { email: true, name: true },
        });
        const admins = yield prisma_1.default.user.findMany({
            where: { role: "ADMIN", isActive: true },
            select: { email: true },
        });
        admins.forEach((a) => {
            var _a, _b, _c;
            return (0, email_service_2.sendAdminBookingStatusEmail)(a.email, (_a = updated.trackingId) !== null && _a !== void 0 ? _a : updated.id, (_b = customer === null || customer === void 0 ? void 0 : customer.name) !== null && _b !== void 0 ? _b : "Customer", "COMPLETED", (_c = updated.driver) === null || _c === void 0 ? void 0 : _c.name);
        });
        yield prisma_1.default.driverProfile.update({
            where: { userId: req.user.id },
            data: { isAvailable: true, onlineStatus: "ONLINE" },
        });
        console.log(`✅ endTrip: emitting booking:updated to user:${booking.customerId}`, {
            bookingId,
            status: updated.status,
        });
        (0, socket_1.getIO)().to(`user:${booking.customerId}`).emit("booking:updated", updated);
        yield (0, notifications_1.createNotification)(booking.customerId, "Trip completed", "Your driver has completed the trip. Thank you for riding with us!", "TRIP_COMPLETED", bookingId);
        if (customer && updated.driver) {
            try {
                (0, email_service_1.sendTripCompletionEmail)(customer.email, customer.name, (_a = updated.packageType) !== null && _a !== void 0 ? _a : "Trip", updated.driver.name, bookingId, updated.totalAmount);
            }
            catch (e) {
                console.error("Trip email failed:", e);
            }
        }
        res.json({ message: "Trip ended successfully", booking: updated });
    }
    catch (error) {
        console.error("End trip error:", error);
        res.status(500).json({ message: "Server error", error });
    }
});
exports.endTrip = endTrip;
