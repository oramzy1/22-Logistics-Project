// Fleet availability. Every booking holds one car for its whole trip plus a
// gap before and after (Fleet → buffer). A car is free for a new trip when no
// booking on it overlaps the trip once both are padded by the gap.
//
// Which bookings hold a car: unpaid bookings under 30 minutes old (being paid),
// and paid ones until they end. A trip running past its planned end keeps the
// car until it is ended.
import type { Booking, Prisma, Vehicle, VehicleType } from "@prisma/client";
import prisma from "./prisma";
import { getSwitches } from "./appSwitches";
import { OPERATING_END_HOUR, OPERATING_START_HOUR, watDayAt, watMinutes, withinOperatingHours } from "./operatingHours";

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const UNPAID_HOLD_MS = 30 * MIN;
/** A trip past its planned end is assumed to need at least this much longer. */
const OVERRUN_MS = 30 * MIN;
export const DEFAULT_BUFFER_MINUTES = 60;
export const BUFFER_KEY = "fleet_buffer_minutes";

export const VEHICLE_TYPES = ["SEDAN", "SUV", "HATCHBACK", "MINIVAN", "VAN", "BUS", "PICKUP", "LUXURY"] as const satisfies readonly VehicleType[];
export const isVehicleType = (v: unknown): v is VehicleType => (VEHICLE_TYPES as readonly string[]).includes(v as string);

export class FleetError extends Error {
  constructor(message: string, public status = 409, public code = "FLEET_UNAVAILABLE", public extra: object = {}) { super(message); }
}

// ── Settings ───────────────────────────────────────────────────
export type FleetConfig = { enforce: boolean; selection: boolean; bufferMinutes: number };

export async function getFleetConfig(): Promise<FleetConfig> {
  const [s, row] = await Promise.all([getSwitches(), prisma.appSettings.findUnique({ where: { key: BUFFER_KEY } })]);
  const buffer = row ? parseInt(row.value, 10) : NaN;
  // Letting customers choose a car only works with the availability check on.
  return {
    enforce: s.fleet_enforce || s.fleet_selection,
    selection: s.fleet_selection,
    bufferMinutes: Number.isFinite(buffer) && buffer >= 0 && buffer <= 240 ? buffer : DEFAULT_BUFFER_MINUTES,
  };
}

// ── Trip windows ───────────────────────────────────────────────
type TimedBooking = Pick<Booking, "id" | "scheduledAt" | "packageType" | "duration" | "expectedDropoffAt" | "status"> & {
  plannedEndAt?: Date | null;
  extensionHours?: number;
};

/** Hours a fixed package lasts; null for multi-day and unknown packages. */
export function packageHours(packageType?: string | null): number | null {
  if (!packageType) return null;
  if (/airport/i.test(packageType)) return 3;
  const m = packageType.match(/^(\d+)\s*Hours?/i);
  return m ? parseInt(m[1], 10) : null;
}

/** Days of a multi-day trip, from "3 Days" or "3 Days · One-way". */
export const multiDayCount = (duration?: string | null) => Math.max(1, parseInt(String(duration ?? ""), 10) || 1);

/** When a trip is planned to end, before any extension is added. */
export function plannedEnd(b: { scheduledAt: Date; packageType?: string | null; duration?: string | null; expectedDropoffAt?: Date | null }): Date {
  const start = b.scheduledAt.getTime();
  let end: number;
  if (b.packageType === "Multi-day") {
    // Each day is an operating day; the car is back by closing on the last day.
    end = watDayAt(b.scheduledAt, OPERATING_END_HOUR, multiDayCount(b.duration) - 1).getTime();
  } else {
    end = start + (packageHours(b.packageType) ?? 3) * HOUR;
  }
  const dropoff = b.expectedDropoffAt?.getTime();
  return new Date(Math.max(end, dropoff && dropoff > start ? dropoff : 0, start + HOUR));
}

/** The time a booking holds its car, without the gap. */
export function tripWindow(b: TimedBooking, now = Date.now()): { start: number; end: number } {
  const start = b.scheduledAt.getTime();
  let end = b.plannedEndAt ? b.plannedEndAt.getTime() : plannedEnd(b).getTime() + (b.extensionHours ?? 0) * HOUR;
  // Running late or overrunning: the car stays busy until the trip is ended.
  if (end < now + OVERRUN_MS && ["AWAITING_DRIVER", "ACCEPTED", "ARRIVED", "IN_PROGRESS"].includes(b.status)) end = now + OVERRUN_MS;
  return { start, end };
}

/** Bookings that hold a car. */
export const holdingWhere = (now = Date.now()): Prisma.BookingWhereInput => ({
  vehicleId: { not: null },
  OR: [
    { status: { in: ["AWAITING_DRIVER", "ACCEPTED", "ARRIVED", "IN_PROGRESS"] } },
    { status: "PENDING", paymentStatus: "UNPAID", createdAt: { gt: new Date(now - UNPAID_HOLD_MS) } },
  ],
});

// ── The schedule ───────────────────────────────────────────────
export type Interval = { bookingId: string; start: number; end: number };
export type VehicleWithDrivers = Vehicle & { drivers: { driverId: string }[] };
export type Schedule = {
  vehicles: VehicleWithDrivers[];
  busy: Map<string, Interval[]>; // vehicleId -> intervals, sorted
  bufferMs: number;
};

/** Every active car and the trips holding it, from `from` onwards. */
export async function loadSchedule(opts: { from?: Date; db?: Prisma.TransactionClient; bufferMinutes?: number } = {}): Promise<Schedule> {
  const db = opts.db ?? prisma;
  const now = Date.now();
  const from = (opts.from ?? new Date(now)).getTime();
  const bufferMinutes = opts.bufferMinutes ?? (await getFleetConfig()).bufferMinutes;
  const [vehicles, bookings] = await Promise.all([
    db.vehicle.findMany({ where: { status: "ACTIVE" }, include: { drivers: { select: { driverId: true } } }, orderBy: { code: "asc" } }),
    db.booking.findMany({
      // Multi-day trips can start well before `from` and still be running.
      where: { ...holdingWhere(now), scheduledAt: { gt: new Date(Math.min(from, now) - 31 * 24 * HOUR) } },
      select: {
        id: true, vehicleId: true, scheduledAt: true, packageType: true, duration: true, expectedDropoffAt: true,
        status: true, plannedEndAt: true,
      },
    }),
  ]);
  const busy = new Map<string, Interval[]>();
  for (const b of bookings) {
    // Paid extensions are already in plannedEndAt, and in packageType for older
    // bookings ("6 Hours" becomes "8 Hours" when 2 hours are added).
    const w = tripWindow(b, now);
    if (w.end < from - 24 * HOUR) continue;
    const list = busy.get(b.vehicleId!) ?? [];
    list.push({ bookingId: b.id, ...w });
    busy.set(b.vehicleId!, list);
  }
  for (const list of busy.values()) list.sort((a, b) => a.start - b.start);
  return { vehicles, busy, bufferMs: bufferMinutes * MIN };
}

const clashes = (s: Schedule, i: Interval, start: number, end: number) =>
  start < i.end + s.bufferMs && end + s.bufferMs > i.start;

/** Whether the car is free for [start, end], ignoring the listed bookings (e.g. the one being moved). */
export function isFree(s: Schedule, vehicleId: string, start: number, end: number, ignore: string[] = []): boolean {
  return !(s.busy.get(vehicleId) ?? []).some((i) => !ignore.includes(i.bookingId) && clashes(s, i, start, end));
}

/** Earliest start at or after `start` when this car is free for `durationMs`. */
export function freeFrom(s: Schedule, vehicleId: string, start: number, durationMs: number, ignore: string[] = []): number {
  const list = (s.busy.get(vehicleId) ?? []).filter((i) => !ignore.includes(i.bookingId));
  let t = start;
  for (let moved = true, guard = 0; moved && guard < 500; guard++) {
    moved = false;
    for (const i of list) {
      if (clashes(s, i, t, t + durationMs)) {
        t = i.end + s.bufferMs;
        moved = true;
      }
    }
  }
  return t;
}

/** The trip that keeps this car busy at `at`, if any (for "on a trip until ..."). */
export const busyUntil = (s: Schedule, vehicleId: string, at: number) =>
  (s.busy.get(vehicleId) ?? []).find((i) => at >= i.start - s.bufferMs && at < i.end + s.bufferMs)?.end ?? null;

// ── Choosing cars ──────────────────────────────────────────────
export type VehicleSpec = { type?: string | null; brand?: string | null; model?: string | null; color?: string | null };

const same = (a?: string | null, b?: string | null) => (a ?? "").trim().toLowerCase() === (b ?? "").trim().toLowerCase();
export const matchesSpec = (v: Vehicle, spec: VehicleSpec) =>
  (!spec.type || v.type === spec.type) && (!spec.brand || same(v.brand, spec.brand)) &&
  (!spec.model || same(v.model, spec.model)) && (!spec.color || same(v.color, spec.color));
/** Same brand, model, type and colour: one car can stand in for the other. */
export const sameKind = (a: Vehicle, b: Vehicle) =>
  a.type === b.type && same(a.brand, b.brand) && same(a.model, b.model) && same(a.color, b.color);

export function cleanSpec(v: unknown): VehicleSpec {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const text = (x: unknown) => (typeof x === "string" && x.trim() ? x.trim().slice(0, 60) : null);
  return { type: isVehicleType(o.type) ? o.type : null, brand: text(o.brand), model: text(o.model), color: text(o.color) };
}

/** Drivers who could take a new ride now: approved, active, not on a trip. */
export async function availableDriverIds(db: Prisma.TransactionClient | typeof prisma = prisma): Promise<Set<string>> {
  const [drivers, busy] = await Promise.all([
    db.user.findMany({
      where: { role: "DRIVER", isActive: true, isDeleted: false, driverProfile: { licenseStatus: "APPROVED" } },
      select: { id: true },
    }),
    db.booking.findMany({
      where: { driverId: { not: null }, status: { in: ["ACCEPTED", "ARRIVED", "IN_PROGRESS"] } },
      select: { driverId: true },
    }),
  ]);
  const onTrip = new Set(busy.map((b) => b.driverId));
  return new Set(drivers.map((d) => d.id).filter((id) => !onTrip.has(id)));
}

/**
 * Picks a free car for [start, end]. Prefers the requested car, then cars with
 * a driver free to take the ride, then the car with the fewest trips that day.
 */
export function pickVehicle(
  s: Schedule,
  start: number,
  end: number,
  opts: { spec?: VehicleSpec; preferId?: string | null; ignore?: string[]; driversFree?: Set<string> } = {},
): VehicleWithDrivers | null {
  const free = s.vehicles.filter((v) => (!opts.spec || matchesSpec(v, opts.spec)) && isFree(s, v.id, start, end, opts.ignore));
  if (!free.length) return null;
  const preferred = opts.preferId && free.find((v) => v.id === opts.preferId);
  if (preferred) return preferred;
  const dayStart = watDayAt(new Date(start), 0).getTime();
  const tripsThatDay = (v: Vehicle) => (s.busy.get(v.id) ?? []).filter((i) => i.start >= dayStart && i.start < dayStart + 24 * HOUR).length;
  const hasDriver = (v: VehicleWithDrivers) => (opts.driversFree ? v.drivers.some((d) => opts.driversFree!.has(d.driverId)) : v.drivers.length > 0);
  return [...free].sort((a, b) => Number(hasDriver(b)) - Number(hasDriver(a)) || tripsThatDay(a) - tripsThatDay(b))[0];
}

/**
 * Earliest pickup at or after `start` when some matching car is free for the
 * whole trip, inside opening hours. Looks up to two weeks ahead.
 * `tripMs(t)` gives the trip length for a pickup at t (multi-day trips end at closing).
 */
export function earliestSlot(s: Schedule, start: number, tripMs: (t: number) => number, spec?: VehicleSpec, ignore: string[] = []): number | null {
  const cars = s.vehicles.filter((v) => !spec || matchesSpec(v, spec));
  if (!cars.length) return null;
  let from = start;
  for (let day = 0; day < 14; day++) {
    // Round up to the next quarter hour, so the suggestion is a time people can pick.
    const candidates = cars.map((v) => {
      const t = freeFrom(s, v.id, from, tripMs(from), ignore);
      const rounded = Math.ceil(t / (15 * MIN)) * 15 * MIN;
      return isFree(s, v.id, rounded, rounded + tripMs(rounded), ignore) ? rounded : freeFrom(s, v.id, rounded, tripMs(rounded), ignore);
    });
    const t = Math.min(...candidates);
    const end = t + tripMs(t);
    const sameDayEnd = watDayAt(new Date(t), OPERATING_END_HOUR).getTime();
    if (withinOperatingHours(new Date(t)) && (end <= sameDayEnd || tripMs(t) > 12 * HOUR)) return t;
    // Too late (or too early) that day: try from opening time on the next suitable day.
    const opensToday = watDayAt(new Date(t), OPERATING_START_HOUR).getTime();
    from = watMinutes(new Date(t)) < OPERATING_START_HOUR * 60 ? opensToday : watDayAt(new Date(t), OPERATING_START_HOUR, 1).getTime();
  }
  return null;
}

/** Trip length for a booking request picked up at `t`. */
export const tripLengthFor = (req: { packageType?: string | null; duration?: string | null; expectedDropoffAt?: Date | null; scheduledAt: Date }) =>
  (t: number) => {
    const shift = t - req.scheduledAt.getTime();
    const dropoff = req.expectedDropoffAt ? new Date(req.expectedDropoffAt.getTime() + shift) : null;
    return plannedEnd({ scheduledAt: new Date(t), packageType: req.packageType, duration: req.duration, expectedDropoffAt: dropoff }).getTime() - t;
  };

/** Holds every fleet change in turn, so two people can't take the last car at once. */
export const lockFleet = (tx: Prisma.TransactionClient) => tx.$executeRaw`SELECT pg_advisory_xact_lock(220022)`;
