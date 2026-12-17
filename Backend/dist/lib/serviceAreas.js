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
exports.ServiceAreaError = exports.areaKey = exports.isServiceAreaSettingKey = exports.DEFAULT_BLOCK_REASON = exports.HOME_STATE = exports.ROUTE_BLOCKED_PREFIX = void 0;
exports.getBlockedAreas = getBlockedAreas;
exports.getServiceAreas = getServiceAreas;
exports.setAreaBlocked = setAreaBlocked;
exports.clearServiceAreaCache = clearServiceAreaCache;
exports.assertServiceable = assertServiceable;
// Places the business doesn't serve (route not plied yet, or temporarily unsafe).
// Admins block a whole state or individual LGAs, with a reason customers see.
// Stored as AppSettings rows, value = reason ("" = default reason):
//   route_blocked:<State>          whole state (never "Rivers")
//   route_blocked:<State>|<LGA>    one LGA (Port Harcourt / Obio-Akpor can't be blocked)
// Unblocking deletes the row. Prices and fuel litres are untouched, so a place
// can be re-opened at any time.
const prisma_1 = __importDefault(require("./prisma"));
const locationFees_1 = require("./locationFees");
const nigeriaLgas_1 = require("./nigeriaLgas");
const redis_1 = require("./redis");
exports.ROUTE_BLOCKED_PREFIX = "route_blocked:";
exports.HOME_STATE = "Rivers";
exports.DEFAULT_BLOCK_REASON = "We don't currently operate in this area.";
const CACHE_KEY = "public:service_areas";
const isServiceAreaSettingKey = (key) => key.startsWith(exports.ROUTE_BLOCKED_PREFIX);
exports.isServiceAreaSettingKey = isServiceAreaSettingKey;
const areaKey = (state, lga) => `${exports.ROUTE_BLOCKED_PREFIX}${state}${lga ? `|${lga}` : ""}`;
exports.areaKey = areaKey;
class ServiceAreaError extends Error {
}
exports.ServiceAreaError = ServiceAreaError;
const reasonOf = (v) => v.trim() || exports.DEFAULT_BLOCK_REASON;
function getBlockedAreas() {
    return __awaiter(this, void 0, void 0, function* () {
        const rows = yield prisma_1.default.appSettings.findMany({ where: { key: { startsWith: exports.ROUTE_BLOCKED_PREFIX } } });
        const states = new Map();
        const lgas = new Map();
        for (const r of rows) {
            const rest = r.key.slice(exports.ROUTE_BLOCKED_PREFIX.length);
            const [state, lga] = rest.split("|");
            if (!state)
                continue;
            if (lga) {
                if (state === exports.HOME_STATE && locationFees_1.PH_LGAS.includes(lga))
                    continue; // core area is always open
                lgas.set(`${state}|${lga}`, reasonOf(r.value));
            }
            else if (state !== exports.HOME_STATE) {
                states.set(state, reasonOf(r.value));
            }
        }
        return { states, lgas };
    });
}
/** Rivers first, then the admin's interstate destinations (with their LGAs if known). */
function getServiceAreas(interstateStates_1) {
    return __awaiter(this, arguments, void 0, function* (interstateStates, opts = {}) {
        if (!opts.fresh) {
            const cached = yield (0, redis_1.cacheGet)(CACHE_KEY);
            if (cached)
                return cached;
        }
        const blocked = yield getBlockedAreas();
        const names = [exports.HOME_STATE, ...interstateStates.filter((s) => s !== exports.HOME_STATE)];
        const payload = {
            states: names.map((name) => {
                var _a;
                return ({
                    name,
                    blockedReason: (_a = blocked.states.get(name)) !== null && _a !== void 0 ? _a : null,
                    lgas: (0, nigeriaLgas_1.lgasForState)(name).map((lga) => {
                        var _a;
                        const locked = name === exports.HOME_STATE && locationFees_1.PH_LGAS.includes(lga);
                        return Object.assign({ name: lga, blockedReason: locked ? null : (_a = blocked.lgas.get(`${name}|${lga}`)) !== null && _a !== void 0 ? _a : null }, (locked ? { locked: true } : {}));
                    }),
                });
            }),
        };
        yield (0, redis_1.cacheSet)(CACHE_KEY, payload, 300);
        return payload;
    });
}
function setAreaBlocked(input, knownStates, adminId) {
    return __awaiter(this, void 0, void 0, function* () {
        const state = typeof input.state === "string" ? input.state.trim() : "";
        const lga = typeof input.lga === "string" && input.lga.trim() ? input.lga.trim() : null;
        const reason = typeof input.reason === "string" ? input.reason.trim().slice(0, 200) : "";
        if (!state || !(state in nigeriaLgas_1.NIGERIA_LGAS || knownStates.includes(state)))
            throw new ServiceAreaError("Unknown state");
        if (lga && !(0, nigeriaLgas_1.lgasForState)(state).includes(lga))
            throw new ServiceAreaError(`Unknown LGA for ${state}`);
        if (!lga && state === exports.HOME_STATE)
            throw new ServiceAreaError("Rivers State can't be blocked as a whole; block its LGAs instead");
        if (lga && state === exports.HOME_STATE && locationFees_1.PH_LGAS.includes(lga))
            throw new ServiceAreaError(`${lga} is part of the core service area and can't be blocked`);
        const key = (0, exports.areaKey)(state, lga);
        if (input.blocked === true) {
            yield prisma_1.default.appSettings.upsert({
                where: { key },
                update: { value: reason, updatedBy: adminId },
                create: { key, value: reason, label: `Blocked: ${lga ? `${lga}, ` : ""}${state}`, updatedBy: adminId },
            });
        }
        else {
            yield prisma_1.default.appSettings.deleteMany({ where: { key } });
        }
        yield (0, redis_1.cacheDel)(CACHE_KEY);
        return { state, lga, blocked: input.blocked === true, reason: input.blocked === true ? reasonOf(reason) : null };
    });
}
function clearServiceAreaCache() {
    return __awaiter(this, void 0, void 0, function* () {
        yield (0, redis_1.cacheDel)(CACHE_KEY);
    });
}
/**
 * Throws ServiceAreaError (customer-facing message) if the trip touches a
 * blocked place. pickup/dropoff LGAs are Rivers LGAs; interstateLGA belongs
 * to interstateState.
 */
function assertServiceable(blocked, i) {
    var _a;
    for (const lga of [i.pickupLGA, i.dropoffLGA]) {
        const reason = lga ? blocked.lgas.get(`${exports.HOME_STATE}|${lga}`) : undefined;
        if (reason)
            throw new ServiceAreaError(`${lga} is not available: ${reason}`);
    }
    const state = i.interstateState;
    if (!state)
        return;
    const stateReason = blocked.states.get(state);
    if (stateReason)
        throw new ServiceAreaError(`${state} is not available: ${stateReason}`);
    const known = (0, nigeriaLgas_1.lgasForState)(state);
    const lga = ((_a = i.interstateLGA) === null || _a === void 0 ? void 0 : _a.trim()) || null;
    if (lga) {
        if (known.length && !known.includes(lga))
            throw new ServiceAreaError(`Unknown destination area ${lga} in ${state}`);
        const reason = blocked.lgas.get(`${state}|${lga}`);
        if (reason)
            throw new ServiceAreaError(`${lga}, ${state} is not available: ${reason}`);
    }
    else if ([...blocked.lgas.keys()].some((k) => k.startsWith(`${state}|`))) {
        // Older app builds can't choose an area; parts of this state are closed.
        throw new ServiceAreaError(`Some areas of ${state} are currently unavailable. Please update the app and choose your destination area.`);
    }
}
