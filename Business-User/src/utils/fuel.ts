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

// Multi-day fuel (mirrors resolveMultiDayFuel on the server).
// Intra-state: 2 × litres to the farther of the pick-up / drop-off LGA (there and back).
// Inter-state: admin litres for the journey to the state.
export type MultiDayFuelInput = { pickupLGA?: string | null; dropoffLGA?: string | null; interstateState?: string | null };

export function resolveMultiDayFuel(byKey: Record<string, number>, i: MultiDayFuelInput): FuelQuote {
  const ppl = byKey.fuel_price_per_litre;
  let litres = 0;
  if (i.interstateState) {
    litres = byKey[`fuel_litres_state:${i.interstateState}`] ?? 0;
  } else if (i.pickupLGA && i.dropoffLGA) {
    const a = byKey[`fuel_litres_lga:${i.pickupLGA}`];
    const b = byKey[`fuel_litres_lga:${i.dropoffLGA}`];
    if (a > 0 || b > 0) litres = 2 * Math.max(a > 0 ? a : 0, b > 0 ? b : 0);
  }
  if (!(litres > 0) || !(ppl > 0)) return { litres: null, pricePerLitre: null, amount: 0 };
  litres = Math.round(litres * 10) / 10;
  return { litres, pricePerLitre: ppl, amount: Math.round(litres * ppl) };
}
