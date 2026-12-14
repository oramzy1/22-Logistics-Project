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
exports.InterstateRateError = exports.DEFAULT_INTERSTATE_RATES = exports.isInterstateSettingKey = exports.INTERSTATE_RATE_PREFIX = void 0;
exports.getInterstateRates = getInterstateRates;
exports.getInterstateRateMap = getInterstateRateMap;
exports.upsertInterstateRate = upsertInterstateRate;
exports.deleteInterstateRate = deleteInterstateRate;
// Interstate destinations and their per-day surcharge, managed from the admin
// dashboard. Stored as AppSettings rows ("interstate_rate:<State>") so no schema
// migration is needed. The first read seeds the 36 states + FCT once; after
// that, admins can edit, add and remove states freely (a removed state is
// not re-seeded because the seed marker stays).
const prisma_1 = __importDefault(require("./prisma"));
const redis_1 = require("./redis");
exports.INTERSTATE_RATE_PREFIX = "interstate_rate:";
const SEED_MARKER = "interstate_rates_seeded";
const CACHE_KEY = "public:interstate_rates";
const isInterstateSettingKey = (key) => key.startsWith(exports.INTERSTATE_RATE_PREFIX) || key === SEED_MARKER;
exports.isInterstateSettingKey = isInterstateSettingKey;
// Initial per-day rates (previous one-off prices by road distance from PH).
exports.DEFAULT_INTERSTATE_RATES = {
    Abia: 27000, Adamawa: 110000, "Akwa Ibom": 25000, Anambra: 45000,
    Bauchi: 115000, Bayelsa: 30000, Benue: 75000, Borno: 140000,
    "Cross River": 35000, Delta: 32000, Ebonyi: 48000, Edo: 42000,
    Ekiti: 65000, Enugu: 42000, "FCT (Abuja)": 55000, Gombe: 120000,
    Imo: 27000, Jigawa: 130000, Kaduna: 105000, Kano: 115000,
    Katsina: 125000, Kebbi: 135000, Kogi: 65000, Kwara: 70000,
    Lagos: 85000, Nasarawa: 75000, Niger: 90000, Ogun: 82000,
    Ondo: 58000, Osun: 72000, Oyo: 75000, Plateau: 95000,
    Sokoto: 140000, Taraba: 115000, Yobe: 135000, Zamfara: 130000,
};
class InterstateRateError extends Error {
}
exports.InterstateRateError = InterstateRateError;
function seedOnce() {
    return __awaiter(this, void 0, void 0, function* () {
        const marker = yield prisma_1.default.appSettings.findUnique({ where: { key: SEED_MARKER } });
        if (marker)
            return;
        yield prisma_1.default.appSettings.createMany({
            data: [
                ...Object.entries(exports.DEFAULT_INTERSTATE_RATES).map(([state, price]) => ({
                    key: `${exports.INTERSTATE_RATE_PREFIX}${state}`,
                    value: String(price),
                    label: `${state} (per day)`,
                })),
                { key: SEED_MARKER, value: "1", label: "Interstate rates seeded" },
            ],
            skipDuplicates: true,
        });
    });
}
/** Sorted list of destinations with their per-day surcharge. */
function getInterstateRates() {
    return __awaiter(this, void 0, void 0, function* () {
        const cached = yield (0, redis_1.cacheGet)(CACHE_KEY);
        if (cached)
            return cached;
        yield seedOnce();
        const rows = yield prisma_1.default.appSettings.findMany({
            where: { key: { startsWith: exports.INTERSTATE_RATE_PREFIX } },
        });
        const rates = rows
            .map((r) => ({ state: r.key.slice(exports.INTERSTATE_RATE_PREFIX.length), pricePerDay: parseFloat(r.value) }))
            .filter((r) => r.state && Number.isFinite(r.pricePerDay))
            .sort((a, b) => a.state.localeCompare(b.state));
        yield (0, redis_1.cacheSet)(CACHE_KEY, rates, 300);
        return rates;
    });
}
function getInterstateRateMap() {
    return __awaiter(this, void 0, void 0, function* () {
        return Object.fromEntries((yield getInterstateRates()).map((r) => [r.state, r.pricePerDay]));
    });
}
const cleanState = (v) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");
function upsertInterstateRate(stateRaw, priceRaw, adminId) {
    return __awaiter(this, void 0, void 0, function* () {
        const state = cleanState(stateRaw);
        const price = Number(priceRaw);
        if (!state || state.length > 40)
            throw new InterstateRateError("Enter a state name (max 40 characters)");
        if (/^rivers$/i.test(state))
            throw new InterstateRateError("Rivers State trips are intra-state, not interstate");
        if (!Number.isFinite(price) || price < 0)
            throw new InterstateRateError("Enter a valid per-day price");
        yield seedOnce(); // so a first-ever save doesn't get the defaults added on top later
        const key = `${exports.INTERSTATE_RATE_PREFIX}${state}`;
        const row = yield prisma_1.default.appSettings.upsert({
            where: { key },
            update: { value: String(price), updatedBy: adminId },
            create: { key, value: String(price), label: `${state} (per day)`, updatedBy: adminId },
        });
        yield (0, redis_1.cacheDel)(CACHE_KEY);
        return { state, pricePerDay: parseFloat(row.value) };
    });
}
function deleteInterstateRate(stateRaw) {
    return __awaiter(this, void 0, void 0, function* () {
        const state = cleanState(stateRaw);
        yield seedOnce();
        const { count } = yield prisma_1.default.appSettings.deleteMany({ where: { key: `${exports.INTERSTATE_RATE_PREFIX}${state}` } });
        yield (0, redis_1.cacheDel)(CACHE_KEY);
        return count > 0;
    });
}
