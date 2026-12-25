// Fleet: cars, their drivers and the fleet settings (admin), plus what
// customers see when they pick a time or a car, and their saved requests.
import { Request, Response } from "express";
import type { Prisma, VehicleStatus } from "@prisma/client";
import prisma from "../lib/prisma";
import { AuthRequest } from "../middlewares/auth.middleware";
import { forgetSwitches } from "../lib/appSwitches";
import {
  BUFFER_KEY, busyUntil, cleanSpec, earliestSlot, FleetError, freeFrom, getFleetConfig, isFree, isVehicleType, loadSchedule,
  lockFleet, matchesSpec, multiDayCount, plannedEnd, tripLengthFor, tripWindow, VEHICLE_TYPES, VehicleSpec,
} from "../lib/fleet";
import {
  checkFleetLevel, dispatchNewRide, FLEET_LOW_THRESHOLD, fleetLevel, nudgeFleetLevel, nudgeWaitlist, rehomeBookings,
} from "../lib/fleetDispatch";
import { createNotification } from "../lib/notifications";
import { getIO } from "../lib/socket";
import { formatWat } from "../lib/operatingHours";

const handle =
  <R extends Request>(name: string, fn: (req: R, res: Response) => Promise<unknown>) =>
  async (req: Request, res: Response) => {
    try {
      await fn(req as R, res);
    } catch (e) {
      if (e instanceof FleetError) return res.status(e.status).json({ code: e.code, message: e.message, ...e.extra });
      console.error(`${name} error:`, e instanceof Error ? e.message : e);
      res.status(500).json({ message: "Server error" });
    }
  };

async function audit(adminId: string, action: string, targetId?: string, metadata?: object) {
  await prisma.adminAuditLog.create({ data: { adminId, action, targetType: "VEHICLE", targetId, metadata } });
}

const text = (v: unknown, max = 60) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const optInt = (v: unknown, min: number, max: number) => {
  const n = typeof v === "number" ? v : parseInt(String(v ?? ""), 10);
  return Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : null;
};
const STATUSES: VehicleStatus[] = ["ACTIVE", "MAINTENANCE", "RETIRED"];

// ── Admin: overview ────────────────────────────────────────────
export const getFleet = handle<AuthRequest>("getFleet", async (_req, res) => {
  const [config, vehicles, drivers, schedule] = await Promise.all([
    getFleetConfig(),
    prisma.vehicle.findMany({
      orderBy: [{ brand: "asc" }, { model: "asc" }, { color: "asc" }, { code: "asc" }],
      include: { drivers: { include: { driver: { select: { id: true, name: true, phone: true } } } } },
    }),
    prisma.user.findMany({
      where: { role: "DRIVER", isActive: true, isDeleted: false, driverProfile: { licenseStatus: "APPROVED" } },
      select: { id: true, name: true, phone: true },
      orderBy: { name: "asc" },
    }),
    loadSchedule(),
  ]);
  const now = Date.now();
  const nextTrips = await prisma.booking.findMany({
    where: { vehicleId: { in: vehicles.map((v) => v.id) }, status: { in: ["AWAITING_DRIVER", "ACCEPTED", "ARRIVED", "IN_PROGRESS"] } },
    orderBy: { scheduledAt: "asc" },
    select: { id: true, vehicleId: true, trackingId: true, scheduledAt: true, status: true, driver: { select: { name: true } } },
  });
  const level = { freeNow: 0, active: 0, threshold: FLEET_LOW_THRESHOLD };
  res.json({
    config,
    types: VEHICLE_TYPES,
    drivers,
    vehicles: vehicles.map((v) => {
      const until = v.status === "ACTIVE" ? busyUntil(schedule, v.id, now) : null;
      if (v.status === "ACTIVE") {
        level.active++;
        if (isFree(schedule, v.id, now, now + 60 * 60 * 1000)) level.freeNow++;
      }
      const trips = nextTrips.filter((t) => t.vehicleId === v.id);
      return {
        ...v,
        drivers: v.drivers.map((d) => d.driver),
        busyUntil: until ? new Date(until) : null,
        current: trips.find((t) => t.status === "IN_PROGRESS" || t.status === "ARRIVED") ?? null,
        next: trips.find((t) => t.scheduledAt.getTime() > now && t.status !== "IN_PROGRESS") ?? null,
        upcomingTrips: trips.length,
      };
    }),
    level,
  });
});

export const updateFleetConfig = handle<AuthRequest>("updateFleetConfig", async (req, res) => {
  const { enforce, selection, bufferMinutes } = req.body ?? {};
  const writes: { key: string; value: string }[] = [];
  if (typeof enforce === "boolean") writes.push({ key: "fleet_enforce", value: String(enforce) });
  if (typeof selection === "boolean") writes.push({ key: "fleet_selection", value: String(selection) });
  if (bufferMinutes !== undefined) {
    const n = optInt(bufferMinutes, 0, 240);
    if (n === null) return res.status(400).json({ message: "The gap between trips must be 0 to 240 minutes" });
    writes.push({ key: BUFFER_KEY, value: String(n) });
  }
  // Turning the check on with no cars would refuse every booking.
  if ((enforce === true || selection === true) && !(await prisma.vehicle.count({ where: { status: "ACTIVE" } })))
    return res.status(400).json({ message: "Add at least one active car before turning the fleet check on." });
  await Promise.all(writes.map((w) => prisma.appSettings.upsert({
    where: { key: w.key }, update: { value: w.value, updatedBy: req.user!.id }, create: { ...w, updatedBy: req.user!.id },
  })));
  await forgetSwitches();
  await audit(req.user!.id, "UPDATE_FLEET_SETTINGS", undefined, req.body);
  nudgeFleetLevel();
  nudgeWaitlist();
  res.json({ message: "Fleet settings saved", config: await getFleetConfig() });
});

// ── Admin: cars ────────────────────────────────────────────────
function readCar(body: Record<string, unknown>, partial = false) {
  const out: Prisma.VehicleUpdateInput = {};
  const need = (field: string, value: string) => {
    if (!value && !partial) throw new FleetError(`Please enter the ${field}`, 400, "INVALID");
    return value;
  };
  if (!partial || body.brand !== undefined) out.brand = need("brand", text(body.brand));
  if (!partial || body.model !== undefined) out.model = need("model", text(body.model));
  if (!partial || body.color !== undefined) out.color = need("colour", text(body.color, 30));
  if (!partial || body.type !== undefined) {
    if (!isVehicleType(body.type)) throw new FleetError("Choose the type of car", 400, "INVALID");
    out.type = body.type;
  }
  if (body.year !== undefined) out.year = body.year === null || body.year === "" ? null : optInt(body.year, 1980, 2100);
  if (body.seats !== undefined) out.seats = body.seats === null || body.seats === "" ? null : optInt(body.seats, 1, 60);
  if (body.notes !== undefined) out.notes = text(body.notes, 300) || null;
  if (body.imageUrl !== undefined) out.imageUrl = text(body.imageUrl, 500) || null;
  return out;
}

async function nextCodes(count: number): Promise<string[]> {
  const codes = await prisma.vehicle.findMany({ select: { code: true } });
  const max = codes.reduce((m, c) => Math.max(m, parseInt(c.code.replace(/\D/g, ""), 10) || 0), 0);
  return Array.from({ length: count }, (_, i) => `22L-${String(max + i + 1).padStart(4, "0")}`);
}

export const addVehicles = handle<AuthRequest>("addVehicles", async (req, res) => {
  const car = readCar(req.body ?? {});
  const quantity = optInt(req.body?.quantity ?? 1, 1, 50);
  if (!quantity) return res.status(400).json({ message: "Quantity must be 1 to 50" });
  const plates: string[] = Array.isArray(req.body?.plateNumbers)
    ? req.body.plateNumbers.map((p: unknown) => text(p, 20).toUpperCase()).filter(Boolean)
    : [];
  let created: { id: string; code: string }[] = [];
  for (let attempt = 0; attempt < 3 && !created.length; attempt++) {
    const codes = await nextCodes(quantity);
    try {
      created = await prisma.$transaction(codes.map((code, i) =>
        prisma.vehicle.create({ data: { ...(car as Prisma.VehicleCreateInput), code, plateNumber: plates[i] || null }, select: { id: true, code: true } })));
    } catch (e) {
      const target = String((e as { meta?: { target?: unknown } }).meta?.target ?? "");
      if ((e as { code?: string }).code !== "P2002") throw e;
      if (target.includes("plateNumber")) return res.status(409).json({ message: "One of those plate numbers is already on another car" });
    }
  }
  if (!created.length) return res.status(409).json({ message: "Please try again" });
  await audit(req.user!.id, "ADD_VEHICLES", undefined, { ...car, quantity, codes: created.map((c) => c.code) });
  nudgeWaitlist();
  nudgeFleetLevel();
  res.status(201).json({ message: `${quantity} car${quantity === 1 ? "" : "s"} added`, vehicles: created });
});

export const updateVehicle = handle<AuthRequest>("updateVehicle", async (req, res) => {
  const v = await prisma.vehicle.findUnique({ where: { id: req.params.id } });
  if (!v) return res.status(404).json({ message: "Car not found" });
  const data = readCar(req.body ?? {}, true);
  if (req.body?.plateNumber !== undefined) data.plateNumber = text(req.body.plateNumber, 20).toUpperCase() || null;
  const status = req.body?.status;
  if (status !== undefined) {
    if (!STATUSES.includes(status)) return res.status(400).json({ message: "Unknown status" });
    data.status = status;
  }
  try {
    await prisma.vehicle.update({ where: { id: v.id }, data });
  } catch (e) {
    if ((e as { code?: string }).code === "P2002") return res.status(409).json({ message: "That plate number is already on another car" });
    throw e;
  }
  let rehome: { moved: number; stuck: string[] } | null = null;
  if (status && status !== "ACTIVE" && v.status === "ACTIVE") rehome = await rehomeBookings(v.id);
  await audit(req.user!.id, "UPDATE_VEHICLE", v.id, { code: v.code, ...req.body });
  nudgeWaitlist();
  nudgeFleetLevel();
  res.json({
    message: rehome
      ? `${v.code} updated. ${rehome.moved} upcoming trip${rehome.moved === 1 ? "" : "s"} moved to other cars${rehome.stuck.length ? `; ${rehome.stuck.length} couldn't be moved (${rehome.stuck.join(", ")}). Admins were alerted.` : "."}`
      : `${v.code} updated`,
    rehome,
  });
});

/** Changes every car of one kind at once (e.g. fixing a colour typo). */
export const updateVehicleGroup = handle<AuthRequest>("updateVehicleGroup", async (req, res) => {
  const from = cleanSpec(req.body?.from);
  if (!from.type || !from.brand || !from.model || !from.color) return res.status(400).json({ message: "Missing fleet" });
  const data = readCar(req.body?.changes ?? {}, true);
  const ids = (await prisma.vehicle.findMany()).filter((v) => matchesSpec(v, from)).map((v) => v.id);
  await prisma.vehicle.updateMany({ where: { id: { in: ids } }, data: data as Prisma.VehicleUpdateManyMutationInput });
  await audit(req.user!.id, "UPDATE_FLEET_GROUP", undefined, { from, changes: req.body?.changes, count: ids.length });
  res.json({ message: `${ids.length} car${ids.length === 1 ? "" : "s"} updated` });
});

export const deleteVehicle = handle<AuthRequest>("deleteVehicle", async (req, res) => {
  const v = await prisma.vehicle.findUnique({ where: { id: req.params.id }, include: { _count: { select: { bookings: true } } } });
  if (!v) return res.status(404).json({ message: "Car not found" });
  // Trip history keeps the car: it's retired instead of deleted.
  if (v._count.bookings > 0) {
    if (v.status !== "RETIRED") await prisma.vehicle.update({ where: { id: v.id }, data: { status: "RETIRED" } });
    const rehome = await rehomeBookings(v.id);
    await audit(req.user!.id, "RETIRE_VEHICLE", v.id, { code: v.code });
    nudgeFleetLevel();
    return res.json({
      message: `${v.code} has trip history, so it was retired instead of deleted.${rehome.moved ? ` ${rehome.moved} upcoming trip(s) moved.` : ""}${rehome.stuck.length ? ` ${rehome.stuck.length} couldn't be moved; admins were alerted.` : ""}`,
      retired: true,
    });
  }
  await prisma.vehicle.delete({ where: { id: v.id } });
  await audit(req.user!.id, "DELETE_VEHICLE", v.id, { code: v.code });
  nudgeFleetLevel();
  res.json({ message: `${v.code} deleted` });
});

export const setVehicleDrivers = handle<AuthRequest>("setVehicleDrivers", async (req, res) => {
  const v = await prisma.vehicle.findUnique({ where: { id: req.params.id } });
  if (!v) return res.status(404).json({ message: "Car not found" });
  const ids: string[] = Array.isArray(req.body?.driverIds) ? [...new Set<string>(req.body.driverIds.filter((x: unknown) => typeof x === "string"))] : [];
  const valid = await prisma.user.findMany({ where: { id: { in: ids }, role: "DRIVER", isDeleted: false }, select: { id: true } });
  if (valid.length !== ids.length) return res.status(400).json({ message: "Only driver accounts can be assigned to a car" });
  await prisma.$transaction([
    prisma.vehicleDriver.deleteMany({ where: { vehicleId: v.id, driverId: { notIn: ids } } }),
    ...ids.map((driverId) => prisma.vehicleDriver.upsert({
      where: { vehicleId_driverId: { vehicleId: v.id, driverId } }, update: {}, create: { vehicleId: v.id, driverId },
    })),
  ]);
  await audit(req.user!.id, "SET_VEHICLE_DRIVERS", v.id, { code: v.code, driverIds: ids });
  res.json({ message: `${ids.length} driver${ids.length === 1 ? "" : "s"} assigned to ${v.code}` });
});

// ── Admin: bookings ────────────────────────────────────────────
export const moveBookingVehicle = handle<AuthRequest>("moveBookingVehicle", async (req, res) => {
  const vehicleId = text(req.body?.vehicleId, 64);
  const booking = await prisma.booking.findUnique({ where: { id: req.params.id } });
  if (!booking) return res.status(404).json({ message: "Booking not found" });
  if (["COMPLETED", "CANCELLED"].includes(booking.status)) return res.status(400).json({ message: "This booking is closed" });
  const car = await prisma.vehicle.findFirst({ where: { id: vehicleId, status: "ACTIVE" } });
  if (!car) return res.status(400).json({ message: "Choose an active car" });
  await prisma.$transaction(async (tx) => {
    await lockFleet(tx);
    const s = await loadSchedule({ db: tx });
    const w = tripWindow(booking);
    if (!isFree(s, car.id, w.start, w.end, [booking.id]))
      throw new FleetError(`${car.code} isn't free for this trip (plus the gap between trips).`, 409, "VEHICLE_UNAVAILABLE");
    await tx.booking.update({ where: { id: booking.id }, data: { vehicleId: car.id } });
  });
  if (booking.driverId)
    await createNotification(booking.driverId, "Car changed", `Booking ${booking.trackingId ?? ""} on ${formatWat(booking.scheduledAt)} now uses ${car.brand} ${car.model} (${car.code}).`, "FLEET_CAR_CHANGED", booking.id);
  await audit(req.user!.id, "MOVE_BOOKING_VEHICLE", car.id, { bookingId: booking.id, from: booking.vehicleId, to: car.id });
  nudgeWaitlist();
  res.json({ message: `Booking moved to ${car.code}` });
});

/** The assigned driver can't do the trip: back to the ride requests. */
export const releaseBookingDriver = handle<AuthRequest>("releaseBookingDriver", async (req, res) => {
  const booking = await prisma.booking.findUnique({ where: { id: req.params.id } });
  if (!booking) return res.status(404).json({ message: "Booking not found" });
  if (booking.status !== "ACCEPTED" || !booking.driverId)
    return res.status(400).json({ message: "Only an accepted trip that hasn't started can go back to the drivers" });
  const done = await prisma.booking.updateMany({
    where: { id: booking.id, status: "ACCEPTED", driverId: booking.driverId },
    data: { status: "AWAITING_DRIVER", driverId: null, acceptedByDriverAt: null },
  });
  if (!done.count) return res.status(409).json({ message: "This trip changed. Please refresh." });
  await prisma.driverProfile.updateMany({ where: { userId: booking.driverId }, data: { isAvailable: true } });
  await createNotification(booking.driverId, "Trip reassigned", `Booking ${booking.trackingId ?? ""} on ${formatWat(booking.scheduledAt)} has been given to another driver.`, "TRIP_RELEASED", booking.id);
  await createNotification(booking.customerId, "Finding you a driver", `We're assigning a new driver for your trip on ${formatWat(booking.scheduledAt)}. Your booking is unchanged.`, "DRIVER_REASSIGNING", booking.id);
  const updated = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
  getIO().to(`user:${booking.driverId}`).emit("booking:updated", updated);
  getIO().to(`user:${booking.customerId}`).emit("booking:updated", updated);
  await dispatchNewRide(updated);
  await audit(req.user!.id, "RELEASE_DRIVER", booking.id, { driverId: booking.driverId });
  res.json({ message: "Trip sent back to drivers" });
});

// ── Customers: what's free ─────────────────────────────────────
type Slot = { scheduledAt: Date; packageType: string | null; duration: string | null; expectedDropoffAt: Date | null };

export function readSlot(body: Record<string, unknown>): Slot {
  const scheduledAt = new Date(String(body.scheduledAt ?? ""));
  if (Number.isNaN(scheduledAt.getTime())) throw new FleetError("Choose a pick-up date and time", 400, "INVALID");
  const packageType = typeof body.packageType === "string" ? body.packageType : null;
  const count = optInt(body.multiDayCount, 1, 60);
  const duration = typeof body.duration === "string" ? body.duration : count ? `${count} Day${count > 1 ? "s" : ""}` : null;
  const drop = body.expectedDropoffAt ? new Date(String(body.expectedDropoffAt)) : null;
  return { scheduledAt, packageType, duration, expectedDropoffAt: drop && !Number.isNaN(drop.getTime()) ? drop : null };
}

export const slotSummary = (slot: Slot) =>
  `${slot.packageType === "Multi-day" ? `${multiDayCount(slot.duration)}-day trip` : slot.packageType ?? "Trip"} · ${formatWat(slot.scheduledAt)}`;

export const getFleetPublicConfig = handle("getFleetPublicConfig", async (_req, res) => {
  const { enforce, selection } = await getFleetConfig();
  res.json({ enforce, selection, types: VEHICLE_TYPES });
});

export const checkAvailability = handle<AuthRequest>("checkAvailability", async (req, res) => {
  const cfg = await getFleetConfig();
  if (!cfg.enforce) return res.json({ enforce: false, selection: false, available: true });
  const slot = readSlot(req.body ?? {});
  const spec: VehicleSpec | undefined = cfg.selection ? cleanSpec(req.body?.vehicleSpec) : undefined;
  const s = await loadSchedule({ bufferMinutes: cfg.bufferMinutes });
  const start = slot.scheduledAt.getTime();
  const end = plannedEnd(slot).getTime();
  const length = tripLengthFor(slot);

  const units = s.vehicles.map((v) => {
    const free = isFree(s, v.id, start, end);
    const from = free ? null : freeFrom(s, v.id, start, end - start);
    return {
      id: v.id, code: v.code, brand: v.brand, model: v.model, type: v.type, color: v.color, seats: v.seats, year: v.year,
      imageUrl: v.imageUrl, free, availableFrom: from ? new Date(from) : null,
    };
  });
  const matching = units.filter((u) => !spec || matchesSpec(u as never, spec));
  const freeCount = matching.filter((u) => u.free).length;
  const suggested = freeCount ? null : earliestSlot(s, start, length, spec);
  res.json({
    enforce: true,
    selection: cfg.selection,
    available: freeCount > 0,
    freeCount,
    suggestedAt: suggested ? new Date(suggested) : null,
    bufferMinutes: cfg.bufferMinutes,
    // The car list is only for choosing a car; plates and drivers stay private.
    units: cfg.selection ? units : undefined,
  });
});

// ── Customers: saved requests ──────────────────────────────────
export const saveWaitlist = handle<AuthRequest>("saveWaitlist", async (req, res) => {
  const payload = req.body?.payload;
  if (!payload || typeof payload !== "object") return res.status(400).json({ message: "Missing booking details" });
  const slot = readSlot(payload);
  if (slot.scheduledAt.getTime() < Date.now() + 2 * 60 * 60 * 1000)
    return res.status(400).json({ message: "Pick-up must be at least 2 hours away to save it." });
  const open = await prisma.fleetWaitlist.count({ where: { userId: req.user!.id, status: { in: ["WAITING", "NOTIFIED"] } } });
  if (open >= 5) return res.status(400).json({ message: "You can save up to 5 trips at a time. Remove one first." });
  const cfg = await getFleetConfig();
  const s = cfg.enforce ? await loadSchedule({ bufferMinutes: cfg.bufferMinutes }) : null;
  const suggested = s ? earliestSlot(s, slot.scheduledAt.getTime(), tripLengthFor(slot), cfg.selection ? cleanSpec(payload.vehicleSpec) : undefined) : null;
  const entry = await prisma.fleetWaitlist.create({
    data: {
      userId: req.user!.id,
      scheduledAt: slot.scheduledAt,
      endsAt: plannedEnd(slot),
      summary: slotSummary(slot),
      payload: JSON.parse(JSON.stringify(payload)),
      suggestedAt: suggested ? new Date(suggested) : null,
    },
  });
  nudgeWaitlist();
  res.status(201).json({ message: "Saved. We'll tell you as soon as a car is free.", entry });
});

export const listWaitlist = handle<AuthRequest>("listWaitlist", async (req, res) => {
  const entries = await prisma.fleetWaitlist.findMany({
    where: { userId: req.user!.id, status: { in: ["WAITING", "NOTIFIED"] }, scheduledAt: { gt: new Date() } },
    orderBy: { scheduledAt: "asc" },
    select: { id: true, status: true, scheduledAt: true, summary: true, suggestedAt: true, notifiedAt: true, createdAt: true },
  });
  res.json(entries);
});

export const cancelWaitlist = handle<AuthRequest>("cancelWaitlist", async (req, res) => {
  const done = await prisma.fleetWaitlist.updateMany({
    where: { id: req.params.id, userId: req.user!.id, status: { in: ["WAITING", "NOTIFIED"] } },
    data: { status: "CANCELLED" },
  });
  if (!done.count) return res.status(404).json({ message: "Saved trip not found" });
  res.json({ message: "Saved trip removed" });
});

/** Loads a saved request for booking; the booking route then runs as normal. */
export async function waitlistPayload(id: string, userId: string) {
  const entry = await prisma.fleetWaitlist.findFirst({ where: { id, userId, status: { in: ["WAITING", "NOTIFIED"] } } });
  if (!entry) throw new FleetError("This saved trip is no longer open.", 404, "WAITLIST_CLOSED");
  return { ...(entry.payload as Record<string, unknown>), waitlistId: entry.id };
}

export { checkFleetLevel, fleetLevel };
