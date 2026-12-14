// Interstate destinations and their per-day surcharge, managed from the admin
// dashboard. Stored as AppSettings rows ("interstate_rate:<State>") so no schema
// migration is needed. The first read seeds the 36 states + FCT once; after
// that, admins can edit, add and remove states freely (a removed state is
// not re-seeded because the seed marker stays).
import prisma from "./prisma";
import { cacheDel, cacheGet, cacheSet } from "./redis";

export const INTERSTATE_RATE_PREFIX = "interstate_rate:";
const SEED_MARKER = "interstate_rates_seeded";
const CACHE_KEY = "public:interstate_rates";

export const isInterstateSettingKey = (key: string) =>
  key.startsWith(INTERSTATE_RATE_PREFIX) || key === SEED_MARKER;

// Initial per-day rates (previous one-off prices by road distance from PH).
export const DEFAULT_INTERSTATE_RATES: Record<string, number> = {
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

export type InterstateRate = { state: string; pricePerDay: number };

export class InterstateRateError extends Error {}

async function seedOnce() {
  const marker = await prisma.appSettings.findUnique({ where: { key: SEED_MARKER } });
  if (marker) return;
  await prisma.appSettings.createMany({
    data: [
      ...Object.entries(DEFAULT_INTERSTATE_RATES).map(([state, price]) => ({
        key: `${INTERSTATE_RATE_PREFIX}${state}`,
        value: String(price),
        label: `${state} (per day)`,
      })),
      { key: SEED_MARKER, value: "1", label: "Interstate rates seeded" },
    ],
    skipDuplicates: true,
  });
}

/** Sorted list of destinations with their per-day surcharge. */
export async function getInterstateRates(): Promise<InterstateRate[]> {
  const cached = await cacheGet<InterstateRate[]>(CACHE_KEY);
  if (cached) return cached;
  await seedOnce();
  const rows = await prisma.appSettings.findMany({
    where: { key: { startsWith: INTERSTATE_RATE_PREFIX } },
  });
  const rates = rows
    .map((r) => ({ state: r.key.slice(INTERSTATE_RATE_PREFIX.length), pricePerDay: parseFloat(r.value) }))
    .filter((r) => r.state && Number.isFinite(r.pricePerDay))
    .sort((a, b) => a.state.localeCompare(b.state));
  await cacheSet(CACHE_KEY, rates, 300);
  return rates;
}

export async function getInterstateRateMap(): Promise<Record<string, number>> {
  return Object.fromEntries((await getInterstateRates()).map((r) => [r.state, r.pricePerDay]));
}

const cleanState = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "");

export async function upsertInterstateRate(stateRaw: unknown, priceRaw: unknown, adminId: string) {
  const state = cleanState(stateRaw);
  const price = Number(priceRaw);
  if (!state || state.length > 40) throw new InterstateRateError("Enter a state name (max 40 characters)");
  if (/^rivers$/i.test(state)) throw new InterstateRateError("Rivers State trips are intra-state, not interstate");
  if (!Number.isFinite(price) || price < 0) throw new InterstateRateError("Enter a valid per-day price");
  await seedOnce(); // so a first-ever save doesn't get the defaults added on top later
  const key = `${INTERSTATE_RATE_PREFIX}${state}`;
  const row = await prisma.appSettings.upsert({
    where: { key },
    update: { value: String(price), updatedBy: adminId },
    create: { key, value: String(price), label: `${state} (per day)`, updatedBy: adminId },
  });
  await cacheDel(CACHE_KEY);
  return { state, pricePerDay: parseFloat(row.value) };
}

export async function deleteInterstateRate(stateRaw: unknown) {
  const state = cleanState(stateRaw);
  await seedOnce();
  const { count } = await prisma.appSettings.deleteMany({ where: { key: `${INTERSTATE_RATE_PREFIX}${state}` } });
  await cacheDel(CACHE_KEY);
  return count > 0;
}
