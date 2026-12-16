"use strict";
// Server-authoritative location surcharges (interstate trips, pickups/drop-offs
// outside the Port Harcourt service LGAs). Interstate rates are per day and
// managed by admins (lib/interstateRates.ts); the LGA table is mirrored in
// Business-User/src/utils/nigeriaLocations.ts and kept in sync by a unit test.
// The server never trusts a client-supplied total.
Object.defineProperty(exports, "__esModule", { value: true });
exports.LocationFeeError = exports.OUT_OF_LGA_FEE = exports.RIVERS_LGAS = exports.PH_LGAS = void 0;
exports.parseLegacyLocationNotes = parseLegacyLocationNotes;
exports.computeLocationFees = computeLocationFees;
exports.PH_LGAS = ["Port Harcourt", "Obio/Akpor"];
exports.RIVERS_LGAS = [
    "Port Harcourt", "Obio/Akpor",
    "Abua/Odual", "Ahoada East", "Ahoada West", "Akuku-Toru",
    "Andoni", "Asari-Toru", "Bonny", "Degema", "Eleme", "Emohua",
    "Etche", "Gokana", "Ikwerre", "Khana",
    "Ogba/Egbema/Ndoni", "Ogu/Bolo", "Okrika", "Omuma",
    "Opobo/Nkoro", "Oyigbo", "Tai",
];
exports.OUT_OF_LGA_FEE = 3000;
class LocationFeeError extends Error {
}
exports.LocationFeeError = LocationFeeError;
/**
 * Older app builds don't send structured fields but always write the same note
 * format: "Interstate: Lagos | Pickup outside PH (Eleme LGA) | Dropoff outside PH (Bonny LGA)".
 */
function parseLegacyLocationNotes(notes) {
    var _a, _b, _c;
    if (!notes)
        return {};
    const interstate = (_a = /Interstate:\s*([^|]+?)\s*(?:\||$)/.exec(notes)) === null || _a === void 0 ? void 0 : _a[1];
    const pickup = (_b = /Pickup outside PH \(([^)]+?) LGA\)/.exec(notes)) === null || _b === void 0 ? void 0 : _b[1];
    const dropoff = (_c = /Dropoff outside PH \(([^)]+?) LGA\)/.exec(notes)) === null || _c === void 0 ? void 0 : _c[1];
    return { interstateState: interstate, pickupLGA: pickup, dropoffLGA: dropoff };
}
const clean = (v) => (typeof v === "string" && v.trim() ? v.trim() : null);
/**
 * @param rates  per-day interstate surcharge by state (from getInterstateRateMap)
 * @param days   number of days the interstate surcharge applies to (multi-day count, else 1)
 */
function computeLocationFees(input, rates, days = 1) {
    const interstateState = clean(input.interstateState);
    const pickupLGA = clean(input.pickupLGA);
    // With an interstate destination the drop-off is outside Rivers, so no LGA fee applies to it.
    const dropoffLGA = interstateState ? null : clean(input.dropoffLGA);
    let interstateRatePerDay = 0;
    if (interstateState) {
        if (!Object.prototype.hasOwnProperty.call(rates, interstateState))
            throw new LocationFeeError(`Unsupported interstate destination: ${interstateState}`);
        interstateRatePerDay = rates[interstateState];
    }
    const interstateDays = interstateState ? Math.max(1, Math.floor(days) || 1) : 0;
    const interstateFee = interstateRatePerDay * interstateDays;
    for (const lga of [pickupLGA, dropoffLGA]) {
        if (lga && !exports.RIVERS_LGAS.includes(lga))
            throw new LocationFeeError(`Unknown LGA: ${lga}`);
    }
    const pickupOutside = !!pickupLGA && !exports.PH_LGAS.includes(pickupLGA);
    const dropoffOutside = !!dropoffLGA && !exports.PH_LGAS.includes(dropoffLGA);
    const outOfLGAFee = (pickupOutside ? exports.OUT_OF_LGA_FEE : 0) + (dropoffOutside ? exports.OUT_OF_LGA_FEE : 0);
    return {
        interstateState,
        pickupLGA,
        dropoffLGA,
        interstateRatePerDay,
        interstateDays,
        interstateFee,
        pickupOutside: pickupOutside ? pickupLGA : null,
        dropoffOutside: dropoffOutside ? dropoffLGA : null,
        outOfLGAFee,
        total: interstateFee + outOfLGAFee,
        outsidePH: !!interstateState || pickupOutside || dropoffOutside,
    };
}
