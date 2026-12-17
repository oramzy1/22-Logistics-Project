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
exports.PricingError = exports.isAirportService = exports.AIRPORT_SERVICES = void 0;
exports.computeBookingPrice = computeBookingPrice;
exports.combineLocationPricing = combineLocationPricing;
exports.getUpgradeQuote = getUpgradeQuote;
const prisma_1 = __importDefault(require("./prisma"));
const tripLabels_1 = require("./tripLabels");
const locationFees_1 = require("./locationFees");
const getPrices_1 = require("./getPrices");
exports.AIRPORT_SERVICES = ["AIRPORT_PICKUP", "AIRPORT_DROPOFF", "AIRPORT_ROUND_TRIP"];
const isAirportService = (v) => exports.AIRPORT_SERVICES.includes(v);
exports.isAirportService = isAirportService;
class PricingError extends Error {
}
exports.PricingError = PricingError;
function computeBookingPrice(i) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a, _b, _c, _d, _e, _f, _g;
        const isAirport = i.packageType === "Airport Schedule";
        const isMulti = i.packageType === "Multi-day";
        let base = 0;
        if (isAirport) {
            if (!(0, exports.isAirportService)(i.airportService))
                throw new PricingError("Please select an airport service");
            base = (_a = (yield (0, getPrices_1.getAirportPrices)())[i.airportService]) !== null && _a !== void 0 ? _a : 0;
        }
        else {
            base = (_b = (yield (0, getPrices_1.getPackagePrices)())[i.packageType]) !== null && _b !== void 0 ? _b : 0;
        }
        if (!base)
            throw new PricingError("Invalid package type or custom pricing required");
        const basePerDay = base;
        let days = 1;
        if (isMulti) {
            days = Number(i.multiDayCount);
            if (!Number.isInteger(days) || days < 1 || days > 14)
                throw new PricingError("Please select a valid number of days (1-14)");
            base *= days;
        }
        const keys = Array.from(new Set((_c = i.addOnKeys) !== null && _c !== void 0 ? _c : []));
        const catalog = keys.length
            ? yield prisma_1.default.addOn.findMany({ where: { key: { in: keys }, isActive: true }, orderBy: { sortOrder: "asc" } })
            : [];
        if (catalog.length !== keys.length)
            throw new PricingError("One or more selected add-ons are no longer available");
        const addOnsTotal = catalog.reduce((s, a) => s + a.price, 0);
        const includeFuel = !isMulti && (isAirport || !!i.fueling);
        const fuelQuote = includeFuel
            ? (yield (0, getPrices_1.getFuelQuotes)())[isAirport ? i.airportService : i.packageType]
            : undefined;
        const fuel = (_d = fuelQuote === null || fuelQuote === void 0 ? void 0 : fuelQuote.amount) !== null && _d !== void 0 ? _d : 0;
        const custom = (_f = (_e = i.customExtra) === null || _e === void 0 ? void 0 : _e.trim().slice(0, 15)) !== null && _f !== void 0 ? _f : "";
        const customPrice = custom ? yield (0, getPrices_1.getCustomExtraPrice)() : 0;
        const fuelLabel = isAirport ? "Fueling (Included)" : "Fueling (Pre-paid)";
        const baseLabel = isAirport
            ? `${(0, tripLabels_1.airportServiceLabel)(i.airportService) || "Airport"} rate`
            : isMulti
                ? "Multi-day rate"
                : `${i.packageType} rate`;
        // Line items shown to the customer before payment (the subtotal breakdown).
        const items = [
            Object.assign({ key: "base", label: baseLabel, amount: base }, (isMulti ? { detail: `₦${basePerDay.toLocaleString("en-NG")}/day × ${days} day${days > 1 ? "s" : ""}` } : {})),
            ...catalog.map((a) => ({ key: `addon:${a.key}`, label: a.label, amount: a.price })),
            ...(includeFuel
                ? [Object.assign({ key: "fuel", label: fuelLabel, amount: fuel }, ((fuelQuote === null || fuelQuote === void 0 ? void 0 : fuelQuote.litres)
                        ? { detail: `Approx. ${fuelQuote.litres} L × ₦${fuelQuote.pricePerLitre.toLocaleString("en-NG")}/L` }
                        : {}))]
                : []),
            ...(custom ? [{ key: "custom", label: `Other: ${custom}`, amount: customPrice }] : []),
        ];
        return {
            base, basePerDay, days, addOnsTotal, fuel, customPrice, items,
            subtotal: base + addOnsTotal + fuel + customPrice,
            fuelAddOnAmount: includeFuel ? fuel : null,
            fuelLitres: includeFuel ? (_g = fuelQuote === null || fuelQuote === void 0 ? void 0 : fuelQuote.litres) !== null && _g !== void 0 ? _g : null : null,
            labels: [
                ...catalog.map((a) => a.label),
                includeFuel ? fuelLabel : null,
                custom || null,
            ].filter((v) => !!v),
        };
    });
}
/**
 * Final itemised price = package price + location charges.
 * Multi-day INTRA-STATE: multi-day daily rate × days.
 * Multi-day INTER-STATE: destination state's daily rate × days, replacing the
 * multi-day rate (never both). Other packages: an interstate fee is added on top.
 */
function combineLocationPricing(price, location, packageType) {
    const replacesBase = packageType === "Multi-day" && !!location.interstateState;
    const items = replacesBase ? price.items.filter((i) => i.key !== "base") : [...price.items];
    if (location.interstateState) {
        const days = `${location.interstateDays} day${location.interstateDays > 1 ? "s" : ""}`;
        items.splice(replacesBase ? 0 : 1, 0, {
            key: "interstate",
            label: replacesBase ? `Multi-day rate: ${location.interstateState}` : `Interstate: ${location.interstateState}`,
            amount: location.interstateFee,
            detail: `₦${location.interstateRatePerDay.toLocaleString("en-NG")}/day × ${days}`,
        });
    }
    if (location.pickupOutside)
        items.push({ key: "lga:pickup", label: `Pick-up outside PH (${location.pickupOutside})`, amount: locationFees_1.OUT_OF_LGA_FEE });
    if (location.dropoffOutside)
        items.push({ key: "lga:dropoff", label: `Drop-off outside PH (${location.dropoffOutside})`, amount: locationFees_1.OUT_OF_LGA_FEE });
    return { items, total: price.subtotal - (replacesBase ? price.base : 0) + location.total };
}
function getUpgradeQuote(booking, service) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a, _b, _c, _d, _e, _f;
        const pkg = (_a = booking.packageType) !== null && _a !== void 0 ? _a : "";
        const [pkgPrices, airportPrices, airportFuel, configured, discountRow] = yield Promise.all([
            (0, getPrices_1.getPackagePrices)(), (0, getPrices_1.getAirportPrices)(), (0, getPrices_1.getAirportFuelPrices)(), (0, getPrices_1.getUpgradePrice)(service, pkg),
            prisma_1.default.appSettings.findUnique({ where: { key: "price_airport_upgrade_discount" } }),
        ]);
        // Admin-set matrix wins. Fallback = old behaviour, but against the ride's BASE price
        // (not totalAmount, which includes add-ons/promo/interstate fees).
        const discountPct = parseFloat((_b = discountRow === null || discountRow === void 0 ? void 0 : discountRow.value) !== null && _b !== void 0 ? _b : "0") || 0;
        const baseUpgradeAmount = configured > 0
            ? Math.round(configured)
            : Math.round(Math.max(0, ((_c = airportPrices[service]) !== null && _c !== void 0 ? _c : 0) - ((_d = pkgPrices[pkg]) !== null && _d !== void 0 ? _d : 0)) * (1 - discountPct / 100));
        const hadFuelAddOn = booking.addOns.some((a) => a.toLowerCase().includes("fuel"));
        const fuelTopUpAmount = hadFuelAddOn
            ? Math.max(0, ((_e = airportFuel[service]) !== null && _e !== void 0 ? _e : 0) - ((_f = booking.fuelAddOnAmount) !== null && _f !== void 0 ? _f : 0))
            : 0;
        return { baseUpgradeAmount, fuelTopUpAmount, upgradeAmount: baseUpgradeAmount + fuelTopUpAmount, hadFuelAddOn };
    });
}
