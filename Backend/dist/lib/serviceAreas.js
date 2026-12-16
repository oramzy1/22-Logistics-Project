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
exports.ServiceAreaError = exports.blockedKey = exports.ROUTE_BLOCKED_PREFIX = void 0;
exports.getBlockedAreas = getBlockedAreas;
exports.assertServiceable = assertServiceable;
// Destinations the business doesn't serve yet. Admins switch Rivers LGAs and
// interstate destinations on/off; the pricing for a switched-off place is kept
// so it can be re-enabled later. Stored as AppSettings rows:
//   route_blocked:lga:<LGA>     = "1" (blocked) | "0" (available)
//   route_blocked:state:<State> = "1" | "0"
// They are also served in /admin/public/prices, so the apps can grey them out.
const prisma_1 = __importDefault(require("./prisma"));
const locationFees_1 = require("./locationFees");
exports.ROUTE_BLOCKED_PREFIX = "route_blocked:";
const blockedKey = (kind, name) => `${exports.ROUTE_BLOCKED_PREFIX}${kind}:${name}`;
exports.blockedKey = blockedKey;
class ServiceAreaError extends Error {
}
exports.ServiceAreaError = ServiceAreaError;
function getBlockedAreas() {
    return __awaiter(this, void 0, void 0, function* () {
        const rows = yield prisma_1.default.appSettings.findMany({ where: { key: { startsWith: exports.ROUTE_BLOCKED_PREFIX } } });
        const lgas = new Set();
        const states = new Set();
        for (const r of rows) {
            if (r.value !== "1")
                continue;
            const [, kind, ...rest] = r.key.split(":");
            const name = rest.join(":");
            // The core service area can never be switched off.
            if (kind === "lga" && !locationFees_1.PH_LGAS.includes(name))
                lgas.add(name);
            if (kind === "state")
                states.add(name);
        }
        return { lgas, states };
    });
}
/** Throws ServiceAreaError with a customer-facing message if any place is switched off. */
function assertServiceable(blocked, i) {
    if (i.interstateState && blocked.states.has(i.interstateState))
        throw new ServiceAreaError(`We don't currently operate trips to ${i.interstateState}. Please choose another destination.`);
    for (const lga of [i.pickupLGA, i.dropoffLGA])
        if (lga && blocked.lgas.has(lga))
            throw new ServiceAreaError(`We don't currently operate in ${lga} LGA. Please choose another location.`);
}
