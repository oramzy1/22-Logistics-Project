// Watches the flights on paid airport bookings and tells the right people when
// something changes:
//   customer  push + in-app for every change; email when cancelled, diverted or
//             the pick-up time moves
//   driver    the assigned driver (or, before anyone accepts, the drivers of the
//             reserved car): push + in-app, and the trip card updates live
//   admins    in-app + push + dashboard pop-up for cancellations, diversions,
//             long delays and anything the system couldn't sort out itself;
//             email for cancellations, diversions and "needs a decision"
//
// Arriving flights move an airport pick-up later automatically when the flight
// lands later (up to 3 hours, inside opening hours, and only if the car is
// still free or an identical one is). Pick-ups are never moved earlier, and
// drop-offs for departing flights are never moved: the customer decides.

import type { Booking } from "@prisma/client";
import prisma from "../prisma";
import { createNotification, notifyAdmins } from "../notifications";
import { emitToAdmin, getIO } from "../socket";
import { sendFlightAlertEmail } from "../email.service";
import { formatWat, withinOperatingHours } from "../operatingHours";
import { findTerminal } from "../airports";
import { getFleetConfig, isFree, loadSchedule, lockFleet, pickVehicle, plannedEnd, sameKind } from "../fleet";
import { fetchFlights, FlightLookupError, flightTrackingConfigured } from "./aerodatabox";
import {
  delayMinutes, describeChange, displayFlightNumber, eventTime, FlightChange, FlightDirection, FlightSnapshot,
  FlightState, nextCheckAt, STATE_LABEL, suggestedPickup, toSnapshot,
} from "./flightStatus";

const MIN = 60_000;
/** Pick-ups move by themselves up to this far; beyond it an admin decides. */
export const MAX_AUTO_SHIFT_MIN = 180;
/** Admins hear about delays from this many minutes. */
export const ADMIN_DELAY_ALERT_MIN = 30;
const WATCHED = ["AWAITING_DRIVER", "ACCEPTED", "ARRIVED", "IN_PROGRESS"] as const;
const NOT_STARTED = ["AWAITING_DRIVER", "ACCEPTED"];

const at = (d: Date | null | undefined) => (d ? formatWat(d) : "an unknown time");
const hhmm = (d: Date | null | undefined) =>
  d ? d.toLocaleTimeString("en-NG", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" }) : "?";

/** The booking fields that store a snapshot. */
export function snapshotFields(s: FlightSnapshot, now = Date.now()) {
  return {
    flightNumber: s.number,
    flightDirection: s.direction,
    flightAirline: s.airline,
    flightRoute: s.route,
    flightState: s.state,
    flightScheduledAt: s.scheduledAt,
    flightEstimatedAt: s.estimatedAt ?? s.scheduledAt,
    flightTerminal: s.terminal,
    flightVerified: true,
    flightCheckedAt: new Date(now),
    flightNextCheckAt: nextCheckAt(s, now),
  };
}

/** What the app and dashboard show for a flight lookup. */
export function publicFlight(s: FlightSnapshot) {
  return {
    number: displayFlightNumber(s.number),
    airline: s.airline,
    direction: s.direction,
    route: s.route,
    state: s.state,
    stateLabel: STATE_LABEL[s.state],
    scheduledAt: s.scheduledAt,
    estimatedAt: s.estimatedAt,
    delayMinutes: delayMinutes(s),
    terminal: s.terminal,
    international: s.international,
    suggestedPickupAt: suggestedPickup(s),
  };
}

/** Looks a flight up for the booking form. Null = the provider doesn't know it. */
export async function lookupFlight(number: string, dateLocal: string, opts: { prefer?: FlightDirection; terminalId?: string | null } = {}) {
  const list = await fetchFlights(number, dateLocal);
  if (!list.length) return { found: false as const };
  const snap = toSnapshot(list, { prefer: opts.prefer, internationalTerminal: opts.terminalId === "PHC_INTERNATIONAL" });
  if (!snap) return { found: false as const, notHere: true };
  return { found: true as const, snapshot: snap };
}

// ── Who is told ────────────────────────────────────────────────
type Audience = { customer: string; drivers: string[] };

async function audience(b: Booking): Promise<Audience> {
  if (b.driverId) return { customer: b.customerId, drivers: [b.driverId] };
  if (!b.vehicleId) return { customer: b.customerId, drivers: [] };
  const links = await prisma.vehicleDriver.findMany({ where: { vehicleId: b.vehicleId }, select: { driverId: true } });
  return { customer: b.customerId, drivers: links.map((l) => l.driverId) };
}

type Message = { title: string; customer?: string; driver?: string; admin?: string; adminEmail?: boolean; customerEmail?: boolean };

function messageFor(change: FlightChange, b: Booking, s: FlightSnapshot, moved: { to: Date } | null, blocked: string | null): Message {
  const flight = displayFlightNumber(s.number);
  const ref = b.trackingId ?? b.id.slice(0, 8);
  const t = eventTime(s);
  const verb = s.direction === "ARRIVAL" ? "lands" : "leaves";
  const late = delayMinutes(s);
  const pickupLine = moved
    ? ` Your pick-up has been moved to ${at(moved.to)}.`
    : blocked
      ? " Our team will contact you about your pick-up time."
      : "";
  switch (change) {
    case "CANCELLED":
      return {
        title: `Flight ${flight} cancelled`,
        customer: `${s.airline ?? "The airline"} has cancelled flight ${flight}. Your ride (${ref}) is still booked. Open the trip to change the time, or cancel it with a refund request.`,
        driver: `Flight ${flight} for trip ${ref} was cancelled. The trip stands until the customer or an admin changes it; we'll tell you.`,
        admin: `Flight ${flight} on booking ${ref} (${at(b.scheduledAt)}) was cancelled. Contact the customer to reschedule or cancel.`,
        adminEmail: true,
        customerEmail: true,
      };
    case "DIVERTED":
      return {
        title: `Flight ${flight} diverted`,
        customer: `Flight ${flight} has been diverted away from Port Harcourt. Our team will contact you about your ride (${ref}).`,
        driver: `Flight ${flight} for trip ${ref} was diverted. Wait for an update from the 22 Logistics team.`,
        admin: `Flight ${flight} on booking ${ref} was diverted. Contact the customer and driver.`,
        adminEmail: true,
        customerEmail: true,
      };
    case "DELAYED":
    case "TIME_CHANGED":
      return {
        title: late > 0 ? `Flight ${flight} delayed` : `Flight ${flight} time changed`,
        customer: `Flight ${flight} now ${verb} at ${hhmm(t)}${late > 0 ? ` (${late} min late)` : ""}.${pickupLine}`,
        driver: moved
          ? `Flight ${flight} now ${verb} at ${hhmm(t)}. Trip ${ref} pick-up moved to ${at(moved.to)}.`
          : `Flight ${flight} for trip ${ref} now ${verb} at ${hhmm(t)}.${late < 0 ? " It's early; be at the pick-up a little sooner if you can." : ""}`,
        admin: blocked
          ? `Flight ${flight} on booking ${ref} now ${verb} at ${hhmm(t)}. The pick-up couldn't be moved automatically: ${blocked}`
          : late >= ADMIN_DELAY_ALERT_MIN
            ? `Flight ${flight} on booking ${ref} is ${late} min late (${verb} ${hhmm(t)}).${moved ? ` Pick-up moved to ${at(moved.to)}.` : ""}`
            : undefined,
        adminEmail: !!blocked,
        customerEmail: !!moved || !!blocked,
      };
    case "BACK_ON_TIME":
      return {
        title: `Flight ${flight} back on schedule`,
        customer: `Flight ${flight} is back on schedule and ${verb} at ${hhmm(t)}. Your pick-up time hasn't changed.`,
        driver: `Flight ${flight} for trip ${ref} is back on schedule (${verb} ${hhmm(t)}).`,
      };
    case "DEPARTED":
      return s.direction === "ARRIVAL"
        ? { title: `Flight ${flight} is in the air`, driver: `Flight ${flight} for trip ${ref} has taken off and should land at ${hhmm(t)}.` }
        : { title: `Flight ${flight} has left`, customer: `Flight ${flight} has left Port Harcourt. Thanks for riding with 22 Logistics.` };
    case "LANDED":
      return s.direction === "ARRIVAL"
        ? { title: `Flight ${flight} has landed`, driver: `Flight ${flight} for trip ${ref} landed at ${hhmm(t)}. Head to the meeting point.` }
        : { title: `Flight ${flight} landed` };
  }
}

async function tell(b: Booking, change: FlightChange, msg: Message, s: FlightSnapshot) {
  const who = await audience(b);
  const type = `FLIGHT_${change}`;
  const jobs: Promise<unknown>[] = [];
  if (msg.customer) jobs.push(createNotification(who.customer, msg.title, msg.customer, type, b.id));
  if (msg.driver) for (const d of who.drivers) jobs.push(createNotification(d, msg.title, msg.driver, type, b.id));
  if (msg.admin) {
    jobs.push(notifyAdmins(msg.title, msg.admin, type, b.id));
    emitToAdmin("admin:flight_alert", { bookingId: b.id, trackingId: b.trackingId, change, title: msg.title, message: msg.admin, state: s.state });
  }
  await Promise.allSettled(jobs);

  const emails: Promise<unknown>[] = [];
  if (msg.customerEmail && msg.customer) {
    const c = await prisma.user.findUnique({ where: { id: b.customerId }, select: { email: true } });
    if (c?.email) emails.push(sendFlightAlertEmail(c.email, msg.title, msg.title, [msg.customer, "You can see the latest on the Trip tab of the 22Logistics app."]));
  }
  if (msg.adminEmail && msg.admin) {
    const admins = await prisma.user.findMany({ where: { role: "ADMIN", isActive: true, isDeleted: false }, select: { email: true } });
    for (const a of admins) emails.push(sendFlightAlertEmail(a.email, `Flight alert: ${msg.title}`, msg.title, [msg.admin, "Open the booking in the admin dashboard for details."]));
  }
  await Promise.allSettled(emails);
}

// ── Moving an airport pick-up for a late arrival ───────────────
/** Is the pick-up itself at the airport (rather than the customer's address)? */
export function pickupIsAtAirport(b: Pick<Booking, "airportService" | "airportTerminal" | "pickupAddress">) {
  if (b.airportService === "AIRPORT_PICKUP") return true;
  const t = findTerminal(b.airportTerminal);
  return b.airportService === "AIRPORT_ROUND_TRIP" && !!t && b.pickupAddress === t.name;
}

/**
 * The pick-up time a late arrival needs, or null when the current time still
 * works. Airport pick-ups move to landing + buffer; trips that start at the
 * customer's address (to meet someone) move by the same amount the flight did.
 */
export function neededPickup(
  b: Pick<Booking, "scheduledAt" | "airportService" | "airportTerminal" | "pickupAddress" | "status"> & {
    upgrade?: { paymentStatus: string } | null;
  },
  prevEstimate: Date | null,
  s: FlightSnapshot,
): Date | null {
  if (s.direction !== "ARRIVAL" || !NOT_STARTED.includes(b.status)) return null;
  // Upgraded rides already have a driver on the way to the original pick-up: alerts only.
  if (b.upgrade?.paymentStatus === "PAID") return null;
  if (s.state === "CANCELLED" || s.state === "DIVERTED") return null;
  const want = suggestedPickup(s);
  if (!want) return null;
  if (pickupIsAtAirport(b)) return want.getTime() > b.scheduledAt.getTime() + 5 * MIN ? want : null;
  const before = prevEstimate ?? s.scheduledAt;
  const now = eventTime(s);
  if (!before || !now) return null;
  const delta = now.getTime() - before.getTime();
  return delta >= 10 * MIN ? new Date(b.scheduledAt.getTime() + delta) : null;
}

/** Why a pick-up can't move to `to`, or null if it can. */
export function shiftProblem(original: Date, to: Date): string | null {
  if ((to.getTime() - original.getTime()) / MIN > MAX_AUTO_SHIFT_MIN) return `it would move by more than ${MAX_AUTO_SHIFT_MIN / 60} hours.`;
  if (!withinOperatingHours(to)) return "the new time is outside opening hours (7:00 AM to 10:00 PM).";
  return null;
}

async function movePickup(b: Booking, to: Date): Promise<{ ok: true } | { ok: false; why: string }> {
  const delta = to.getTime() - b.scheduledAt.getTime();
  const end = new Date((b.plannedEndAt ?? plannedEnd(b)).getTime() + delta);
  const data = {
    scheduledAt: to,
    plannedEndAt: end,
    expectedDropoffAt: b.expectedDropoffAt ? new Date(b.expectedDropoffAt.getTime() + delta) : null,
  };
  const cfg = await getFleetConfig();
  if (!b.vehicleId || !cfg.enforce) {
    await prisma.booking.update({ where: { id: b.id }, data });
    return { ok: true };
  }
  return prisma.$transaction(async (tx) => {
    await lockFleet(tx);
    const s = await loadSchedule({ db: tx, bufferMinutes: cfg.bufferMinutes });
    const start = to.getTime(), stop = end.getTime();
    let vehicleId = b.vehicleId!;
    if (!isFree(s, vehicleId, start, stop, [b.id])) {
      const current = s.vehicles.find((v) => v.id === vehicleId);
      const twin = current && s.vehicles.find((v) => v.id !== vehicleId && sameKind(v, current) && isFree(s, v.id, start, stop, [b.id]));
      // Another kind of car only if the customer didn't choose one and no driver has the trip yet.
      const other = !twin && !b.vehicleChosen && !b.driverId ? pickVehicle(s, start, stop, {}) : null;
      const pick = twin ?? other;
      if (!pick) return { ok: false as const, why: "no car is free for the later time." };
      vehicleId = pick.id;
    }
    await tx.booking.update({ where: { id: b.id }, data: { ...data, vehicleId } });
    return { ok: true as const };
  });
}

// ── One booking ────────────────────────────────────────────────
/**
 * Checks one booking's flight now, saves the result, moves the pick-up if a
 * late arrival needs it, and tells people. Returns what changed.
 */
export async function checkBookingFlight(bookingId: string, opts: { quietFirst?: boolean } = {}) {
  const b = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: { upgrade: { select: { paymentStatus: true } } },
  });
  if (!b?.flightNumber || !b.flightDate) return { change: null as FlightChange | null };
  let list: unknown[];
  try {
    list = await fetchFlights(b.flightNumber, b.flightDate, { fresh: true });
  } catch (e) {
    if (e instanceof FlightLookupError) {
      // Try again later; give up quietly if the service isn't set up.
      const retry = e.code === "NOT_CONFIGURED" ? null : new Date(Date.now() + 30 * MIN);
      await prisma.booking.update({ where: { id: b.id }, data: { flightNextCheckAt: retry } });
      return { change: null, error: e.message };
    }
    throw e;
  }
  const prefer = (b.flightDirection as FlightDirection | null) ?? (b.airportService === "AIRPORT_DROPOFF" ? "DEPARTURE" : "ARRIVAL");
  const s = toSnapshot(list, { prefer, internationalTerminal: b.airportTerminal === "PHC_INTERNATIONAL" });
  if (!s) {
    // Unknown flight: look again in a few hours, in case the schedule appears.
    await prisma.booking.update({
      where: { id: b.id },
      data: { flightCheckedAt: new Date(), flightNextCheckAt: new Date(Date.now() + 6 * 60 * MIN), flightVerified: false },
    });
    return { change: null };
  }

  const prev = b.flightVerified ? { state: (b.flightState as FlightState | null) ?? null, estimatedAt: b.flightEstimatedAt } : null;
  const change = describeChange(prev, s);

  let moved: { to: Date } | null = null;
  let blocked: string | null = null;
  const need = neededPickup(b, prev?.estimatedAt ?? null, s);
  if (need) {
    blocked = shiftProblem(b.scheduledAt, need);
    if (!blocked) {
      const r = await movePickup(b, need);
      if (r.ok) moved = { to: need };
      else blocked = r.why;
    }
  }

  const note = moved
    ? `Pick-up moved from ${at(b.scheduledAt)} to ${at(moved.to)} for the late flight.`
    : blocked
      ? `Pick-up not moved: ${blocked}`
      : b.flightNote;
  const updated = await prisma.booking.update({ where: { id: b.id }, data: { ...snapshotFields(s), flightNote: note } });

  const io = getIO();
  io.to(`user:${b.customerId}`).emit("booking:updated", updated);
  if (b.driverId) io.to(`user:${b.driverId}`).emit("booking:updated", updated);

  // A pick-up that moved is always worth telling, even without a status change.
  const tellAbout: FlightChange | null = change ?? (moved || blocked ? "TIME_CHANGED" : null);
  if (tellAbout && !(opts.quietFirst && !prev && !moved && !blocked && tellAbout !== "CANCELLED")) {
    await tell(updated, tellAbout, messageFor(tellAbout, updated, s, moved, blocked), s);
  }
  return { change: tellAbout, moved: moved?.to ?? null, blocked };
}

// ── The job ────────────────────────────────────────────────────
let running = false;
/** Every few minutes: check flights that are due, one at a time (the API allows ~1 request a second). */
export async function checkDueFlights(limit = 20) {
  if (running || !flightTrackingConfigured()) return;
  running = true;
  try {
    const due = await prisma.booking.findMany({
      where: {
        flightNumber: { not: null },
        flightNextCheckAt: { lte: new Date() },
        paymentStatus: "PAID",
        status: { in: [...WATCHED] },
      },
      orderBy: { flightNextCheckAt: "asc" },
      select: { id: true },
      take: limit,
    });
    for (const { id } of due) {
      try {
        await checkBookingFlight(id);
      } catch (e) {
        console.error(`Flight check failed for booking ${id}:`, e instanceof Error ? e.message : e);
        await prisma.booking.update({ where: { id }, data: { flightNextCheckAt: new Date(Date.now() + 30 * MIN) } }).catch(() => {});
      }
      await new Promise((r) => setTimeout(r, 1100));
    }
  } finally {
    running = false;
  }
}
