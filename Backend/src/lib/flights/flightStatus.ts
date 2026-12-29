// Flight status: turning AeroDataBox answers into one short list of states,
// deciding when to check a flight again, what time to suggest for the pick-up,
// and which changes are worth telling people about. Pure functions only, so
// they can be unit tested without the API (see tests/unit/flights.test.ts).
//
// AeroDataBox has used two time formats: objects like
//   scheduledTime: { utc: "2026-12-25 13:20Z", local: "2026-12-25 14:20+01:00" }
// and older flat fields like scheduledTimeUtc / actualTimeUtc. Both are read.

import { SERVED_IATA } from "../airports";

export type FlightState = "SCHEDULED" | "DELAYED" | "DEPARTED" | "LANDED" | "CANCELLED" | "DIVERTED" | "UNKNOWN";
export type FlightDirection = "ARRIVAL" | "DEPARTURE";

export type FlightSnapshot = {
  number: string;
  airline: string | null;
  direction: FlightDirection;
  /** The airport at the other end of the flight. */
  otherAirport: { iata: string | null; name: string | null; countryCode: string | null } | null;
  route: string;
  /** Scheduled landing (ARRIVAL) or take-off (DEPARTURE) at Port Harcourt. */
  scheduledAt: Date | null;
  /** Latest estimate or actual time for the same event. */
  estimatedAt: Date | null;
  terminal: string | null;
  state: FlightState;
  rawStatus: string;
  international: boolean;
};

const MIN = 60_000;
const H = 60 * MIN;
/** A flight this much later than scheduled counts as delayed. */
export const DELAY_THRESHOLD_MIN = 15;

// ── Flight numbers ─────────────────────────────────────────────
/** "p4-7191" -> "P47191"; null when it can't be a flight number. */
export function normalizeFlightNumber(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const s = input.toUpperCase().replace(/[\s\-_.]/g, "");
  // Airline code (2 characters, IATA, or 3 letters, ICAO), 1-4 digits, optional suffix letter.
  if (!/^(?:[A-Z]{3}|[A-Z0-9]{2})\d{1,4}[A-Z]?$/.test(s)) return null;
  if (/^\d{2}/.test(s)) return null; // an airline code isn't two digits
  return s;
}

/** "P47191" -> "P4 7191", "APK7191" -> "APK 7191" */
export function displayFlightNumber(n: string): string {
  const code = /^[A-Z]{3}\d/.test(n) ? n.slice(0, 3) : n.slice(0, 2);
  return `${code} ${n.slice(code.length)}`;
}

// ── Reading the API answer ─────────────────────────────────────
type Obj = Record<string, any>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object";

/** "2026-12-25 13:20Z", "2026-12-25T13:20:00+01:00", { utc, local } -> Date */
export function parseTime(v: unknown): Date | null {
  if (isObj(v)) return parseTime(v.utc ?? v.local);
  if (typeof v !== "string" || !v.trim()) return null;
  const d = new Date(v.trim().replace(" ", "T"));
  return Number.isNaN(d.getTime()) ? null : d;
}

function movementTimes(m: Obj | undefined) {
  if (!m) return { scheduled: null, estimate: null };
  const scheduled = parseTime(m.scheduledTime) ?? parseTime(m.scheduledTimeUtc) ?? parseTime(m.scheduledTimeLocal);
  const estimate =
    parseTime(m.runwayTime) ?? parseTime(m.actualTimeUtc) ?? parseTime(m.runwayTimeUtc) ??
    parseTime(m.revisedTime) ?? parseTime(m.revisedTimeUtc) ??
    parseTime(m.predictedTime) ?? parseTime(m.predictedTimeUtc) ?? null;
  return { scheduled, estimate };
}

const iataOf = (m: Obj | undefined): string | null =>
  typeof m?.airport?.iata === "string" ? m.airport.iata.toUpperCase() : null;

const place = (m: Obj | undefined) => {
  const a = m?.airport;
  if (!isObj(a)) return null;
  return {
    iata: typeof a.iata === "string" ? a.iata.toUpperCase() : null,
    name: (a.municipalityName ?? a.shortName ?? a.name ?? null) as string | null,
    countryCode: typeof a.countryCode === "string" ? a.countryCode.toUpperCase() : null,
  };
};

const label = (p: ReturnType<typeof place>) => (p ? `${p.name ?? p.iata ?? "?"}${p.iata ? ` (${p.iata})` : ""}` : "?");

/** Our state from the provider's status and the times. */
export function deriveState(rawStatus: string, scheduled: Date | null, estimate: Date | null, direction: FlightDirection): FlightState {
  const s = rawStatus.toLowerCase().replace(/[^a-z]/g, "");
  if (s.startsWith("cancel")) return "CANCELLED";
  if (s === "diverted") return "DIVERTED";
  if (s === "arrived" || s === "landed") return "LANDED";
  if (s === "departed" || s === "enroute" || s === "approaching") return "DEPARTED";
  if (s === "delayed") return "DELAYED";
  if (scheduled && estimate && estimate.getTime() - scheduled.getTime() >= DELAY_THRESHOLD_MIN * MIN) return "DELAYED";
  if (["expected", "checkin", "boarding", "gateclosed", "scheduled"].includes(s)) return "SCHEDULED";
  // "Unknown" is normal for flights the provider only knows from the timetable.
  return scheduled ? "SCHEDULED" : "UNKNOWN";
}

/**
 * Picks the leg that lands at or leaves from Port Harcourt (a flight number can
 * have several legs) and summarises it. `prefer` breaks ties, e.g. an airport
 * pick-up wants the arriving leg. Null when no leg touches Port Harcourt.
 */
export function toSnapshot(list: unknown[], opts: { prefer?: FlightDirection; internationalTerminal?: boolean } = {}): FlightSnapshot | null {
  const legs = list.filter(isObj).flatMap((f) => {
    const found: { f: Obj; direction: FlightDirection }[] = [];
    if (SERVED_IATA.includes(iataOf(f.arrival) ?? "")) found.push({ f, direction: "ARRIVAL" });
    if (SERVED_IATA.includes(iataOf(f.departure) ?? "")) found.push({ f, direction: "DEPARTURE" });
    return found;
  });
  if (!legs.length) return null;
  // The operating carrier's record first, then the preferred direction.
  legs.sort((a, b) =>
    Number(b.direction === opts.prefer) - Number(a.direction === opts.prefer) ||
    Number(a.f.codeshareStatus === "IsCodeshared") - Number(b.f.codeshareStatus === "IsCodeshared"),
  );
  const { f, direction } = legs[0];
  const here = direction === "ARRIVAL" ? f.arrival : f.departure;
  const there = direction === "ARRIVAL" ? f.departure : f.arrival;
  const { scheduled, estimate } = movementTimes(here);
  const rawStatus = typeof f.status === "string" ? f.status : "Unknown";
  const other = place(there);
  const from = direction === "ARRIVAL" ? other : place(here);
  const to = direction === "ARRIVAL" ? place(here) : other;
  return {
    number: normalizeFlightNumber(f.number) ?? String(f.number ?? ""),
    airline: (isObj(f.airline) && typeof f.airline.name === "string" ? f.airline.name : null),
    direction,
    otherAirport: other,
    route: `${label(from)} → ${label(to)}`,
    scheduledAt: scheduled,
    estimatedAt: estimate,
    terminal: typeof here?.terminal === "string" ? here.terminal : null,
    state: deriveState(rawStatus, scheduled, estimate, direction),
    rawStatus,
    international: !!opts.internationalTerminal || (!!other?.countryCode && other.countryCode !== "NG"),
  };
}

// ── Times ──────────────────────────────────────────────────────
/** When the flight lands / takes off, as best we know. */
export const eventTime = (s: Pick<FlightSnapshot, "estimatedAt" | "scheduledAt">) => s.estimatedAt ?? s.scheduledAt;

/** Minutes late (negative = early); 0 without both times. */
export function delayMinutes(s: Pick<FlightSnapshot, "estimatedAt" | "scheduledAt">) {
  if (!s.estimatedAt || !s.scheduledAt) return 0;
  return Math.round((s.estimatedAt.getTime() - s.scheduledAt.getTime()) / MIN);
}

/** Time after landing before the customer is out: bags, and customs on international flights. */
export const arrivalBufferMin = (international: boolean) => (international ? 60 : 30);
/**
 * How long before take-off a drop-off should collect the customer: airlines
 * ask for 2 hours (domestic) or 3 hours (international) at the airport, plus
 * about an hour's drive to Omagwa.
 */
export const departureLeadMin = (international: boolean) => (international ? 4 * 60 : 3 * 60);

const roundUp5 = (ms: number) => Math.ceil(ms / (5 * MIN)) * 5 * MIN;
const roundDown5 = (ms: number) => Math.floor(ms / (5 * MIN)) * 5 * MIN;

/** The pick-up time to suggest for this flight. */
export function suggestedPickup(s: FlightSnapshot): Date | null {
  if (s.direction === "ARRIVAL") {
    const t = eventTime(s);
    return t ? new Date(roundUp5(t.getTime() + arrivalBufferMin(s.international) * MIN)) : null;
  }
  return s.scheduledAt ? new Date(roundDown5(s.scheduledAt.getTime() - departureLeadMin(s.international) * MIN)) : null;
}

/** States after which there is nothing more to learn. */
export function isFinal(state: FlightState, direction: FlightDirection) {
  if (state === "CANCELLED" || state === "DIVERTED" || state === "LANDED") return true;
  return direction === "DEPARTURE" && state === "DEPARTED";
}

/**
 * When to ask the provider again. Few checks far ahead, every 15 minutes in
 * the last 3 hours, then stop. Null = stop checking.
 */
export function nextCheckAt(s: Pick<FlightSnapshot, "state" | "direction" | "estimatedAt" | "scheduledAt">, now = Date.now()): Date | null {
  if (isFinal(s.state, s.direction)) return null;
  const t = eventTime(s)?.getTime();
  if (t == null) return new Date(now + 6 * H);
  const left = t - now;
  if (s.direction === "ARRIVAL" && s.state === "DEPARTED") return new Date(now + 15 * MIN);
  if (left > 30 * H) return new Date(t - 24 * H);
  if (left > 8 * H) return new Date(now + 3 * H);
  if (left > 3 * H) return new Date(now + H);
  if (left > -H) return new Date(now + 15 * MIN);
  if (left > -6 * H) return new Date(now + 30 * MIN); // late data: keep looking for a while
  return null;
}

// ── What changed ───────────────────────────────────────────────
export type FlightChange = "CANCELLED" | "DIVERTED" | "DELAYED" | "TIME_CHANGED" | "BACK_ON_TIME" | "DEPARTED" | "LANDED";

/**
 * The change worth telling people about between the last check and this one,
 * or null. `prev` is null on the first check.
 */
export function describeChange(
  prev: { state: FlightState | null; estimatedAt: Date | null } | null,
  next: Pick<FlightSnapshot, "state" | "estimatedAt" | "scheduledAt">,
): FlightChange | null {
  const before = prev?.state ?? null;
  if (!before) {
    if (next.state === "CANCELLED" || next.state === "DIVERTED" || next.state === "DELAYED") return next.state;
    return null;
  }
  if (before !== next.state) {
    if (next.state === "CANCELLED" || next.state === "DIVERTED" || next.state === "DEPARTED" || next.state === "LANDED") return next.state;
    if (next.state === "DELAYED") return "DELAYED";
    if (before === "DELAYED" && next.state === "SCHEDULED") return "BACK_ON_TIME";
    return null;
  }
  const a = prev?.estimatedAt ?? null, b = next.estimatedAt ?? next.scheduledAt;
  if (a && b && Math.abs(b.getTime() - a.getTime()) >= DELAY_THRESHOLD_MIN * MIN) return "TIME_CHANGED";
  return null;
}

export const STATE_LABEL: Record<FlightState, string> = {
  SCHEDULED: "On schedule",
  DELAYED: "Delayed",
  DEPARTED: "In the air",
  LANDED: "Landed",
  CANCELLED: "Cancelled",
  DIVERTED: "Diverted",
  UNKNOWN: "Status unknown",
};
