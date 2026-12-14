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
exports.paystackWebhook = void 0;
const crypto_1 = __importDefault(require("crypto"));
const prisma_1 = __importDefault(require("../lib/prisma"));
const socket_1 = require("../lib/socket");
const notifications_1 = require("../lib/notifications");
const paymentAmount_1 = require("../lib/paymentAmount");
const booking_controller_1 = require("./booking.controller");
const upgrade_controller_1 = require("./upgrade.controller");
// An under/over-currency payment is never marked PAID. We still answer 200
// (a retry can't fix the amount) but alert admins to reconcile it manually.
function flagMismatch(kind, id, txn, expected) {
    return __awaiter(this, void 0, void 0, function* () {
        const detail = (0, paymentAmount_1.describeShortfall)(txn, expected);
        console.error(`Webhook ${kind} ${id} amount mismatch: ${detail}`);
        yield (0, notifications_1.notifyAdmins)("Payment amount mismatch", `${kind} ${id}: ${detail}. Not marked as paid - please reconcile in Paystack.`, "PAYMENT_MISMATCH", kind === "Booking" ? id : undefined);
    });
}
const paystackWebhook = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    try {
        // Verify webhook signature
        const hash = crypto_1.default
            .createHmac("sha512", process.env.PAYSTACK_SECRET_KEY)
            .update(req.body)
            .digest("hex");
        if (hash !== req.headers["x-paystack-signature"]) {
            return res.status(401).json({ message: "Invalid signature" });
        }
        let payload;
        try {
            payload = JSON.parse(req.body.toString("utf8"));
        }
        catch (_b) {
            return res.status(400).json({ message: "Invalid JSON payload" });
        }
        const { event, data } = payload !== null && payload !== void 0 ? payload : {};
        if (event === "charge.success") {
            if (typeof (data === null || data === void 0 ? void 0 : data.reference) !== "string" || !data.reference.trim()) {
                return res.status(400).json({ message: "Missing payment reference" });
            }
            const reference = data.reference;
            // Booking payment: same lifecycle as the in-app verify endpoint
            // (driver dispatch, admin alerts, customer notification). Idempotent.
            const booking = yield prisma_1.default.booking.findFirst({
                where: { paymentRef: reference, paymentStatus: "UNPAID" },
                select: { id: true, totalAmount: true },
            });
            if (booking) {
                if ((0, paymentAmount_1.isPaidInFull)(data, booking.totalAmount))
                    yield (0, booking_controller_1.finalizeBookingPayment)(booking.id);
                else
                    yield flagMismatch("Booking", booking.id, data, booking.totalAmount);
            }
            // Airport upgrade: applies packageType + airportService and notifies
            // customer, driver and admins. Idempotent.
            const upgrade = yield prisma_1.default.tripUpgrade.findFirst({
                where: { paymentRef: reference, paymentStatus: "UNPAID" },
                select: { id: true, upgradeAmount: true },
            });
            if (upgrade) {
                if ((0, paymentAmount_1.isPaidInFull)(data, upgrade.upgradeAmount))
                    yield (0, upgrade_controller_1.finalizeUpgradePayment)(upgrade.id);
                else
                    yield flagMismatch("Upgrade", upgrade.id, data, upgrade.upgradeAmount);
            }
            const extension = yield prisma_1.default.tripExtension.findFirst({
                where: { paymentRef: reference, paymentStatus: "UNPAID" },
                include: {
                    booking: {
                        include: { driver: { select: { id: true } } },
                    },
                },
            });
            if (extension && !(0, paymentAmount_1.isPaidInFull)(data, extension.amount)) {
                yield flagMismatch("Extension", extension.id, data, extension.amount);
            }
            else if (extension) {
                yield prisma_1.default.tripExtension.update({
                    where: { id: extension.id },
                    data: { paymentStatus: "PAID" },
                });
                // Notify driver via socket
                if ((_a = extension.booking) === null || _a === void 0 ? void 0 : _a.driverId) {
                    (0, socket_1.getIO)()
                        .to(`user:${extension.booking.driverId}`)
                        .emit("booking:updated", {
                        id: extension.bookingId,
                        extensionPaid: true,
                        hours: extension.hours,
                    });
                }
            }
        }
        // Acknowledge only after processing succeeds.
        res.sendStatus(200);
    }
    catch (error) {
        console.error("Webhook error:", error);
        res.sendStatus(500); // Allow Paystack to retry failed processing.
    }
});
exports.paystackWebhook = paystackWebhook;
