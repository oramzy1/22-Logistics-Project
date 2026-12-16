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
exports.getCustomExtraPrice = exports.getUpgradePrice = exports.getAirportFuelPrices = exports.getFuelPrices = exports.getFuelQuotes = exports.getFuelSettings = exports.FUEL_PER_DAY_KEY = exports.FUEL_STATE_PREFIX = exports.FUEL_LGA_PREFIX = exports.FUEL_TRIP_SLUGS = exports.FUEL_PRICE_PER_LITRE_KEY = exports.getAirportPrices = exports.AIRPORT_SLUG = void 0;
exports.getPackagePrices = getPackagePrices;
exports.getExtensionPrices = getExtensionPrices;
exports.resolveFuelQuote = resolveFuelQuote;
exports.resolveMultiDayFuel = resolveMultiDayFuel;
exports.describeMultiDayFuel = describeMultiDayFuel;
const prisma_1 = __importDefault(require("./prisma"));
function getPackagePrices() {
    return __awaiter(this, void 0, void 0, function* () {
        const settings = yield prisma_1.default.appSettings.findMany({
            where: { key: { in: ['price_3_hours', 'price_6_hours', 'price_10_hours', 'price_airport', 'price_multiday', 'price_airport_upgrade_discount'] } }
        });
        const map = {};
        for (const s of settings) {
            const labels = {
                price_3_hours: '3 Hours',
                price_6_hours: '6 Hours',
                price_10_hours: '10 Hours',
                price_airport: 'Airport Schedule',
                price_multiday: 'Multi-day',
            };
            if (s.key === 'price_airport_upgrade_discount') {
                map['airport_upgrade_discount'] = parseFloat(s.value);
                continue;
            }
            map[labels[s.key]] = parseFloat(s.value);
        }
        return map;
    });
}
function getExtensionPrices() {
    return __awaiter(this, void 0, void 0, function* () {
        const settings = yield prisma_1.default.appSettings.findMany({
            where: { key: { in: ['ext_price_1_hour', 'ext_price_2_hours', 'ext_price_3_hours'] } }
        });
        const map = {};
        for (const s of settings) {
            const labels = {
                ext_price_1_hour: '1-Hours',
                ext_price_2_hours: '2-Hours',
                ext_price_3_hours: '3-Hours',
            };
            map[labels[s.key]] = parseFloat(s.value);
        }
        return map;
    });
}
exports.AIRPORT_SLUG = {
    AIRPORT_PICKUP: "pickup", AIRPORT_DROPOFF: "dropoff", AIRPORT_ROUND_TRIP: "roundtrip",
};
const HOURS_SLUG = { "3 Hours": "3_hours", "6 Hours": "6_hours", "10 Hours": "10_hours" };
const getAirportPrices = () => __awaiter(void 0, void 0, void 0, function* () {
    const keys = Object.values(exports.AIRPORT_SLUG).map((s) => `price_airport_${s}`);
    const rows = yield prisma_1.default.appSettings.findMany({ where: { key: { in: [...keys, "price_airport"] } } });
    const byKey = Object.fromEntries(rows.map((r) => [r.key, parseFloat(r.value) || 0]));
    return Object.fromEntries(Object.entries(exports.AIRPORT_SLUG).map(([svc, slug]) => [svc, byKey[`price_airport_${slug}`] || byKey["price_airport"] || 0]));
});
exports.getAirportPrices = getAirportPrices;
// ── FUEL ──────────────────────────────────────────────────────
// Admin sets the prevailing pump price (fuel_price_per_litre) and a fixed litre
// allocation per trip type (fuel_litres_<slug>). Fuel charge = litres × price,
// so only the value moves with the pump price. If a trip type has no litre
// allocation yet, the older fixed amount (price_fuel_<slug>) is used.
exports.FUEL_PRICE_PER_LITRE_KEY = "fuel_price_per_litre";
exports.FUEL_TRIP_SLUGS = {
    "3 Hours": "3_hours", "6 Hours": "6_hours", "10 Hours": "10_hours",
    AIRPORT_PICKUP: "airport_pickup", AIRPORT_DROPOFF: "airport_dropoff", AIRPORT_ROUND_TRIP: "airport_roundtrip",
};
function resolveFuelQuote(byKey, slug) {
    var _a;
    const litres = byKey[`fuel_litres_${slug}`];
    const ppl = byKey[exports.FUEL_PRICE_PER_LITRE_KEY];
    if (litres > 0 && ppl > 0)
        return { litres, pricePerLitre: ppl, amount: Math.round(litres * ppl) };
    const legacy = slug.startsWith("airport_")
        ? (_a = byKey[`price_fuel_${slug}`]) !== null && _a !== void 0 ? _a : byKey["price_fuel_airport"]
        : byKey[`price_fuel_${slug}`];
    return { litres: null, pricePerLitre: null, amount: Number.isFinite(legacy) ? legacy : 0 };
}
// ── Multi-day fuel ──
exports.FUEL_LGA_PREFIX = "fuel_litres_lga:";
exports.FUEL_STATE_PREFIX = "fuel_litres_state:";
exports.FUEL_PER_DAY_KEY = "fuel_litres_per_day";
// Admin enters ONE-WAY litres everywhere (base -> LGA, base -> state). The
// system adds the return (x2) and a daily driving allowance per hired day:
//   litres = 2 x one-way + (fuel_litres_per_day x days, unless one-way drop-off)
function resolveMultiDayFuel(byKey, i) {
    const ppl = byKey.fuel_price_per_litre;
    const days = Math.max(1, Math.floor(Number(i.days) || 1));
    const pos = (n) => (typeof n === "number" && n > 0 ? n : 0);
    let oneWayLitres = 0;
    if (i.interstateState) {
        oneWayLitres = pos(byKey[`fuel_litres_state:${i.interstateState}`]);
    }
    else if (i.pickupLGA && i.dropoffLGA) {
        oneWayLitres = Math.max(pos(byKey[`fuel_litres_lga:${i.pickupLGA}`]), pos(byKey[`fuel_litres_lga:${i.dropoffLGA}`]));
    }
    const journeyLitres = 2 * oneWayLitres;
    const dailyLitres = i.oneWay ? 0 : pos(byKey.fuel_litres_per_day) * days;
    const none = { litres: null, pricePerLitre: null, amount: 0, oneWayLitres, journeyLitres, dailyLitres, days };
    // No route allocation, or no pump price: fuel can't be priced for this trip.
    if (!(oneWayLitres > 0) || !(ppl > 0))
        return none;
    const litres = Math.round((journeyLitres + dailyLitres) * 10) / 10;
    return { litres, pricePerLitre: ppl, amount: Math.round(litres * ppl), oneWayLitres, journeyLitres, dailyLitres, days };
}
/** Human-readable working, e.g. "30 L each way × 2 + 10 L/day × 3 days = 90 L × ₦1,000/L". */
function describeMultiDayFuel(q) {
    if (!q.litres || !q.pricePerLitre)
        return "";
    const n = (v) => Number(v.toFixed(1)).toLocaleString("en-NG");
    const parts = [`${n(q.oneWayLitres)} L each way × 2`];
    if (q.dailyLitres > 0)
        parts.push(`${n(q.dailyLitres / q.days)} L/day × ${q.days} day${q.days > 1 ? "s" : ""}`);
    return `${parts.join(" + ")} = ${n(q.litres)} L × ₦${q.pricePerLitre.toLocaleString("en-NG")}/L`;
}
/** All numeric fuel settings, by key. */
const getFuelSettings = () => __awaiter(void 0, void 0, void 0, function* () {
    const rows = yield prisma_1.default.appSettings.findMany({
        where: { OR: [{ key: { startsWith: "fuel_" } }, { key: { startsWith: "price_fuel_" } }] },
    });
    const byKey = {};
    for (const r of rows) {
        const n = parseFloat(r.value);
        if (Number.isFinite(n))
            byKey[r.key] = n;
    }
    return byKey;
});
exports.getFuelSettings = getFuelSettings;
/** Fuel quote for every trip type, keyed by package type / airport service. */
const getFuelQuotes = () => __awaiter(void 0, void 0, void 0, function* () {
    const byKey = yield (0, exports.getFuelSettings)();
    return Object.fromEntries(Object.entries(exports.FUEL_TRIP_SLUGS).map(([trip, slug]) => [trip, resolveFuelQuote(byKey, slug)]));
});
exports.getFuelQuotes = getFuelQuotes;
const amounts = (q, trips) => Object.fromEntries(trips.map((t) => { var _a, _b; return [t, (_b = (_a = q[t]) === null || _a === void 0 ? void 0 : _a.amount) !== null && _b !== void 0 ? _b : 0]; }));
const getFuelPrices = () => __awaiter(void 0, void 0, void 0, function* () { return amounts(yield (0, exports.getFuelQuotes)(), ["3 Hours", "6 Hours", "10 Hours"]); });
exports.getFuelPrices = getFuelPrices;
const getAirportFuelPrices = () => __awaiter(void 0, void 0, void 0, function* () { return amounts(yield (0, exports.getFuelQuotes)(), Object.keys(exports.AIRPORT_SLUG)); });
exports.getAirportFuelPrices = getAirportFuelPrices;
const getUpgradePrice = (service, fromPackage) => __awaiter(void 0, void 0, void 0, function* () {
    const slug = exports.AIRPORT_SLUG[service], h = HOURS_SLUG[fromPackage];
    if (!slug || !h)
        return 0;
    const s = yield prisma_1.default.appSettings.findUnique({ where: { key: `price_upgrade_${slug}_${h}` } });
    return s ? parseFloat(s.value) || 0 : 0;
});
exports.getUpgradePrice = getUpgradePrice;
const getCustomExtraPrice = () => __awaiter(void 0, void 0, void 0, function* () {
    const s = yield prisma_1.default.appSettings.findUnique({ where: { key: "price_custom_extra" } });
    return s ? parseFloat(s.value) || 2000 : 2000;
});
exports.getCustomExtraPrice = getCustomExtraPrice;
