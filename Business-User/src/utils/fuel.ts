// Mirrors Backend/src/lib/getPrices.ts resolveFuelQuote (a unit test keeps them in sync).
// Fuel = admin litre allocation for the trip type × prevailing price per litre;
// falls back to the older fixed amount when no litres are set.
export type FuelQuote = { litres: number | null; pricePerLitre: number | null; amount: number };

export function resolveFuelQuote(byKey: Record<string, number>, slug: string): FuelQuote {
  const litres = byKey[`fuel_litres_${slug}`];
  const ppl = byKey.fuel_price_per_litre;
  if (litres > 0 && ppl > 0) return { litres, pricePerLitre: ppl, amount: Math.round(litres * ppl) };
  const legacy = slug.startsWith("airport_")
    ? byKey[`price_fuel_${slug}`] ?? byKey.price_fuel_airport
    : byKey[`price_fuel_${slug}`];
  return { litres: null, pricePerLitre: null, amount: Number.isFinite(legacy) ? legacy : 0 };
}

// Multi-day fuel (mirrors resolveMultiDayFuel on the server; a unit test keeps them in sync).
export type MultiDayFuelInput = {
  pickupLGA?: string | null;
  dropoffLGA?: string | null;
  interstateState?: string | null;
  /** Number of days hired (multi-day count). */
  days?: number;
  /** One-way drop-off: no hire time at the destination, so no daily allowance. */
  oneWay?: boolean;
};

export type MultiDayFuelQuote = FuelQuote & {
  /** Admin one-way litres (base -> destination). */
  oneWayLitres: number;
  /** 2 x one-way: the drive there and the vehicle's return to base. */
  journeyLitres: number;
  /** Daily driving allowance x days (0 for one-way drop-offs). */
  dailyLitres: number;
  days: number;
};

// Admin enters ONE-WAY litres everywhere (base -> LGA, base -> state). The
// system adds the return (x2) and a daily driving allowance per hired day:
//   litres = 2 x one-way + (fuel_litres_per_day x days, unless one-way drop-off)
export function resolveMultiDayFuel(byKey: Record<string, number>, i: MultiDayFuelInput): MultiDayFuelQuote {
  const ppl = byKey.fuel_price_per_litre;
  const days = Math.max(1, Math.floor(Number(i.days) || 1));
  const pos = (n: number | undefined) => (typeof n === "number" && n > 0 ? n : 0);
  let oneWayLitres = 0;
  if (i.interstateState) {
    oneWayLitres = pos(byKey[`fuel_litres_state:${i.interstateState}`]);
  } else if (i.pickupLGA && i.dropoffLGA) {
    oneWayLitres = Math.max(pos(byKey[`fuel_litres_lga:${i.pickupLGA}`]), pos(byKey[`fuel_litres_lga:${i.dropoffLGA}`]));
  }
  const journeyLitres = 2 * oneWayLitres;
  const dailyLitres = i.oneWay ? 0 : pos(byKey.fuel_litres_per_day) * days;
  const none = { litres: null, pricePerLitre: null, amount: 0, oneWayLitres, journeyLitres, dailyLitres, days };
  // No route allocation, or no pump price: fuel can't be priced for this trip.
  if (!(oneWayLitres > 0) || !(ppl > 0)) return none;
  const litres = Math.round((journeyLitres + dailyLitres) * 10) / 10;
  return { litres, pricePerLitre: ppl, amount: Math.round(litres * ppl), oneWayLitres, journeyLitres, dailyLitres, days };
}


/** Human-readable working, e.g. "30 L each way × 2 + 10 L/day × 3 days = 90 L × ₦1,000/L". */
export function describeMultiDayFuel(q: MultiDayFuelQuote): string {
  if (!q.litres || !q.pricePerLitre) return "";
  const n = (v: number) => Number(v.toFixed(1)).toLocaleString("en-NG");
  const parts = [`${n(q.oneWayLitres)} L each way × 2`];
  if (q.dailyLitres > 0) parts.push(`${n(q.dailyLitres / q.days)} L/day × ${q.days} day${q.days > 1 ? "s" : ""}`);
  return `${parts.join(" + ")} = ${n(q.litres)} L × ₦${q.pricePerLitre.toLocaleString("en-NG")}/L`;
}
