// Which drivers see a ride request, and the jobs that keep the fleet moving:
// moving trips off a car taken out of service, saved requests, low-fleet alerts.
//
// A booking with a car goes, in order, to the first group that has anyone:
//   1. drivers of that car who are free to take a ride
//   2. drivers of an identical free car (accepting moves the trip to their car)
//   3. if the customer didn't choose the model: drivers of any free car (same)
//   4. every free approved driver (they drive the reserved car); admins are told
// A booking without a car (fleet check off, or older bookings) goes to everyone.
import type { Booking } from "@prisma/client";
import prisma from "./prisma";
import {
  availableDriverIds, FleetError, getFleetConfig, isFree, loadSchedule, lockFleet, pickVehicle, sameKind, Schedule,
  tripWindow, VehicleSpec,
} from "./fleet";
import { createNotification, notifyAdmins, sendPushNotification } from "./notifications";
import { emitToAdmin, getIO } from "./socket";
import { sendAdminFleetLowEmail, sendFleetAvailableEmail, sendFleetWaitlistExpiredEmail } from "./email.service";
import { formatWat } from "./operatingHours";
import { serviceSummary } from "./tripLabels";

type PoolBooking = Pick<Booking, "id" | "vehicleId" | "vehicleChosen" | "scheduledAt" | "packageType" | "duration" | "expectedDropoffAt" | "status" | "plannedEndAt">;
export type Plan = { tier: 0 | 1 | 2 | 3 | 4; drivers: Map<string, string | null> }; // driverId -> car they'd drive

export async function dispatchPlans(bookings: PoolBooking[], ctx: { schedule?: Schedule; free?: Set<string> } = {}) {
  const plans = new Map<string, Plan>();
  if (!bookings.some((b) => b.vehicleId)) {
    bookings.forEach((b) => plans.set(b.id, { tier: 0, drivers: new Map() }));
    return plans;
  }
  const s = ctx.schedule ?? (await loadSchedule());
  const free = ctx.free ?? (await availableDriverIds());
  const cars = new Map(s.vehicles.map((v) => [v.id, v]));

  for (const b of bookings) {
    if (!b.vehicleId) {
      plans.set(b.id, { tier: 0, drivers: new Map() });
      continue;
    }
    const car = cars.get(b.vehicleId);
    const w = tripWindow(b);
    const group = (vehicles: typeof s.vehicles) => {
      const m = new Map<string, string>();
      for (const v of vehicles) for (const d of v.drivers) if (free.has(d.driverId) && !m.has(d.driverId)) m.set(d.driverId, v.id);
      return m;
    };
    const otherFree = s.vehicles.filter((v) => v.id !== b.vehicleId && isFree(s, v.id, w.start, w.end, [b.id]));

    let drivers: Map<string, string | null> = car ? group([car]) : new Map();
    let tier: Plan["tier"] = 1;
    if (!drivers.size && car) {
      drivers = group(otherFree.filter((v) => sameKind(v, car)));
      tier = 2;
    }
    if (!drivers.size && !b.vehicleChosen) {
      drivers = group(otherFree);
      tier = 3;
    }
    if (!drivers.size) {
      drivers = new Map([...free].map((id) => [id, b.vehicleId]));
      tier = 4;
    }
    plans.set(b.id, { tier, drivers });
  }
  return plans;
}

/** Sends a new paid booking to the drivers who should see it. */
/** What drivers see about a fleet car (admin notes stay private). */
export const DRIVER_CAR = { id: true, code: true, brand: true, model: true, type: true, color: true, plateNumber: true, year: true, seats: true } as const;

export async function dispatchNewRide(booking: Booking) {
  const io = getIO();
  if (!booking.vehicleId) {
    io.to("drivers:available").emit("ride:new_request", { booking });
    return;
  }
  const plan = (await dispatchPlans([booking])).get(booking.id)!;
  const withCar = await prisma.booking.findUnique({ where: { id: booking.id }, include: { vehicle: { select: DRIVER_CAR } } });
  const title = "New ride request";
  const body = `${serviceSummary(booking)} · ${formatWat(booking.scheduledAt)}${withCar?.vehicle ? ` · ${withCar.vehicle.brand} ${withCar.vehicle.model}` : ""}`;
  const drivers = await prisma.user.findMany({ where: { id: { in: [...plan.drivers.keys()] } }, select: { id: true, pushToken: true } });
  for (const d of drivers) {
    io.to(`user:${d.id}`).emit("ride:new_request", { booking: withCar ?? booking });
    if (d.pushToken) sendPushNotification(d.pushToken, title, body, { bookingId: booking.id, type: "RIDE_REQUEST" }).catch(() => {});
  }
  if (plan.tier === 4)
    await notifyAdmins(
      "No fleet driver free",
      `Booking ${booking.trackingId ?? booking.id}: none of the drivers assigned to ${withCar?.vehicle?.code ?? "its car"} or an identical car is free, so it was sent to all drivers. Assign drivers to cars on the Fleet page.`,
      "FLEET_NO_DRIVER",
      booking.id,
    );
}

/**
 * Accepting a ride: whether this driver may take it, and which car they'll
 * drive. Moves the trip to that car when it differs. Throws a message if not.
 */
export async function claimForDriver(bookingId: string, driverId: string): Promise<void> {
  const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
  if (!booking?.vehicleId) return;
  await prisma.$transaction(async (tx) => {
    await lockFleet(tx);
    const s = await loadSchedule({ db: tx });
    const free = await availableDriverIds(tx);
    free.add(driverId); // they're accepting this ride; the one-trip rule is checked separately
    const plan = (await dispatchPlans([booking], { schedule: s, free })).get(bookingId)!;
    if (!plan.drivers.has(driverId)) throw new Error("This ride is for the drivers of another car.");
    const target = plan.drivers.get(driverId);
    if (target && target !== booking.vehicleId) {
      const w = tripWindow(booking);
      if (!isFree(s, target, w.start, w.end, [bookingId])) throw new Error("Your car is no longer free for this ride.");
      await tx.booking.update({ where: { id: bookingId }, data: { vehicleId: target } });
    }
  });
}

/** Bookings shown in a driver's ride requests. */
export async function poolFor(driverId: string) {
  const pool = await prisma.booking.findMany({
    where: { status: "AWAITING_DRIVER" },
    include: { customer: { select: { name: true, phone: true } }, vehicle: { select: DRIVER_CAR } },
    orderBy: { createdAt: "desc" },
  });
  const plans = await dispatchPlans(pool);
  return pool.filter((b) => {
    const p = plans.get(b.id)!;
    return p.tier === 0 || p.drivers.has(driverId);
  });
}

// ── A car taken out of service ─────────────────────────────────
/**
 * Moves trips that haven't started off a car that is no longer active: to an
 * identical free car, or (if the customer didn't choose the model) any free
 * car. Returns the tracking ids that couldn't be moved.
 */
export async function rehomeBookings(vehicleId: string): Promise<{ moved: number; stuck: string[] }> {
  const old = await prisma.vehicle.findUnique({ where: { id: vehicleId } });
  if (!old) return { moved: 0, stuck: [] };
  const result = await prisma.$transaction(async (tx) => {
    await lockFleet(tx);
    const s = await loadSchedule({ db: tx });
    const free = await availableDriverIds(tx);
    const trips = await tx.booking.findMany({
      where: { vehicleId, status: { in: ["PENDING", "AWAITING_DRIVER", "ACCEPTED"] } },
      orderBy: { scheduledAt: "asc" },
    });
    let moved = 0;
    const stuck: Booking[] = [];
    for (const b of trips) {
      if (b.status === "PENDING" && b.paymentStatus !== "UNPAID") continue;
      const w = tripWindow(b);
      const spec: VehicleSpec = { type: old.type, brand: old.brand, model: old.model, color: old.color };
      const car = pickVehicle(s, w.start, w.end, { spec, driversFree: free, ignore: [b.id] })
        ?? (b.vehicleChosen ? null : pickVehicle(s, w.start, w.end, { driversFree: free, ignore: [b.id] }));
      if (!car) {
        stuck.push(b);
        continue;
      }
      await tx.booking.update({ where: { id: b.id }, data: { vehicleId: car.id } });
      const list = s.busy.get(car.id) ?? [];
      list.push({ bookingId: b.id, ...w });
      s.busy.set(car.id, list.sort((x, y) => x.start - y.start));
      moved++;
      if (b.driverId)
        await createNotification(b.driverId, "Car changed", `Booking ${b.trackingId ?? ""} on ${formatWat(b.scheduledAt)} now uses ${car.brand} ${car.model} (${car.code}).`, "FLEET_CAR_CHANGED", b.id);
    }
    return { moved, stuck };
  });
  if (result.stuck.length)
    await notifyAdmins(
      "Trips need a car",
      `${old.code} is out of service and no free car could take: ${result.stuck.map((b) => b.trackingId ?? b.id).join(", ")}. Move them on the Fleet page or contact the customers.`,
      "FLEET_REHOME_FAILED",
      result.stuck[0]?.id,
    );
  return { moved: result.moved, stuck: result.stuck.map((b) => b.trackingId ?? b.id) };
}

// ── Saved requests ─────────────────────────────────────────────
const MIN_LEAD_MS = 2 * 60 * 60 * 1000; // same as the 2-hour booking rule

/** Specs a saved request asks for (the chosen car's kind, or the filters). */
async function specOf(payload: Record<string, unknown>): Promise<VehicleSpec | undefined> {
  if (typeof payload.vehicleId === "string") {
    const v = await prisma.vehicle.findUnique({ where: { id: payload.vehicleId } });
    if (v) return { type: v.type, brand: v.brand, model: v.model, color: v.color };
  }
  const spec = payload.vehicleSpec as VehicleSpec | undefined;
  return spec && (spec.type || spec.brand || spec.model || spec.color) ? spec : undefined;
}

/** Tells waiting customers when a car frees up; closes requests that ran out of time. */
export async function processWaitlist() {
  const waiting = await prisma.fleetWaitlist.findMany({
    where: { status: "WAITING" },
    orderBy: { createdAt: "asc" },
    include: { user: { select: { id: true, name: true, email: true } } },
    take: 200,
  });
  if (!waiting.length) return;
  const cfg = await getFleetConfig();
  const s = cfg.enforce ? await loadSchedule({ bufferMinutes: cfg.bufferMinutes }) : null;
  const now = Date.now();
  for (const w of waiting) {
    if (w.scheduledAt.getTime() < now + MIN_LEAD_MS) {
      await prisma.fleetWaitlist.update({ where: { id: w.id }, data: { status: "EXPIRED" } });
      await createNotification(w.userId, "Saved trip closed", `No car became free in time for ${w.summary}. Nothing was charged.`, "FLEET_WAITLIST_EXPIRED");
      sendFleetWaitlistExpiredEmail(w.user.email, w.user.name, w.summary).catch(() => {});
      continue;
    }
    const spec = await specOf(w.payload as Record<string, unknown>);
    const available = !s || !!pickVehicle(s, w.scheduledAt.getTime(), w.endsAt.getTime(), { spec });
    if (!available) continue;
    const claimed = await prisma.fleetWaitlist.updateMany({ where: { id: w.id, status: "WAITING" }, data: { status: "NOTIFIED", notifiedAt: new Date() } });
    if (!claimed.count) continue;
    await createNotification(w.userId, "A car is available", `A car is now free for ${w.summary}. Open Schedule and tap Book now before someone else books it.`, "FLEET_AVAILABLE");
    sendFleetAvailableEmail(w.user.email, w.user.name, w.summary).catch(() => {});
  }
}

/** Runs the saved-request check soon, without holding up the caller. */
export const nudgeWaitlist = () => {
  setTimeout(() => processWaitlist().catch((e) => console.error("processWaitlist failed:", e instanceof Error ? e.message : e)), 2000);
};

// ── Low-fleet alert ────────────────────────────────────────────
export const FLEET_LOW_THRESHOLD = 4;
const ALERTED_KEY = "fleet_low_alerted";

/** Cars free for the next hour, right now. */
export async function fleetLevel() {
  const s = await loadSchedule();
  const now = Date.now();
  const freeNow = s.vehicles.filter((v) => isFree(s, v.id, now, now + 60 * 60 * 1000)).length;
  return { freeNow, active: s.vehicles.length };
}

/** Alerts admins once when free cars drop below the threshold; re-arms when they recover. */
export async function checkFleetLevel() {
  const cfg = await getFleetConfig();
  if (!cfg.enforce) return;
  const { freeNow, active } = await fleetLevel();
  const flag = await prisma.appSettings.findUnique({ where: { key: ALERTED_KEY } });
  const alerted = flag?.value === "true";
  const low = freeNow < FLEET_LOW_THRESHOLD;
  if (low === alerted) return;
  await prisma.appSettings.upsert({ where: { key: ALERTED_KEY }, update: { value: String(low) }, create: { key: ALERTED_KEY, value: String(low) } });
  if (!low) return;

  const message = `Only ${freeNow} of ${active} active cars are free right now. New bookings may be refused until cars come back.`;
  await notifyAdmins("Fleet running low", message, "FLEET_LOW"); // in-app + push
  emitToAdmin("admin:fleet_low", { freeNow, active, threshold: FLEET_LOW_THRESHOLD, message });
  const admins = await prisma.user.findMany({ where: { role: "ADMIN", isActive: true, isDeleted: false }, select: { email: true } });
  admins.forEach((a) => sendAdminFleetLowEmail(a.email, freeNow, active, FLEET_LOW_THRESHOLD).catch(() => {}));
}

export const nudgeFleetLevel = () => {
  setTimeout(() => checkFleetLevel().catch((e) => console.error("checkFleetLevel failed:", e instanceof Error ? e.message : e)), 1000);
};



// ── Extensions ─────────────────────────────────────────────────
/**
 * Makes sure a trip can run until `newEnd` on its car. Later trips on that car
 * that would clash move to an identical free car (or any free car if their
 * customer didn't choose the model). Throws a FleetError saying how long the
 * trip can still be extended if a clashing trip can't move.
 */
export async function makeRoomForExtension(bookingId: string, newEnd: Date): Promise<void> {
  const cfg = await getFleetConfig();
  const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
  if (!cfg.enforce || !booking?.vehicleId) return;
  const movedDrivers: { driverId: string; trackingId: string | null; scheduledAt: Date; car: string }[] = [];
  await prisma.$transaction(async (tx) => {
    await lockFleet(tx);
    const s = await loadSchedule({ db: tx, bufferMinutes: cfg.bufferMinutes });
    const car = s.vehicles.find((v) => v.id === booking.vehicleId);
    const own = tripWindow(booking);
    const end = Math.max(newEnd.getTime(), own.end);
    const clashing = (s.busy.get(booking.vehicleId!) ?? [])
      .filter((i) => i.bookingId !== bookingId && i.start >= own.start && own.start < i.end + s.bufferMs && end + s.bufferMs > i.start);
    for (const i of clashing) {
      const later = await tx.booking.findUniqueOrThrow({ where: { id: i.bookingId } });
      const stand = ["ARRIVED", "IN_PROGRESS"].includes(later.status)
        ? null
        : s.vehicles.find((v) => v.id !== booking.vehicleId && (!car || sameKind(v, car)) && isFree(s, v.id, i.start, i.end, [later.id]))
          ?? (later.vehicleChosen ? null : s.vehicles.find((v) => v.id !== booking.vehicleId && isFree(s, v.id, i.start, i.end, [later.id])));
      if (!stand) {
        const hours = Math.floor((i.start - s.bufferMs - own.end) / (60 * 60 * 1000));
        throw new FleetError(
          hours >= 1
            ? `This car has another trip after yours, so you can extend by up to ${hours} hour${hours === 1 ? "" : "s"}.`
            : "This car has another trip right after yours, so the trip can't be extended.",
          409, "EXTENSION_BLOCKED", { maxHours: Math.max(0, hours) },
        );
      }
      await tx.booking.update({ where: { id: later.id }, data: { vehicleId: stand.id } });
      s.busy.set(booking.vehicleId!, (s.busy.get(booking.vehicleId!) ?? []).filter((x) => x.bookingId !== later.id));
      s.busy.set(stand.id, [...(s.busy.get(stand.id) ?? []), i].sort((a, b) => a.start - b.start));
      if (later.driverId) movedDrivers.push({ driverId: later.driverId, trackingId: later.trackingId, scheduledAt: later.scheduledAt, car: `${stand.brand} ${stand.model} (${stand.code})` });
    }
  });
  for (const m of movedDrivers)
    await createNotification(m.driverId, "Car changed", `Booking ${m.trackingId ?? ""} on ${formatWat(m.scheduledAt)} now uses ${m.car}.`, "FLEET_CAR_CHANGED");
}
