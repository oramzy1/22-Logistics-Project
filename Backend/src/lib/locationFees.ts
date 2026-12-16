// Server-authoritative location surcharges (interstate trips, pickups/drop-offs
// outside the Port Harcourt service LGAs). Interstate rates are per day and
// managed by admins (lib/interstateRates.ts); the LGA table is mirrored in
// Business-User/src/utils/nigeriaLocations.ts and kept in sync by a unit test.
// The server never trusts a client-supplied total.

export const PH_LGAS = ["Port Harcourt", "Obio/Akpor"];

export const RIVERS_LGAS = [
  "Port Harcourt", "Obio/Akpor",
  "Abua/Odual", "Ahoada East", "Ahoada West", "Akuku-Toru",
  "Andoni", "Asari-Toru", "Bonny", "Degema", "Eleme", "Emohua",
  "Etche", "Gokana", "Ikwerre", "Khana",
  "Ogba/Egbema/Ndoni", "Ogu/Bolo", "Okrika", "Omuma",
  "Opobo/Nkoro", "Oyigbo", "Tai",
];

export const OUT_OF_LGA_FEE = 3000;

export class LocationFeeError extends Error {}

export type LocationInput = {
  pickupLGA?: string | null;
  dropoffLGA?: string | null;
  interstateState?: string | null;
};

/**
 * Older app builds don't send structured fields but always write the same note
 * format: "Interstate: Lagos | Pickup outside PH (Eleme LGA) | Dropoff outside PH (Bonny LGA)".
 */
export function parseLegacyLocationNotes(notes?: string | null): LocationInput {
  if (!notes) return {};
  const interstate = /Interstate:\s*([^|]+?)\s*(?:\||$)/.exec(notes)?.[1];
  const pickup = /Pickup outside PH \(([^)]+?) LGA\)/.exec(notes)?.[1];
  const dropoff = /Dropoff outside PH \(([^)]+?) LGA\)/.exec(notes)?.[1];
  return { interstateState: interstate, pickupLGA: pickup, dropoffLGA: dropoff };
}

const clean = (v?: string | null) => (typeof v === "string" && v.trim() ? v.trim() : null);

/**
 * @param rates  per-day interstate surcharge by state (from getInterstateRateMap)
 * @param days   number of days the interstate surcharge applies to (multi-day count, else 1)
 */
export function computeLocationFees(input: LocationInput, rates: Record<string, number>, days = 1) {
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
    if (lga && !RIVERS_LGAS.includes(lga)) throw new LocationFeeError(`Unknown LGA: ${lga}`);
  }
  const pickupOutside = !!pickupLGA && !PH_LGAS.includes(pickupLGA);
  const dropoffOutside = !!dropoffLGA && !PH_LGAS.includes(dropoffLGA);
  const outOfLGAFee = (pickupOutside ? OUT_OF_LGA_FEE : 0) + (dropoffOutside ? OUT_OF_LGA_FEE : 0);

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
