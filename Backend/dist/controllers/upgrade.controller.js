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
exports.getUpgradeQuotes = exports.verifyUpgradePayment = exports.requestUpgradeAsDriver = exports.createUpgrade = void 0;
exports.finalizeUpgradePayment = finalizeUpgradePayment;
const crypto_1 = __importDefault(require("crypto"));
const prisma_1 = __importDefault(require("../lib/prisma"));
const paystack_1 = require("../lib/paystack");
const paymentAmount_1 = require("../lib/paymentAmount");
const notifications_1 = require("../lib/notifications");
const socket_1 = require("../lib/socket");
const email_service_1 = require("../lib/email.service");
const pricing_1 = require("../lib/pricing");
const tripLabels_1 = require("../lib/tripLabels");
const UPGRADEABLE_FROM = ["3 Hours", "6 Hours", "10 Hours"];
const createUpgrade = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    try {
        const { bookingId, airportService } = req.body;
        const requestedBy = "CUSTOMER";
        if (!(0, pricing_1.isAirportService)(airportService))
            return res.status(400).json({ message: "Please choose an airport service" });
        const booking = yield prisma_1.default.booking.findFirst({
            where: { id: bookingId, customerId: req.user.id },
            include: {
                customer: { select: { email: true, name: true } },
                upgrade: true,
            },
        });
        if (!booking)
            return res.status(404).json({ message: "Booking not found" });
        if (!["ACCEPTED", "ARRIVED", "IN_PROGRESS"].includes(booking.status)) {
            return res.status(400).json({ message: "Can only upgrade active trips" });
        }
        if (!UPGRADEABLE_FROM.includes((_a = booking.packageType) !== null && _a !== void 0 ? _a : "")) {
            return res.status(400).json({
                message: "Only 3, 6, or 10-hour rides can be upgraded to airport",
            });
        }
        if (((_b = booking.upgrade) === null || _b === void 0 ? void 0 : _b.paymentStatus) === "PAID")
            return res.status(400).json({ message: "This trip has already been upgraded" });
        // an unpaid earlier attempt (bookingId is unique) must not block a retry / different service
        if (booking.upgrade)
            yield prisma_1.default.tripUpgrade.delete({ where: { id: booking.upgrade.id } });
        const { fuelTopUpAmount, upgradeAmount, hadFuelAddOn } = yield (0, pricing_1.getUpgradeQuote)(booking, airportService);
        const currentPrice = booking.totalAmount;
        if (upgradeAmount <= 0)
            return res.status(400).json({ message: "This upgrade isn't available right now. Please contact support." });
        // const prices = await getPackagePrices();
        // const airportPrice = prices["Airport Schedule"];
        // if (!airportPrice)
        //   return res.status(500).json({ message: "Airport price not configured" });
        // if (upgradeAmount <= 0) {
        //   return res.status(400).json({
        //     message:
        //       "No upgrade amount needed - current price exceeds airport rate",
        //   });
        // }
        const paymentRef = `22LOG-UPG-${Date.now()}-${crypto_1.default.randomBytes(4).toString("hex").toUpperCase()}`;
        const upgrade = yield prisma_1.default.tripUpgrade.create({
            data: {
                bookingId,
                fromPackage: booking.packageType,
                toPackage: "Airport Schedule",
                originalAmount: currentPrice,
                upgradeAmount,
                fuelTopUpAmount,
                totalAmount: currentPrice + upgradeAmount,
                paymentRef,
                airportService,
                requestedBy,
            },
        });
        const paystackData = yield (0, paystack_1.initializeTransaction)(booking.customer.email, (0, paymentAmount_1.toKobo)(upgradeAmount), { upgradeId: upgrade.id, bookingId, type: "UPGRADE" }, paymentRef, ["card"]);
        yield prisma_1.default.tripUpgrade.update({
            where: { id: upgrade.id },
            data: { paystackAccessCode: paystackData.access_code },
        });
        res.status(201).json({
            upgrade,
            fuelDisclaimer: hadFuelAddOn
                ? `Your fuel add-on has been automatically topped up by ₦${fuelTopUpAmount.toLocaleString()} to cover the Airport rate.`
                : null,
            payment: {
                authorizationUrl: paystackData.authorization_url,
                accessCode: paystackData.access_code,
                reference: paymentRef,
            },
        });
    }
    catch (error) {
        console.error("createUpgrade error:", error);
        res.status(500).json({ message: "Server error", error });
    }
});
exports.createUpgrade = createUpgrade;
// Called by driver to nudge the customer to upgrade
const requestUpgradeAsDriver = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d;
    try {
        const { bookingId } = req.body;
        const booking = yield prisma_1.default.booking.findFirst({
            where: { id: bookingId, driverId: req.user.id },
            include: {
                customer: { select: { id: true, email: true, name: true } },
                driver: { select: { name: true } },
                upgrade: true,
            },
        });
        if (!booking)
            return res.status(404).json({ message: "Booking not found" });
        if (!UPGRADEABLE_FROM.includes((_a = booking.packageType) !== null && _a !== void 0 ? _a : "")) {
            return res
                .status(400)
                .json({ message: "Package not eligible for upgrade" });
        }
        if (((_b = booking.upgrade) === null || _b === void 0 ? void 0 : _b.paymentStatus) === "PAID") {
            return res.status(400).json({ message: "Already upgraded" });
        }
        // const prices = await getPackagePrices();
        // const FUEL_PRICES = await getFuelPrices();
        // const baseUpgradeAmount = Math.max(
        //   0,
        //   prices["Airport Schedule"] - booking.totalAmount,
        // );
        //  const hadFuelAddOn = booking.addOns?.some((a) =>
        //   a.toLowerCase().includes("fuel"),
        // );
        // const fuelTopUpAmount = hadFuelAddOn
        //   ? Math.max(0, FUEL_PRICES["Airport Schedule"] - (booking.fuelAddOnAmount ?? 0))
        //   : 0;
        // const upgradeAmount = baseUpgradeAmount + fuelTopUpAmount;
        if (!["ACCEPTED", "ARRIVED", "IN_PROGRESS"].includes(booking.status))
            return res.status(400).json({ message: "Can only upgrade active trips" });
        const quotes = yield Promise.all(pricing_1.AIRPORT_SERVICES.map((airportService) => __awaiter(void 0, void 0, void 0, function* () { return (Object.assign({ airportService }, (yield (0, pricing_1.getUpgradeQuote)(booking, airportService)))); })));
        const valid = quotes.filter((q) => q.upgradeAmount > 0).sort((a, b) => a.upgradeAmount - b.upgradeAmount);
        if (!valid.length)
            return res.status(400).json({ message: "Upgrade pricing isn't configured" });
        const { upgradeAmount, fuelTopUpAmount } = valid[0]; // "from" price
        // Push notification to customer
        (0, socket_1.getIO)().to(`user:${booking.customer.id}`).emit("upgrade:requested", {
            bookingId,
            upgradeAmount,
            // airportPrice: prices["Airport Schedule"],
            quotes: valid,
            driverName: (_c = booking.driver) === null || _c === void 0 ? void 0 : _c.name,
        });
        yield (0, notifications_1.createNotification)(booking.customer.id, "✈️ Airport Upgrade Available", `Your driver suggests upgrading to an Airport ride. Difference: ₦${upgradeAmount.toLocaleString()}`, "TRIP_UPGRADE_REQUESTED", bookingId);
        // Email customer
        (0, email_service_1.sendEmail)(booking.customer.email, `✈️ Airport Ride Upgrade - ${booking.trackingId}`, `
      <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
        <h2 style="color:#0B1B2B">Airport Upgrade Available ✈️</h2>
        <p style="color:#374151">Hi <strong>${booking.customer.name}</strong>, your driver <strong>${(_d = booking.driver) === null || _d === void 0 ? void 0 : _d.name}</strong> has suggested upgrading your trip to an Airport ride.</p>
        <div style="background:#F9F6F0;border-radius:12px;padding:20px;margin:20px 0;border-left:4px solid #E4C77B">
          <p style="margin:0;color:#6B7280;font-size:13px">Upgrade cost: <strong style="color:#0B1B2B">₦${upgradeAmount.toLocaleString()}</strong></p>
           ${fuelTopUpAmount > 0 ? `<p style="margin:4px 0 0;color:#6B7280;font-size:13px">Includes fuel top-up: <strong style="color:#0B1B2B">₦${fuelTopUpAmount.toLocaleString()}</strong></p>` : ""}
          <p style="margin:4px 0 0;color:#6B7280;font-size:13px">Booking: <strong style="color:#0B1B2B">${booking.trackingId}</strong></p>
        </div>
        <p style="color:#374151;font-size:14px">Open the app to accept and pay for the upgrade.</p>
      </div>
      `);
        // Email admins
        const admins = yield prisma_1.default.user.findMany({
            where: { role: "ADMIN", isActive: true },
            select: { email: true },
        });
        admins.forEach((a) => {
            var _a;
            return (0, email_service_1.sendEmail)(a.email, `✈️ Upgrade Requested - ${booking.trackingId}`, `<p>Driver <strong>${(_a = booking.driver) === null || _a === void 0 ? void 0 : _a.name}</strong> requested an airport upgrade for booking <strong>${booking.trackingId}</strong> (Customer: ${booking.customer.name}). Upgrade amount: ₦${upgradeAmount.toLocaleString()}</p>`);
        });
        yield (0, notifications_1.notifyAdmins)("Airport Upgrade Requested", `Driver requested upgrade for ${booking.trackingId} - ₦${upgradeAmount.toLocaleString()}`, "BOOKING_UPDATED", bookingId);
        res.json({ message: "Upgrade request sent to customer", upgradeAmount });
    }
    catch (error) {
        console.error("requestUpgradeAsDriver error:", error);
        res.status(500).json({ message: "Server error", error });
    }
});
exports.requestUpgradeAsDriver = requestUpgradeAsDriver;
const verifyUpgradePayment = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { reference } = req.params;
        const upgrade = yield prisma_1.default.tripUpgrade.findFirst({
            where: { OR: [{ paymentRef: reference }, { id: reference }] },
            include: {
                booking: {
                    include: {
                        customer: { select: { name: true, email: true } },
                        driver: { select: { id: true, name: true, email: true } },
                    },
                },
            },
        });
        if (!upgrade)
            return res.status(404).json({ message: "Upgrade not found" });
        if (upgrade.booking.customerId !== req.user.id)
            return res.status(403).json({ message: "Not allowed" });
        if (upgrade.paymentStatus === "PAID")
            return res.json({ message: "Already paid", upgrade });
        let paystackData = null;
        for (let attempt = 1; attempt <= 5; attempt++) {
            paystackData = yield (0, paystack_1.verifyTransaction)(upgrade.paymentRef);
            if (paystackData.status === "success")
                break;
            if (attempt < 5)
                yield new Promise((r) => setTimeout(r, attempt * 1000));
        }
        if ((paystackData === null || paystackData === void 0 ? void 0 : paystackData.status) !== "success") {
            return res.status(400).json({
                message: "Payment not successful",
                status: paystackData === null || paystackData === void 0 ? void 0 : paystackData.status,
            });
        }
        if (!(0, paymentAmount_1.isPaidInFull)(paystackData, upgrade.upgradeAmount)) {
            console.error(`Upgrade ${upgrade.id} amount mismatch: ${(0, paymentAmount_1.describeShortfall)(paystackData, upgrade.upgradeAmount)}`);
            return res.status(400).json({ message: "Payment amount does not match the upgrade amount." });
        }
        const result = yield finalizeUpgradePayment(upgrade.id);
        if (!result) {
            const current = yield prisma_1.default.tripUpgrade.findUnique({ where: { id: upgrade.id } });
            return res.json({ message: "Already paid", upgrade: current });
        }
        res.json({
            message: "Upgrade verified",
            upgrade: result.upgrade,
            booking: result.booking,
        });
    }
    catch (error) {
        console.error("verifyUpgradePayment error:", error);
        res.status(500).json({ message: "Server error", error });
    }
});
exports.verifyUpgradePayment = verifyUpgradePayment;
/**
 * Applies a paid upgrade to its booking and notifies customer, driver and admins.
 * Idempotent: shared by the in-app verify endpoint and the Paystack webhook, and
 * only the call that flips the upgrade from UNPAID -> PAID performs side effects.
 * Returns null when the upgrade was already finalized (or doesn't exist).
 */
function finalizeUpgradePayment(upgradeId) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a, _b;
        const claimed = yield prisma_1.default.tripUpgrade.updateMany({
            where: { id: upgradeId, paymentStatus: "UNPAID" },
            data: { paymentStatus: "PAID" },
        });
        if (claimed.count === 0)
            return null;
        const upgrade = yield prisma_1.default.tripUpgrade.findUniqueOrThrow({
            where: { id: upgradeId },
            include: {
                booking: {
                    include: {
                        customer: { select: { name: true, email: true } },
                        driver: { select: { id: true, name: true, email: true } },
                    },
                },
            },
        });
        // Mark upgrade paid + update booking packageType, airportService and totalAmount
        const [updatedUpgrade, updatedBooking] = yield Promise.all([
            prisma_1.default.tripUpgrade.findUniqueOrThrow({ where: { id: upgrade.id } }),
            prisma_1.default.booking.update({
                where: { id: upgrade.bookingId },
                data: {
                    packageType: "Airport Schedule",
                    airportService: (_a = upgrade.airportService) !== null && _a !== void 0 ? _a : undefined,
                    totalAmount: upgrade.totalAmount,
                },
                // ADD this include so driver info isn't lost on frontend patch:
                include: {
                    driver: {
                        select: {
                            id: true,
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
                    extensions: true,
                    stops: { orderBy: { createdAt: "asc" } },
                },
            }),
        ]);
        const booking = upgrade.booking;
        const trackingId = (_b = booking.trackingId) !== null && _b !== void 0 ? _b : booking.id;
        const serviceText = (0, tripLabels_1.airportServiceLabel)(upgrade.airportService) || "an Airport ride";
        (0, socket_1.emitToAdmin)("admin:booking_updated", {
            bookingId: upgrade.bookingId,
            trackingId,
            customerName: booking.customer.name,
            event: "TRIP_UPGRADED",
            fromPackage: upgrade.fromPackage,
            newPackageType: "Airport Schedule",
            airportService: upgrade.airportService,
            originalAmount: upgrade.originalAmount,
            upgradeAmount: upgrade.upgradeAmount,
            newTotal: upgrade.totalAmount,
        });
        // Notify customer
        yield (0, notifications_1.createNotification)(booking.customerId, "✈️ Upgrade Confirmed!", `Your trip has been upgraded to ${serviceText}. Total: ₦${upgrade.totalAmount.toLocaleString()}`, "TRIP_UPGRADED", booking.id);
        // Notify driver
        if (booking.driverId && booking.driver) {
            yield (0, notifications_1.createNotification)(booking.driverId, "✈️ Trip Upgraded", `${booking.customer.name} upgraded to ${serviceText}. New total: ₦${upgrade.totalAmount.toLocaleString()}`, "TRIP_UPGRADED", booking.id);
            (0, socket_1.getIO)()
                .to(`user:${booking.driverId}`)
                .emit("booking:updated", Object.assign(Object.assign({}, updatedBooking), { upgrade: updatedUpgrade }));
        }
        (0, socket_1.getIO)()
            .to(`user:${booking.customerId}`)
            .emit("booking:updated", Object.assign(Object.assign({}, updatedBooking), { upgrade: updatedUpgrade }));
        // Email customer
        (0, email_service_1.sendEmail)(booking.customer.email, `✈️ Airport Upgrade Confirmed - ${trackingId}`, `
      <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
        <h2 style="color:#0B1B2B">Upgrade Confirmed ✈️</h2>
        <p style="color:#374151">Hi <strong>${booking.customer.name}</strong>, your trip has been upgraded to <strong>${serviceText}</strong>.</p>
        <div style="background:#F9F6F0;border-radius:12px;padding:20px;margin:20px 0;border-left:4px solid #E4C77B">
          <table style="width:100%;border-collapse:collapse">
            <tr><td style="color:#6B7280;font-size:13px;padding:4px 0">Booking</td><td style="font-weight:600;text-align:right">${trackingId}</td></tr>
            <tr><td style="color:#6B7280;font-size:13px;padding:4px 0">Airport service</td><td style="font-weight:600;text-align:right">${serviceText}</td></tr>
            <tr><td style="color:#6B7280;font-size:13px;padding:4px 0">Upgraded from</td><td style="font-weight:600;text-align:right">${upgrade.fromPackage}</td></tr>
            <tr><td style="color:#6B7280;font-size:13px;padding:4px 0">Upgrade paid</td><td style="font-weight:600;text-align:right">₦${upgrade.upgradeAmount.toLocaleString()}</td></tr>
            <tr><td style="color:#6B7280;font-size:13px;padding:4px 0">New total</td><td style="font-weight:700;font-size:15px;text-align:right">₦${upgrade.totalAmount.toLocaleString()}</td></tr>
          </table>
        </div>
      </div>
      `);
        // Email admins
        const admins = yield prisma_1.default.user.findMany({
            where: { role: "ADMIN", isActive: true },
            select: { email: true },
        });
        admins.forEach((a) => (0, email_service_1.sendEmail)(a.email, `✈️ Upgrade Paid - ${trackingId}`, `<p>Booking <strong>${trackingId}</strong> upgraded to ${serviceText}. Customer: ${booking.customer.name}. Upgrade: ₦${upgrade.upgradeAmount.toLocaleString()}. New total: ₦${upgrade.totalAmount.toLocaleString()}</p>`));
        return { upgrade: updatedUpgrade, booking: updatedBooking };
    });
}
const getUpgradeQuotes = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    try {
        const booking = yield prisma_1.default.booking.findFirst({
            where: { id: req.params.bookingId, customerId: req.user.id },
            include: { upgrade: true },
        });
        if (!booking)
            return res.status(404).json({ message: "Booking not found" });
        if (!UPGRADEABLE_FROM.includes((_a = booking.packageType) !== null && _a !== void 0 ? _a : "") || ((_b = booking.upgrade) === null || _b === void 0 ? void 0 : _b.paymentStatus) === "PAID")
            return res.status(400).json({ message: "This trip can't be upgraded" });
        const options = yield Promise.all(pricing_1.AIRPORT_SERVICES.map((airportService) => __awaiter(void 0, void 0, void 0, function* () {
            const q = yield (0, pricing_1.getUpgradeQuote)(booking, airportService);
            return { airportService, upgradeAmount: q.upgradeAmount, fuelTopUpAmount: q.fuelTopUpAmount };
        })));
        res.json({ packageType: booking.packageType, options: options.filter((o) => o.upgradeAmount > 0) });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getUpgradeQuotes = getUpgradeQuotes;
