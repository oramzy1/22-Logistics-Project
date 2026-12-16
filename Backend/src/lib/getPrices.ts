import prisma from './prisma';

export async function getPackagePrices(): Promise<Record<string, number>> {
  const settings = await prisma.appSettings.findMany({
    where: { key: { in: ['price_3_hours','price_6_hours','price_10_hours','price_airport','price_multiday', 'price_airport_upgrade_discount'] } }
  });
  const map: Record<string, number> = {};
  for (const s of settings) {
    const labels: Record<string, string> = {
      price_3_hours: '3 Hours',
      price_6_hours: '6 Hours',
      price_10_hours: '10 Hours',
      price_airport: 'Airport Schedule',
      price_multiday: 'Multi-day',
    };
    if (s.key === 'price_airport_upgrade_discount'){
    map['airport_upgrade_discount'] = parseFloat(s.value);
      continue;
    }
    map[labels[s.key]] = parseFloat(s.value);
  }
  return map;
}

export async function getExtensionPrices(): Promise<Record<string, number>> {
  const settings = await prisma.appSettings.findMany({
    where: { key: { in: ['ext_price_1_hour','ext_price_2_hours','ext_price_3_hours'] } }
  });
  const map: Record<string, number> = {};
  for (const s of settings) {
    const labels: Record<string, string> = {
      ext_price_1_hour: '1-Hours',
      ext_price_2_hours: '2-Hours',
      ext_price_3_hours: '3-Hours',
    };
    map[labels[s.key]] = parseFloat(s.value);
  }
  return map;
}

export const AIRPORT_SLUG: Record<string, string> = {
  AIRPORT_PICKUP: "pickup", AIRPORT_DROPOFF: "dropoff", AIRPORT_ROUND_TRIP: "roundtrip",
};
const HOURS_SLUG: Record<string, string> = { "3 Hours": "3_hours", "6 Hours": "6_hours", "10 Hours": "10_hours" };

export const getAirportPrices = async (): Promise<Record<string, number>> => {
  const keys = Object.values(AIRPORT_SLUG).map((s) => `price_airport_${s}`);
  const rows = await prisma.appSettings.findMany({ where: { key: { in: [...keys, "price_airport"] } } });
  const byKey = Object.fromEntries(rows.map((r) => [r.key, parseFloat(r.value) || 0]));
  return Object.fromEntries(
    Object.entries(AIRPORT_SLUG).map(([svc, slug]) => [svc, byKey[`price_airport_${slug}`] || byKey["price_airport"] || 0]),
  );
};

// ── FUEL ──────────────────────────────────────────────────────
// Admin sets the prevailing pump price (fuel_price_per_litre) and a fixed litre
// allocation per trip type (fuel_litres_<slug>). Fuel charge = litres × price,
// so only the value moves with the pump price. If a trip type has no litre
// allocation yet, the older fixed amount (price_fuel_<slug>) is used.
export const FUEL_PRICE_PER_LITRE_KEY = "fuel_price_per_litre";
export const FUEL_TRIP_SLUGS: Record<string, string> = {
  "3 Hours": "3_hours", "6 Hours": "6_hours", "10 Hours": "10_hours",
  AIRPORT_PICKUP: "airport_pickup", AIRPORT_DROPOFF: "airport_dropoff", AIRPORT_ROUND_TRIP: "airport_roundtrip",
};

export type FuelQuote = { litres: number | null; pricePerLitre: number | null; amount: number };

export function resolveFuelQuote(byKey: Record<string, number>, slug: string): FuelQuote {
  const litres = byKey[`fuel_litres_${slug}`];
  const ppl = byKey[FUEL_PRICE_PER_LITRE_KEY];
  if (litres > 0 && ppl > 0) return { litres, pricePerLitre: ppl, amount: Math.round(litres * ppl) };
  const legacy = slug.startsWith("airport_")
    ? byKey[`price_fuel_${slug}`] ?? byKey["price_fuel_airport"]
    : byKey[`price_fuel_${slug}`];
  return { litres: null, pricePerLitre: null, amount: Number.isFinite(legacy) ? legacy : 0 };
}

// ── Multi-day fuel ──
export const FUEL_LGA_PREFIX = "fuel_litres_lga:";
export const FUEL_STATE_PREFIX = "fuel_litres_state:";
export const FUEL_PER_DAY_KEY = "fuel_litres_per_day";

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

/** All numeric fuel settings, by key. */
export const getFuelSettings = async (): Promise<Record<string, number>> => {
  const rows = await prisma.appSettings.findMany({
    where: { OR: [{ key: { startsWith: "fuel_" } }, { key: { startsWith: "price_fuel_" } }] },
  });
  const byKey: Record<string, number> = {};
  for (const r of rows) {
    const n = parseFloat(r.value);
    if (Number.isFinite(n)) byKey[r.key] = n;
  }
  return byKey;
};

/** Fuel quote for every trip type, keyed by package type / airport service. */
export const getFuelQuotes = async (): Promise<Record<string, FuelQuote>> => {
  const byKey = await getFuelSettings();
  return Object.fromEntries(Object.entries(FUEL_TRIP_SLUGS).map(([trip, slug]) => [trip, resolveFuelQuote(byKey, slug)]));
};

const amounts = (q: Record<string, FuelQuote>, trips: string[]) =>
  Object.fromEntries(trips.map((t) => [t, q[t]?.amount ?? 0]));

export const getFuelPrices = async (): Promise<Record<string, number>> =>
  amounts(await getFuelQuotes(), ["3 Hours", "6 Hours", "10 Hours"]);

export const getAirportFuelPrices = async (): Promise<Record<string, number>> =>
  amounts(await getFuelQuotes(), Object.keys(AIRPORT_SLUG));

export const getUpgradePrice = async (service: string, fromPackage: string) => {
  const slug = AIRPORT_SLUG[service], h = HOURS_SLUG[fromPackage];
  if (!slug || !h) return 0;
  const s = await prisma.appSettings.findUnique({ where: { key: `price_upgrade_${slug}_${h}` } });
  return s ? parseFloat(s.value) || 0 : 0;
};

export const getCustomExtraPrice = async () => {
  const s = await prisma.appSettings.findUnique({ where: { key: "price_custom_extra" } });
  return s ? parseFloat(s.value) || 2000 : 2000;
};