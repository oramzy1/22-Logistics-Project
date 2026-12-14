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
exports.verifyExtensionPayment = exports.createExtension = void 0;
const crypto_1 = __importDefault(require("crypto"));
const prisma_1 = __importDefault(require("../lib/prisma"));
const paystack_1 = require("../lib/paystack");
const paymentAmount_1 = require("../lib/paymentAmount");
const getPrices_1 = require("../lib/getPrices");
const email_service_1 = require("../lib/email.service");
const notifications_1 = require("../lib/notifications");
const socket_1 = require("../lib/socket");
// const EXTENSION_PRICES: Record<string, number> = {
//   '1-Hours': 10000,
//   '2-Hours': 15000,
//   '3-Hours': 24000,
// };
const createExtension = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    console.log("👤 User making extension request:", req.user);
    try {
        const { bookingId, hours } = req.body; // hours = '1-Hours' | '2-Hours' | '3-Hours'
        const booking = yield prisma_1.default.booking.findFirst({
            where: { id: bookingId, customerId: req.user.id },
            include: { customer: { select: { email: true } } },
        });
        if (!booking)
            return res.status(404).json({ message: "Booking not found" });
        if (!["IN_PROGRESS", "AWAITING_DRIVER"].includes(booking.status)) {
            return res
                .status(400)
                .json({ message: "Can only extend trips in progress" });
        }
        const requestedHours = parseInt(String(hours), 10);
        if (!requestedHours || requestedHours < 1) {
            return res.status(400).json({ message: "Invalid extension option" });
        }
        const baseMatch = (_a = booking.packageType) === null || _a === void 0 ? void 0 : _a.match(/^(\d+)/);
        const baseHours = baseMatch ? parseInt(baseMatch[1], 10) : 0;
        const paidExtensions = yield prisma_1.default.tripExtension.findMany({
            where: { bookingId, paymentStatus: "PAID" },
        });
        const paidExtensionHours = paidExtensions.reduce((sum, ext) => sum + ext.hours, 0);
        const projectedEnd = new Date(booking.scheduledAt.getTime() +
            (baseHours + paidExtensionHours + requestedHours) * 60 * 60 * 1000);
        const projectedMinutes = projectedEnd.getHours() * 60 + projectedEnd.getMinutes();
        if (projectedMinutes > 22 * 60) {
            return res.status(400).json({
                message: "This extension would take the ride beyond 10:00 PM.",
            });
        }
        const EXTENSION_PRICES = yield (0, getPrices_1.getExtensionPrices)();
        const amount = EXTENSION_PRICES[hours];
        if (!amount)
            return res.status(400).json({ message: "Invalid extension option" });
        const paymentRef = `22LOG-EXT-${Date.now()}-${crypto_1.default.randomBytes(4).toString("hex").toUpperCase()}`;
        const extension = yield prisma_1.default.tripExtension.create({
            data: { bookingId, hours: parseInt(hours), amount, paymentRef },
        });
        const paystackData = yield (0, paystack_1.initializeTransaction)(booking.customer.email, (0, paymentAmount_1.toKobo)(amount), { extensionId: extension.id, bookingId, type: "EXTENSION" }, paymentRef, ["card"]);
        yield prisma_1.default.tripExtension.update({
            where: { id: extension.id },
            data: { paystackAccessCode: paystackData.access_code },
        });
        res.status(201).json({
            extension,
            payment: {
                authorizationUrl: paystackData.authorization_url,
                accessCode: paystackData.access_code,
                reference: paymentRef,
            },
        });
    }
    catch (error) {
        console.error("Create extension error:", error);
        res.status(500).json({ message: "Server error", error });
    }
});
exports.createExtension = createExtension;
const verifyExtensionPayment = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    try {
        const { reference } = req.params;
        const extension = yield prisma_1.default.tripExtension.findFirst({
            where: { OR: [{ paymentRef: reference }, { id: reference }] },
        });
        if (!extension)
            return res.status(404).json({ message: "Extension not found" });
        if (extension.paymentStatus === "PAID")
            return res.json({ message: "Already paid", extension });
        if (!extension.paymentRef)
            return res.status(400).json({ message: "No payment reference" });
        let paystackData = null;
        for (let attempt = 1; attempt <= 5; attempt++) {
            paystackData = yield (0, paystack_1.verifyTransaction)(extension.paymentRef);
            if (paystackData.status === "success")
                break;
            if (attempt < 5)
                yield new Promise((r) => setTimeout(r, attempt * 1000));
        }
        if ((paystackData === null || paystackData === void 0 ? void 0 : paystackData.status) === "success" && !(0, paymentAmount_1.isPaidInFull)(paystackData, extension.amount)) {
            console.error(`Extension ${extension.id} amount mismatch: ${(0, paymentAmount_1.describeShortfall)(paystackData, extension.amount)}`);
            return res.status(400).json({ message: "Payment amount does not match the extension price." });
        }
        if ((paystackData === null || paystackData === void 0 ? void 0 : paystackData.status) === "success") {
            const updated = yield prisma_1.default.tripExtension.update({
                where: { id: extension.id },
                data: { paymentStatus: "PAID" },
            });
            const booking = yield prisma_1.default.booking.findUnique({
                where: { id: extension.bookingId },
                include: {
                    customer: { select: { name: true, email: true } },
                    driver: { select: { id: true, name: true, email: true } },
                    extensions: { where: { paymentStatus: "PAID" } },
                },
            });
            if (booking) {
                const trackingId = (_a = booking.trackingId) !== null && _a !== void 0 ? _a : booking.id;
                const allPaidExtensions = yield prisma_1.default.tripExtension.findMany({
                    where: { bookingId: booking.id, paymentStatus: "PAID" },
                });
                const totalExtensionHours = allPaidExtensions.reduce((sum, e) => sum + e.hours, 0);
                const totalExtensionAmount = allPaidExtensions.reduce((sum, e) => sum + e.amount, 0);
                const newTotal = booking.totalAmount + extension.amount; // only add THIS extension (booking.totalAmount already has prior ones)
                // Derive extended package label
                const baseMatch = (_b = booking.packageType) === null || _b === void 0 ? void 0 : _b.match(/^(\d+)/);
                const baseHours = baseMatch ? parseInt(baseMatch[1]) : 0;
                const extendedHours = baseHours + totalExtensionHours;
                const newPackageType = extendedHours > 0 ? `${extendedHours} Hours` : booking.packageType;
                const updatedBooking = yield prisma_1.default.booking.update({
                    where: { id: booking.id },
                    data: {
                        totalAmount: newTotal,
                        packageType: newPackageType,
                    },
                });
                // Notify driver
                if (booking.driverId && booking.driver) {
                    yield (0, notifications_1.createNotification)(booking.driverId, "Trip Extended", `${booking.customer.name} extended the trip by ${extension.hours} hour(s). ₦${extension.amount.toLocaleString()} received.`, "BOOKING_UPDATED", booking.id);
                    (0, email_service_1.sendExtensionEmail)(booking === null || booking === void 0 ? void 0 : booking.driver.email, booking === null || booking === void 0 ? void 0 : booking.driver.name, "driver", booking.customer.name, trackingId, extension.hours, extension.amount);
                    (0, socket_1.getIO)()
                        .to(`user:${booking.driverId}`)
                        .emit("booking:updated", updatedBooking);
                }
                (0, socket_1.getIO)()
                    .to(`user:${booking.customerId}`)
                    .emit("booking:updated", updatedBooking);
                // Notify admins
                yield (0, notifications_1.notifyAdmins)("Trip Extension Payment", `₦${extension.amount.toLocaleString()} · ${extension.hours}h extension by ${booking.customer.name}`, "NEW_BOOKING", booking.id);
                (0, socket_1.emitToAdmin)("admin:booking_updated", {
                    bookingId: booking.id,
                    trackingId,
                    customerName: booking.customer.name,
                    event: "TRIP_EXTENDED",
                    extensionHours: extension.hours,
                    extensionAmount: extension.amount,
                    newTotal,
                    newPackageType,
                });
                const admins = yield prisma_1.default.user.findMany({
                    where: { role: "ADMIN", isActive: true },
                    select: { email: true, name: true },
                });
                admins.forEach((a) => {
                    var _a;
                    return (0, email_service_1.sendExtensionEmail)(a.email, a.name, "admin", booking.customer.name, trackingId, extension.hours, extension.amount, (_a = booking.driver) === null || _a === void 0 ? void 0 : _a.name);
                });
            }
            return res.json({
                message: "Extension payment verified",
                extension: updated,
            });
        }
        res.status(400).json({
            message: "Payment not successful",
            status: paystackData === null || paystackData === void 0 ? void 0 : paystackData.status,
        });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.verifyExtensionPayment = verifyExtensionPayment;
