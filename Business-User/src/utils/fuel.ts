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
