// AeroDataBox flight lookups. Sold through API.market (default) or RapidAPI;
// choose with AERODATABOX_PROVIDER and put the key in AERODATABOX_API_KEY.
// Only the flight number and date are sent: never who is travelling.
// A lookup by flight number and date costs 2 API units on API.market.

import { cacheGet, cacheSet } from "../redis";

export class FlightLookupError extends Error {
  constructor(message: string, public code: "NOT_CONFIGURED" | "RATE_LIMITED" | "UNAVAILABLE") {
    super(message);
  }
}

const PROVIDERS = {
  apimarket: {
    base: "https://prod.api.market/api/v1/aedbx/aerodatabox",
    headers: (key: string): Record<string, string> => ({ "x-api-market-key": key }),
  },
  rapidapi: {
    base: "https://aerodatabox.p.rapidapi.com",
    headers: (key: string): Record<string, string> => ({ "X-RapidAPI-Key": key, "X-RapidAPI-Host": "aerodatabox.p.rapidapi.com" }),
  },
} as const;

export const flightTrackingConfigured = () => !!process.env.AERODATABOX_API_KEY?.trim();

const provider = () => {
  const name = (process.env.AERODATABOX_PROVIDER ?? "apimarket").toLowerCase();
  return PROVIDERS[name as keyof typeof PROVIDERS] ?? PROVIDERS.apimarket;
};

type Fetch = (url: string, init: { headers: Record<string, string>; signal: AbortSignal }) => Promise<{
  status: number;
  ok: boolean;
  json: () => Promise<unknown>;
}>;

/**
 * Every leg flown under this flight number on this local date (YYYY-MM-DD).
 * An empty list means the provider doesn't know the flight.
 * `fresh` skips the 10-minute cache (used by the status checks).
 */
export async function fetchFlights(
  number: string,
  dateLocal: string,
  { fresh = false, fetchImpl = fetch as unknown as Fetch }: { fresh?: boolean; fetchImpl?: Fetch } = {},
): Promise<unknown[]> {
  const key = process.env.AERODATABOX_API_KEY?.trim();
  if (!key) throw new FlightLookupError("Flight tracking isn't set up yet.", "NOT_CONFIGURED");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateLocal)) throw new FlightLookupError("Invalid flight date.", "UNAVAILABLE");

  const cacheKey = `flight:${number}:${dateLocal}`;
  if (!fresh) {
    const hit = await cacheGet<unknown[]>(cacheKey).catch(() => null);
    if (hit) return hit;
  }

  const p = provider();
  const url = `${p.base}/flights/number/${encodeURIComponent(number)}/${dateLocal}?withAircraftImage=false&withLocation=false&dateLocalRole=Both`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10_000);
  let res;
  try {
    res = await fetchImpl(url, { headers: { Accept: "application/json", ...p.headers(key) }, signal: ctrl.signal });
  } catch {
    throw new FlightLookupError("The flight service didn't answer. Please try again.", "UNAVAILABLE");
  } finally {
    clearTimeout(timer);
  }

  if (res.status === 204 || res.status === 404) {
    await cacheSet(cacheKey, [], 600).catch(() => {});
    return [];
  }
  if (res.status === 429) throw new FlightLookupError("Too many flight checks right now. Please try again shortly.", "RATE_LIMITED");
  if (res.status === 401 || res.status === 403) {
    console.error(`AeroDataBox refused the API key (HTTP ${res.status}). Check AERODATABOX_API_KEY and AERODATABOX_PROVIDER.`);
    throw new FlightLookupError("Flight tracking isn't available right now.", "NOT_CONFIGURED");
  }
  if (!res.ok) throw new FlightLookupError("The flight service had a problem. Please try again.", "UNAVAILABLE");

  const body = await res.json().catch(() => null);
  const list = Array.isArray(body) ? body : Array.isArray((body as any)?.items) ? (body as any).items : body && typeof body === "object" ? [body] : [];
  await cacheSet(cacheKey, list, 600).catch(() => {});
  return list;
}
