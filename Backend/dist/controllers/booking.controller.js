"use strict";
// backend/src/controllers/booking.controller.ts
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __rest = (this && this.__rest) || function (s, e) {
    var t = {};
    for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p) && e.indexOf(p) < 0)
        t[p] = s[p];
    if (s != null && typeof Object.getOwnPropertySymbols === "function")
        for (var i = 0, p = Object.getOwnPropertySymbols(s); i < p.length; i++) {
            if (e.indexOf(p[i]) < 0 && Object.prototype.propertyIsEnumerable.call(s, p[i]))
                t[p[i]] = s[p[i]];
        }
    return t;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getAvailablePromos = exports.cancelBookingWithReason = exports.rateDriver = exports.endTrip = exports.reinitializePayment = exports.verifyPayment = exports.cancelBooking = exports.getBookingById = exports.getBookings = exports.createBooking = exports.archiveTripMessages = void 0;
exports.finalizeBookingPayment = finalizeBookingPayment;
const crypto_1 = __importDefault(require("crypto"));
const notifications_1 = require("../lib/notifications");
const paystack_1 = require("../lib/paystack");
const paymentAmount_1 = require("../lib/paymentAmount");
const prisma_1 = __importDefault(require("../lib/prisma"));
const socket_1 = require("../lib/socket");
const getPrices_1 = require("../lib/getPrices");
const email_service_1 = require("../lib/email.service");
const pricing_1 = require("../lib/pricing");
const promo_1 = require("../lib/promo");
const admin_controller_1 = require("./admin.controller");
const tripLabels_1 = require("../lib/tripLabels");
const ids_1 = require("../lib/ids");
const locationFees_1 = require("../lib/locationFees");
const interstateRates_1 = require("../lib/interstateRates");
const serviceAreas_1 = require("../lib/serviceAreas");
const business_1 = require("../lib/business");
const OPERATING_START_HOUR = 7;
const OPERATING_END_HOUR = 22;
const ADVANCE_BOOKING_HOURS = 2;
function hoursForPackage(packageType) {
    if (!packageType)
        return null;
    if (packageType.includes("3"))
        return 3;
    if (packageType.includes("6"))
        return 6;
    if (packageType.includes("10"))
        return 10;
    if (packageType.toLowerCase().includes("airport"))
        return 3;
    return null;
}
function withinOperatingHours(date) {
    const minutes = date.getHours() * 60 + date.getMinutes();
    return minutes >= OPERATING_START_HOUR * 60 && minutes <= OPERATING_END_HOUR * 60;
}
const archiveTripMessages = (bookingId) => __awaiter(void 0, void 0, void 0, function* () {
    yield prisma_1.default.tripMessages.updateMany({
        where: { bookingId },
        data: { archivedAt: new Date() },
    });
});
exports.archiveTripMessages = archiveTripMessages;
const createBooking = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { pickupAddress, dropoffAddress, pickupLat, pickupLng, dropoffLat, dropoffLng, scheduledAt, packageType, duration, notes, totalAmount: clientTotal, pickupDate, pickupTime, pickupLGA, dropoffLGA, interstateState, interstateLGA, addOnKeys, fueling, customExtra, airportService, multiDayTripType, expectedDropoffAt, promoCode, multiDayCount, tripDirection, addOns: legacyAddOns, } = req.body;
        const customerId = req.user.id;
        const customer = yield prisma_1.default.user.findUnique({
            where: { id: customerId },
            select: { email: true, name: true, role: true },
        });
        if (!customer)
            return res.status(404).json({ message: "User not found" });
        // Company owner or an active staff member: this is a company schedule.
        const business = yield (0, business_1.getBusinessContext)(customerId);
        const rideType = customer.role === "BUSINESS" || business ? "BUSINESS" : "INDIVIDUAL";
        const pickupAt = new Date(scheduledAt);
        const minPickupAt = new Date(Date.now() + ADVANCE_BOOKING_HOURS * 60 * 60 * 1000);
        if (Number.isNaN(pickupAt.getTime())) {
            return res.status(400).json({ message: "Invalid pickup time" });
        }
        if (pickupAt < minPickupAt) {
            return res.status(400).json({
                message: "Pickup time must be at least 2 hours from now.",
            });
        }
        if (!withinOperatingHours(pickupAt)) {
            return res.status(400).json({
                message: "Pickup time must be between 7:00 AM and 10:00 PM.",
            });
        }
        const rideHours = hoursForPackage(packageType);
        if (rideHours) {
            const endsAt = new Date(pickupAt.getTime() + rideHours * 60 * 60 * 1000);
            if (!withinOperatingHours(endsAt)) {
                return res.status(400).json({
                    message: "This ride would end after 10:00 PM. Please choose an earlier pickup time.",
                });
            }
        }
        // ── INTERSTATE PRICE EVALUATION ──
        // let finalAmount = 0;
        // if (outsidePH) {
        //   // If interstate, we trust the dynamic price passed by the frontend
        //   if (!clientTotal)
        //     return res
        //       .status(400)
        //       .json({ message: "Interstate trips require a dynamic total amount" });
        //   // finalAmount = clientTotal;
        // } else {
        //   // Local PH pricing evaluation
        //   const PACKAGE_PRICES = await getPackagePrices();
        //   // const FUEL_PRICES = await getFuelPrices();
        //   const basePrice = PACKAGE_PRICES[packageType] ?? 0;
        //   if (!basePrice)
        //     return res
        //       .status(400)
        //       .json({ message: "Invalid package type or custom pricing required" });
        //   // const fuelAllowance = FUEL_PRICES[packageType] ?? 0;
        //   // const MAX_EXTRAS = 20000 + fuelAllowance;
        //   // finalAmount =
        //   //   clientTotal &&
        //   //   clientTotal >= basePrice &&
        //   //   clientTotal <= basePrice + MAX_EXTRAS
        //   //     ? clientTotal
        //   //     : basePrice;
        // }
        // ── SERVER-SIDE PRICING ──
        // Legacy app builds send add-on labels only; map them to catalogue keys.
        let keys = Array.isArray(addOnKeys) ? addOnKeys : [];
        let wantsFuel = !!fueling;
        if (!Array.isArray(addOnKeys) && Array.isArray(legacyAddOns)) {
            const found = yield prisma_1.default.addOn.findMany({ where: { label: { in: legacyAddOns }, isActive: true } });
            keys = found.map((a) => a.key);
            wantsFuel = legacyAddOns.some((a) => a.toLowerCase().includes("fuel"));
        }
        let price;
        try {
            price = yield (0, pricing_1.computeBookingPrice)({
                packageType, airportService, addOnKeys: keys, fueling: wantsFuel, customExtra,
                multiDayCount: multiDayCount !== null && multiDayCount !== void 0 ? multiDayCount : parseInt(String(duration), 10),
            });
        }
        catch (e) {
            if (e instanceof pricing_1.PricingError)
                return res.status(400).json({ message: e.message });
            throw e;
        }
        // Location surcharges are computed here, never taken from the client.
        // Older app builds only describe the locations in `notes`; parse that format.
        let location;
        try {
            const hasStructured = [pickupLGA, dropoffLGA, interstateState].some((v) => v != null);
            location = (0, locationFees_1.computeLocationFees)(hasStructured
                ? { pickupLGA, dropoffLGA, interstateState }
                : (0, locationFees_1.parseLegacyLocationNotes)(notes), yield (0, interstateRates_1.getInterstateRateMap)(), 
            // Interstate surcharge is per day of a multi-day schedule.
            packageType === "Multi-day" ? price.days : 1);
        }
        catch (e) {
            if (e instanceof locationFees_1.LocationFeeError)
                return res.status(400).json({ message: e.message });
            throw e;
        }
        // Destinations switched off in the admin dashboard can't be booked.
        try {
            (0, serviceAreas_1.assertServiceable)(yield (0, serviceAreas_1.getBlockedAreas)(), Object.assign(Object.assign({}, location), { interstateLGA: typeof interstateLGA === "string" ? interstateLGA : null }));
        }
        catch (e) {
            if (e instanceof serviceAreas_1.ServiceAreaError)
                return res.status(400).json({ message: e.message });
            throw e;
        }
        // Multi-day INTER-STATE uses the state's daily rate instead of the base rate.
        const combined = (0, pricing_1.combineLocationPricing)(price, location, packageType);
        const items = combined.items;
        let preDiscountTotal = combined.total;
        let fuelAddOnAmount = price.fuelAddOnAmount;
        let fuelLitres = price.fuelLitres;
        const addOnLabels = [...price.labels];
        // Multi-day fuel = 2 × admin one-way litres (there and back) + daily
        // allowance × days. A 1-day intra-state ONE-WAY drop-off must include fuel
        // (journey only, no daily allowance); otherwise fuel is an optional add-on. Older app builds send no tripDirection: optional.
        const direction = tripDirection === "ONE_WAY" || tripDirection === "ROUND_TRIP" ? tripDirection : null;
        if (packageType === "Multi-day") {
            const mandatory = !location.interstateState && price.days === 1 && direction === "ONE_WAY";
            if (mandatory || wantsFuel) {
                const q = (0, getPrices_1.resolveMultiDayFuel)(yield (0, getPrices_1.getFuelSettings)(), {
                    pickupLGA: location.pickupLGA, dropoffLGA: location.dropoffLGA, interstateState: location.interstateState,
                    days: price.days, oneWay: mandatory,
                });
                if (q.litres) {
                    const label = mandatory ? "Fueling (Required: one-way)" : "Fueling (Pre-paid)";
                    items.push({
                        key: "fuel",
                        label,
                        amount: q.amount,
                        detail: (0, getPrices_1.describeMultiDayFuel)(q),
                    });
                    preDiscountTotal += q.amount;
                    fuelAddOnAmount = q.amount;
                    fuelLitres = q.litres;
                    addOnLabels.push(label);
                }
                else if (!mandatory) {
                    return res.status(400).json({ message: "Fueling isn't available for this destination yet. Please untick it." });
                } // mandatory but not configured by admin yet: proceed without fuel
            }
        }
        let discountAmount = 0;
        let appliedPromo = null;
        if (promoCode) {
            try {
                // Same base the app's promo preview uses (/promo/validate gets the full total).
                const r = yield (0, promo_1.calculatePromoDiscount)(promoCode, customerId, preDiscountTotal);
                discountAmount = r.discountAmount;
                appliedPromo = r.code;
            }
            catch (e) {
                if (e instanceof promo_1.PromoError)
                    return res.status(e.status).json({ message: e.message });
                throw e;
            }
        }
        // The server total is what gets charged; the app shows it on the
        // confirmation screen before payment. A differing client total is only logged.
        const finalAmount = preDiscountTotal - discountAmount;
        // Staff monthly spending limit set by the company.
        if ((business === null || business === void 0 ? void 0 : business.memberId) && business.monthlyLimit != null) {
            const spent = yield (0, business_1.memberSpendThisMonth)(business.memberId);
            if (spent + finalAmount > business.monthlyLimit) {
                const left = Math.max(0, business.monthlyLimit - spent);
                return res.status(403).json({
                    message: `This schedule (₦${finalAmount.toLocaleString("en-NG")}) is above your remaining company allowance for this month (₦${left.toLocaleString("en-NG")}). Please contact your company administrator.`,
                });
            }
        }
        if (clientTotal != null && Math.round(Number(clientTotal)) !== Math.round(finalAmount)) {
            console.warn(`Booking price differs from app (customer ${customerId}): app ₦${clientTotal}, server ₦${finalAmount}`);
        }
        const paymentRef = `22LOG-${Date.now()}-${crypto_1.default.randomBytes(4).toString("hex").toUpperCase()}`;
        // Unique, CSPRNG tracking id, e.g. LOG-48213907
        let trackingId = yield (0, ids_1.generateTrackingId)();
        let paystackData;
        try {
            paystackData = yield (0, paystack_1.initializeTransaction)(customer.email, (0, paymentAmount_1.toKobo)(finalAmount), { customerId, packageType }, paymentRef, ["card"]);
        }
        catch (paystackError) {
            console.error("Paystack init failed:", paystackError instanceof Error ? paystackError.message : paystackError);
            return res.status(502).json({ message: "Payment gateway unavailable." });
        }
        // const safeAddOns: string[] = Array.isArray(addOns)
        //   ? addOns.filter((item) => typeof item === "string")
        //   : [];
        // const hasFuelAddOn = safeAddOns.some((a) => a.toLowerCase().includes("fuel"));
        // const fuelAddOnAmount = hasFuelAddOn ? (FUEL_PRICES[packageType] ?? 0) : null;
        const insertBooking = () => {
            var _a, _b, _c;
            return prisma_1.default.booking.create({
                data: {
                    customerId,
                    pickupAddress,
                    dropoffAddress,
                    pickupLat,
                    pickupLng,
                    dropoffLat,
                    dropoffLng,
                    scheduledAt: new Date(scheduledAt), // Frontend passes full ISO Date string here
                    packageType,
                    // Multi-day trip direction is recorded in the duration text, so drivers
                    // and admins see e.g. "1 Day · One-way" without a schema change.
                    duration: duration
                        ? `${String(duration).replace(/ · (One-way|Round trip)$/, "")}${direction && packageType === "Multi-day" ? ` · ${direction === "ONE_WAY" ? "One-way" : "Round trip"}` : ""}`
                        : null,
                    notes,
                    totalAmount: finalAmount,
                    paymentRef,
                    status: "PENDING",
                    paymentStatus: "UNPAID",
                    trackingId,
                    pickupDate,
                    pickupTime,
                    outsidePH: location.outsidePH,
                    addOns: addOnLabels,
                    rideType,
                    fuelAddOnAmount,
                    fuelLitres,
                    businessId: (_a = business === null || business === void 0 ? void 0 : business.businessId) !== null && _a !== void 0 ? _a : null,
                    memberId: (_b = business === null || business === void 0 ? void 0 : business.memberId) !== null && _b !== void 0 ? _b : null,
                    department: (_c = business === null || business === void 0 ? void 0 : business.department) !== null && _c !== void 0 ? _c : null,
                    airportService: packageType === "Airport Schedule" ? airportService : null,
                    multiDayTripType: multiDayTripType !== null && multiDayTripType !== void 0 ? multiDayTripType : null,
                    expectedDropoffAt: expectedDropoffAt ? new Date(expectedDropoffAt) : null,
                    promoCode: appliedPromo,
                    discountAmount,
                },
            });
        };
        // The pre-check can race with a concurrent booking; the unique index decides.
        let booking;
        try {
            booking = yield insertBooking();
        }
        catch (e) {
            if (!(0, ids_1.isUniqueViolation)(e, "trackingId"))
                throw e;
            trackingId = yield (0, ids_1.generateTrackingId)();
            booking = yield insertBooking();
        }
        yield prisma_1.default.booking.update({
            where: { id: booking.id },
            data: { paystackAccessCode: paystackData.access_code },
        });
        res.status(201).json({
            booking,
            pricing: {
                items,
                subtotal: preDiscountTotal,
                interstateFee: location.interstateFee,
                outOfLGAFee: location.outOfLGAFee,
                discountAmount,
                totalAmount: finalAmount,
            },
            payment: {
                authorizationUrl: paystackData.authorization_url,
                accessCode: paystackData.access_code,
                reference: paymentRef,
            },
        });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.createBooking = createBooking;
const getBookings = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const userId = req.user.id;
        // Business owners keep two records: Business Mode shows business trips,
        // Individual Mode shows personal ones. Trips under way always show, so
        // switching mode mid-trip never hides the ride being tracked.
        const me = yield prisma_1.default.user.findUnique({
            where: { id: userId },
            select: { role: true, businessProfile: { select: { companyName: true, companyEmail: true, companyAddress: true, companyPhone: true } } },
        });
        const modeFilter = (0, business_1.isBusinessProfileComplete)(me === null || me === void 0 ? void 0 : me.businessProfile)
            ? {
                OR: [
                    { rideType: (me === null || me === void 0 ? void 0 : me.role) === "BUSINESS" ? "BUSINESS" : "INDIVIDUAL" },
                    { status: { in: ["AWAITING_DRIVER", "ACCEPTED", "ARRIVED", "IN_PROGRESS"] } },
                ],
            }
            : {};
        const bookings = yield prisma_1.default.booking.findMany({
            where: Object.assign(Object.assign({ customerId: userId }, modeFilter), { NOT: {
                    AND: [
                        { paymentStatus: "UNPAID" },
                        { createdAt: { lt: new Date(Date.now() - 30 * 60 * 1000) } },
                    ],
                } }),
            orderBy: { createdAt: "desc" },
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
                                rating: true,
                                acceptanceRate: true,
                                totalTrips: true,
                            },
                        },
                    },
                },
                extensions: {
                    orderBy: { createdAt: "asc" },
                },
                upgrade: true,
                stops: { orderBy: { createdAt: "asc" } },
            },
        });
        res.json(bookings);
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getBookings = getBookings;
const getBookingById = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { id } = req.params;
        const booking = yield prisma_1.default.booking.findFirst({
            where: { id, customerId: req.user.id },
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
                                rating: true,
                                acceptanceRate: true,
                                totalTrips: true,
                            },
                        },
                    },
                },
                extensions: {
                    orderBy: { createdAt: "asc" },
                },
                upgrade: true,
                stops: { orderBy: { createdAt: "asc" } },
            },
        });
        if (!booking)
            return res.status(404).json({ message: "Booking not found" });
        res.json(booking);
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getBookingById = getBookingById;
const cancelBooking = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { id } = req.params;
        const booking = yield prisma_1.default.booking.findFirst({
            where: { id, customerId: req.user.id },
        });
        if (!booking)
            return res.status(404).json({ message: "Booking not found" });
        if (["IN_PROGRESS", "COMPLETED"].includes(booking.status)) {
            return res.status(400).json({ message: "Cannot cancel this booking" });
        }
        const updated = yield prisma_1.default.booking.update({
            where: { id },
            data: { status: "CANCELLED" },
        });
        yield (0, exports.archiveTripMessages)(updated.id);
        if (booking.driverId) {
            yield prisma_1.default.driverProfile.update({
                where: { userId: booking.driverId },
                data: { isAvailable: true },
            });
            (0, socket_1.getIO)().to(`user:${booking.driverId}`).emit("booking:updated", updated);
        }
        else {
            (0, socket_1.getIO)().to(`drivers:available`).emit("ride:removed", booking.id);
        }
        yield (0, notifications_1.createNotification)(req.user.id, "Booking Cancelled", `Your booking for ${booking.packageType} has been cancelled.`, "BOOKING_CANCELLED", id);
        res.json({ message: "Booking cancelled" });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.cancelBooking = cancelBooking;
const verifyPayment = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { reference } = req.params;
        const booking = yield prisma_1.default.booking.findFirst({
            where: {
                OR: [{ paymentRef: reference }, { id: reference }],
                customerId: req.user.id,
            },
            include: { customer: { select: { name: true } } },
        });
        if (!booking)
            return res.status(404).json({ message: "Booking not found" });
        // Already updated (by webhook or previous verify call)
        if (booking.paymentStatus === "PAID") {
            return res.json({ message: "Payment already verified", booking });
        }
        if (!booking.paymentRef) {
            return res
                .status(400)
                .json({ message: "Booking has no payment reference" });
        }
        // Retry verifying with Paystack up to 5 times with backoff
        let paystackData = null;
        for (let attempt = 1; attempt <= 5; attempt++) {
            paystackData = yield (0, paystack_1.verifyTransaction)(booking.paymentRef); // no const here - assign to outer variable
            if (paystackData.status === "success")
                break;
            if (attempt < 5) {
                yield new Promise((r) => setTimeout(r, attempt * 1000));
            }
        }
        if ((paystackData === null || paystackData === void 0 ? void 0 : paystackData.status) === "success") {
            if (!(0, paymentAmount_1.isPaidInFull)(paystackData, booking.totalAmount)) {
                console.error(`Booking ${booking.id} amount mismatch: ${(0, paymentAmount_1.describeShortfall)(paystackData, booking.totalAmount)}`);
                return res.status(400).json({ message: "Payment amount does not match the booking total." });
            }
            const updated = yield finalizeBookingPayment(booking.id);
            if (!updated) {
                const current = yield prisma_1.default.booking.findUnique({ where: { id: booking.id } });
                return res.json({ message: "Payment already verified", booking: current });
            }
            return res.json({ message: "Payment verified", booking: updated });
        }
        console.error("All verify attempts failed. Final status:", paystackData === null || paystackData === void 0 ? void 0 : paystackData.status);
        return res.status(400).json({
            message: "Payment not successful after retries",
            status: paystackData === null || paystackData === void 0 ? void 0 : paystackData.status,
        });
    }
    catch (error) {
        console.error("Verify payment error:", error);
        res.status(500).json({ message: "Server error", error });
    }
});
exports.verifyPayment = verifyPayment;
/**
 * Moves a booking from UNPAID to PAID/AWAITING_DRIVER and runs the post-payment
 * lifecycle: driver pool dispatch, promo usage, admin alerts, customer notification.
 * Idempotent: shared by the in-app verify endpoint and the Paystack webhook, and only
 * the call that performs the UNPAID -> PAID transition runs side effects.
 * Returns the updated booking, or null if it was already finalized.
 */
function finalizeBookingPayment(bookingId) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a, _b, _c, _d;
        const claimed = yield prisma_1.default.booking.updateMany({
            where: { id: bookingId, paymentStatus: "UNPAID" },
            data: { paymentStatus: "PAID", status: "AWAITING_DRIVER" },
        });
        if (claimed.count === 0)
            return null;
        const updated = yield prisma_1.default.booking.findUniqueOrThrow({
            where: { id: bookingId },
            include: {
                customer: { select: { name: true, email: true } },
            },
        });
        const service = (0, tripLabels_1.serviceSummary)(updated);
        if (updated.promoCode)
            yield (0, admin_controller_1.recordPromoUsage)(updated.promoCode, updated.customerId, updated.id, (_a = updated.discountAmount) !== null && _a !== void 0 ? _a : 0);
        try {
            // Full booking row (incl. airportService / multiDayTripType / duration) goes to drivers.
            (0, socket_1.getIO)()
                .to("drivers:available")
                .emit("ride:new_request", { booking: updated });
        }
        catch (err) {
            console.log("Socket emit failed:", err);
        }
        (0, socket_1.emitToAdmin)("admin:new_booking", {
            bookingId: updated.id,
            amount: updated.totalAmount,
            rideType: updated.rideType,
            packageType: updated.packageType,
            airportService: updated.airportService,
            multiDayTripType: updated.multiDayTripType,
            service,
            customerName: (_b = updated.customer) === null || _b === void 0 ? void 0 : _b.name,
        });
        const admins = yield prisma_1.default.user.findMany({
            where: { role: "ADMIN", isActive: true },
            select: { email: true },
        });
        admins.forEach((a) => {
            var _a, _b, _c, _d;
            return (0, email_service_1.sendAdminNewBookingEmail)(a.email, (_b = (_a = updated.customer) === null || _a === void 0 ? void 0 : _a.name) !== null && _b !== void 0 ? _b : "Customer", (_c = updated.trackingId) !== null && _c !== void 0 ? _c : updated.id, (_d = updated.packageType) !== null && _d !== void 0 ? _d : "-", updated.pickupAddress, updated.dropoffAddress, updated.scheduledAt, updated.totalAmount, updated.rideType, {
                airportService: updated.airportService,
                multiDayTripType: updated.multiDayTripType,
                duration: updated.duration,
                addOns: updated.addOns,
                fuelAddOnAmount: updated.fuelAddOnAmount,
                promoCode: updated.promoCode,
                discountAmount: updated.discountAmount,
                outsidePH: updated.outsidePH,
                notes: updated.notes,
            });
        });
        yield (0, notifications_1.notifyAdmins)("New Booking Payment", `₦${(_c = updated.totalAmount) === null || _c === void 0 ? void 0 : _c.toLocaleString()} · ${service} · ${updated.rideType}${((_d = updated.customer) === null || _d === void 0 ? void 0 : _d.name) ? ` from ${updated.customer.name}` : ""}`, "NEW_BOOKING", updated.id);
        yield (0, notifications_1.createNotification)(updated.customerId, "Payment Confirmed", `Your payment for ${service} was successful. A driver will be assigned shortly.`, "PAYMENT_CONFIRMED", updated.id);
        return updated;
    });
}
const reinitializePayment = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { id } = req.params;
        const { channel } = req.body; // 'card' | 'bank_transfer'
        const booking = yield prisma_1.default.booking.findFirst({
            where: { id, customerId: req.user.id },
            include: {
                customer: { select: { email: true } }, // ✅ 'customer' matches your schema relation
            },
        });
        if (!booking)
            return res.status(404).json({ message: "Booking not found" });
        if (booking.paymentStatus === "PAID")
            return res.status(400).json({ message: "Already paid" });
        const validChannels = ["card", "bank_transfer"];
        if (!validChannels.includes(channel)) {
            return res.status(400).json({ message: "Invalid payment channel" });
        }
        const newRef = `22LOG-${Date.now()}-${crypto_1.default.randomBytes(4).toString("hex").toUpperCase()}`;
        const paystackData = yield (0, paystack_1.initializeTransaction)(booking.customer.email, (0, paymentAmount_1.toKobo)(booking.totalAmount), {
            bookingId: booking.id,
            customerId: booking.customerId,
            packageType: booking.packageType,
        }, newRef, [channel]);
        yield prisma_1.default.booking.update({
            where: { id: booking.id },
            data: {
                paymentRef: newRef,
                paystackAccessCode: paystackData.access_code,
            },
        });
        res.json({
            authorizationUrl: paystackData.authorization_url,
            reference: newRef,
        });
    }
    catch (error) {
        console.error("Reinitialize payment error:", error);
        res.status(500).json({ message: "Server error", error });
    }
});
exports.reinitializePayment = reinitializePayment;
const endTrip = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { id } = req.params;
        const booking = yield prisma_1.default.booking.findFirst({
            where: { id, customerId: req.user.id },
        });
        if (!booking)
            return res.status(404).json({ message: "Booking not found" });
        if (!["IN_PROGRESS", "AWAITING_DRIVER", "ARRIVED"].includes(booking.status)) {
            return res.status(400).json({ message: "Trip cannot be ended" });
        }
        const updated = yield prisma_1.default.booking.update({
            where: { id },
            data: { status: "COMPLETED", completedAt: new Date() },
        });
        yield (0, exports.archiveTripMessages)(updated.id);
        if (booking.driverId) {
            yield prisma_1.default.driverProfile.update({
                where: { userId: booking.driverId },
                data: { isAvailable: true, onlineStatus: "ONLINE" },
            });
            const { getIO } = require("../lib/socket");
            getIO().to(`user:${booking.customerId}`).emit("booking:updated", updated);
            getIO().to(`user:${booking.driverId}`).emit("booking:updated", updated);
        }
        yield (0, notifications_1.createNotification)(booking.customerId, "Trip Completed", `Your ${booking.packageType} trip has been completed. Thank you for riding with us!`, "BOOKING_COMPLETED", id);
        res.json({ message: "Trip ended", booking: updated });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.endTrip = endTrip;
const rateDriver = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    try {
        const { id } = req.params; // bookingId
        const { rating, comment } = req.body;
        if (!rating || rating < 1 || rating > 5) {
            return res
                .status(400)
                .json({ message: "Rating must be between 1 and 5" });
        }
        const booking = yield prisma_1.default.booking.findFirst({
            where: { id, customerId: req.user.id, status: "COMPLETED" },
            include: { review: true },
        });
        if (!booking)
            return res
                .status(404)
                .json({ message: "Booking not found or not completed" });
        if (!booking.driverId)
            return res.status(400).json({ message: "No driver assigned" });
        // Prevent duplicate reviews
        if (booking.review) {
            return res
                .status(400)
                .json({ message: "You have already rated this trip" });
        }
        const review = yield prisma_1.default.driverReview.create({
            data: {
                bookingId: id,
                driverId: booking.driverId,
                customerId: req.user.id,
                rating,
                comment: comment !== null && comment !== void 0 ? comment : null,
            },
        });
        // Recalculate average rating from ALL reviews for this driver
        const aggregate = yield prisma_1.default.driverReview.aggregate({
            where: { driverId: booking.driverId },
            _avg: { rating: true },
            _count: { rating: true },
        });
        const totalCompleted = yield prisma_1.default.booking.count({
            where: { driverId: booking.driverId, status: "COMPLETED" },
        });
        const totalAccepted = yield prisma_1.default.booking.count({
            where: {
                driverId: booking.driverId,
                status: { in: ["ACCEPTED", "IN_PROGRESS", "COMPLETED"] },
            },
        });
        const totalRequests = yield prisma_1.default.booking.count({
            where: { driverId: booking.driverId },
        });
        yield prisma_1.default.driverProfile.update({
            where: { userId: booking.driverId },
            data: {
                rating: parseFloat(((_a = aggregate._avg.rating) !== null && _a !== void 0 ? _a : 5.0).toFixed(2)), // ← THIS WAS MISSING
                acceptanceRate: totalRequests > 0
                    ? Math.round((totalAccepted / totalRequests) * 100)
                    : 0,
                totalTrips: totalCompleted,
            },
        });
        res.json({ message: "Driver rated", review });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.rateDriver = rateDriver;
const cancelBookingWithReason = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { id } = req.params;
        const { reason, requestRefund } = req.body;
        const booking = yield prisma_1.default.booking.findFirst({
            where: { id, customerId: req.user.id },
        });
        if (!booking)
            return res.status(404).json({ message: "Booking not found" });
        if (["IN_PROGRESS", "COMPLETED"].includes(booking.status)) {
            return res.status(400).json({ message: "Cannot cancel this booking" });
        }
        const updated = yield prisma_1.default.booking.update({
            where: { id },
            data: {
                status: "CANCELLED",
                cancellationReason: reason,
                refundRequested: requestRefund && booking.paymentStatus === "PAID",
            },
        });
        if (booking.driverId) {
            yield prisma_1.default.driverProfile.update({
                where: { userId: booking.driverId },
                data: { isAvailable: true },
            });
            (0, socket_1.getIO)().to(`user:${booking.driverId}`).emit("booking:updated", updated);
            (0, socket_1.getIO)().to(`user:${booking.customerId}`).emit("booking:updated", updated);
        }
        else {
            (0, socket_1.getIO)().to(`drivers:available`).emit("ride:removed", booking.id);
            (0, socket_1.getIO)().to(`user:${booking.customerId}`).emit("booking:updated", updated);
        }
        yield (0, notifications_1.createNotification)(req.user.id, "Booking Cancelled", `Your booking for ${booking.packageType} has been cancelled.${requestRefund && booking.paymentStatus === "PAID" ? " Your refund request is being processed." : ""}`, "BOOKING_CANCELLED", id);
        res.json({
            message: "Booking cancelled",
            refundRequested: requestRefund && booking.paymentStatus === "PAID",
        });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.cancelBookingWithReason = cancelBookingWithReason;
const getAvailablePromos = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const userId = req.user.id;
        const user = yield prisma_1.default.user.findUnique({
            where: { id: userId },
            select: { role: true },
        });
        const now = new Date();
        const promos = yield prisma_1.default.promoCode.findMany({
            where: {
                isActive: true,
                OR: [
                    { expiresAt: null },
                    { expiresAt: { gt: now } },
                ],
                AND: [
                    // not usage-limit exhausted
                    { OR: [{ usageLimit: null }, { usedCount: { lt: prisma_1.default.promoCode.fields.usageLimit } }] },
                ],
            },
            select: {
                id: true, code: true, description: true,
                discountType: true, discountValue: true,
                expiresAt: true, targetType: true, targetUserIds: true,
                usageLimit: true, usedCount: true,
            },
        });
        // Filter by targeting + not already used by this user
        const usedPromoIds = (yield prisma_1.default.promoUsage.findMany({
            where: { userId },
            select: { promoId: true },
        })).map(u => u.promoId);
        const visible = promos.filter(p => {
            if (usedPromoIds.includes(p.id))
                return false;
            if (p.usageLimit && p.usedCount >= p.usageLimit)
                return false;
            if (p.targetType === 'USER_SPECIFIC')
                return p.targetUserIds.includes(userId);
            if (p.targetType === 'INDIVIDUAL')
                return (user === null || user === void 0 ? void 0 : user.role) === 'INDIVIDUAL';
            if (p.targetType === 'BUSINESS')
                return (user === null || user === void 0 ? void 0 : user.role) === 'BUSINESS';
            return true; // ALL
        });
        res.json(visible.map((_a) => {
            var { targetUserIds } = _a, rest = __rest(_a, ["targetUserIds"]);
            return rest;
        }));
    }
    catch (error) {
        res.status(500).json({ message: 'Server error', error });
    }
});
exports.getAvailablePromos = getAvailablePromos;
