// Flight numbers on airport schedules: looking a flight up while booking,
// changing it on a booking, and the admin's "check now". The background
// checks live in lib/flights/flightMonitor.ts.

import { Request, Response } from "express";
import prisma from "../lib/prisma";
import { AuthRequest } from "../middlewares/auth.middleware";
import { PH_AIRPORTS } from "../lib/airports";
import { FlightLookupError, flightTrackingConfigured } from "../lib/flights/aerodatabox";
import { displayFlightNumber, FlightDirection, normalizeFlightNumber } from "../lib/flights/flightStatus";
import { checkBookingFlight, lookupFlight, publicFlight, snapshotFields } from "../lib/flights/flightMonitor";

const handle =
  <R extends Request>(name: string, fn: (req: R, res: Response) => Promise<unknown>) =>
  async (req: Request, res: Response) => {
    try {
      await fn(req as R, res);
    } catch (e) {
      if (e instanceof FlightLookupError) {
        const status = e.code === "RATE_LIMITED" ? 429 : 503;
        return res.status(status).json({ code: `FLIGHT_${e.code}`, message: e.message });
      }
      console.error(`${name} error:`, e instanceof Error ? e.message : e);
      res.status(500).json({ message: "Server error" });
    }
  };

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

/** The direction an airport service expects: a pick-up meets an arriving flight. */
export const expectedDirection = (airportService: unknown): FlightDirection | undefined =>
  airportService === "AIRPORT_PICKUP" ? "ARRIVAL" : airportService === "AIRPORT_DROPOFF" ? "DEPARTURE" : undefined;

/** Airports to choose from, and whether flight tracking is switched on. */
export const getAirports = handle("getAirports", async (_req, res) => {
  res.json({ airports: PH_AIRPORTS, flightTracking: flightTrackingConfigured() });
});

/** Booking form: what we know about this flight. */
export const lookupFlightForBooking = handle<AuthRequest>("lookupFlightForBooking", async (req, res) => {
  const number = normalizeFlightNumber(req.body?.flightNumber);
  if (!number) return res.status(400).json({ message: "Enter a flight number like P4 7191." });
  if (!isDate(req.body?.date)) return res.status(400).json({ message: "Choose the flight date first." });
  if (!flightTrackingConfigured())
    return res.json({ configured: false, found: false, number: displayFlightNumber(number) });

  const prefer = expectedDirection(req.body?.airportService);
  const r = await lookupFlight(number, req.body.date, { prefer, terminalId: req.body?.terminalId });
  if (!r.found)
    return res.json({
      configured: true,
      found: false,
      number: displayFlightNumber(number),
      message: r.notHere
        ? "This flight doesn't land at or leave from Port Harcourt on that date. Check the number and date."
        : "We couldn't find this flight on that date. Check the number and date. You can still book.",
    });

  const flight = publicFlight(r.snapshot);
  const warning =
    prefer && prefer !== r.snapshot.direction
      ? prefer === "ARRIVAL"
        ? "This flight leaves Port Harcourt. An airport pick-up is for a flight that lands in Port Harcourt."
        : "This flight lands in Port Harcourt. An airport drop-off is for a flight that leaves Port Harcourt."
      : r.snapshot.state === "CANCELLED"
        ? "This flight is showing as cancelled."
        : null;
  res.json({ configured: true, found: true, number: flight.number, flight, warning });
});

/**
 * Saves a flight on a booking (customer or admin). An empty number removes it.
 * The flight is checked straight away when tracking is on.
 */
async function saveFlight(bookingId: string, numberInput: unknown, dateInput: unknown) {
  if (numberInput == null || numberInput === "") {
    await prisma.booking.update({
      where: { id: bookingId },
      data: {
        flightNumber: null, flightDate: null, flightDirection: null, flightAirline: null, flightRoute: null, flightState: null,
        flightScheduledAt: null, flightEstimatedAt: null, flightTerminal: null, flightVerified: false, flightCheckedAt: null,
        flightNextCheckAt: null, flightNote: null,
      },
    });
    return { message: "Flight removed" };
  }
  const number = normalizeFlightNumber(numberInput);
  if (!number) throw Object.assign(new Error("Enter a flight number like P4 7191."), { status: 400 });
  if (!isDate(dateInput)) throw Object.assign(new Error("Enter the flight date."), { status: 400 });
  await prisma.booking.update({
    where: { id: bookingId },
    data: {
      flightNumber: number, flightDate: dateInput, flightVerified: false, flightState: null, flightEstimatedAt: null,
      flightNextCheckAt: new Date(), flightNote: null,
    },
  });
  if (flightTrackingConfigured()) await checkBookingFlight(bookingId, { quietFirst: true }).catch(() => {});
  return { message: `Flight ${displayFlightNumber(number)} saved` };
}

const CLOSED = ["COMPLETED", "CANCELLED"];

/** Customer: change the flight on their own airport booking. */
export const updateBookingFlight = handle<AuthRequest>("updateBookingFlight", async (req, res) => {
  const b = await prisma.booking.findFirst({ where: { id: req.params.id, customerId: req.user!.id } });
  if (!b) return res.status(404).json({ message: "Booking not found" });
  if (b.packageType !== "Airport Schedule") return res.status(400).json({ message: "Only airport schedules have a flight." });
  if (CLOSED.includes(b.status)) return res.status(400).json({ message: "This booking is closed." });
  try {
    const r = await saveFlight(b.id, req.body?.flightNumber, req.body?.flightDate);
    const booking = await prisma.booking.findUnique({ where: { id: b.id } });
    res.json({ ...r, booking });
  } catch (e: any) {
    if (e?.status === 400) return res.status(400).json({ message: e.message });
    throw e;
  }
});

/** Admin: set or change a booking's flight. */
export const adminUpdateBookingFlight = handle<AuthRequest>("adminUpdateBookingFlight", async (req, res) => {
  const b = await prisma.booking.findUnique({ where: { id: req.params.id } });
  if (!b) return res.status(404).json({ message: "Booking not found" });
  try {
    res.json(await saveFlight(b.id, req.body?.flightNumber, req.body?.flightDate));
  } catch (e: any) {
    if (e?.status === 400) return res.status(400).json({ message: e.message });
    throw e;
  }
});

/** Admin: check a booking's flight now. */
export const adminCheckBookingFlight = handle<AuthRequest>("adminCheckBookingFlight", async (req, res) => {
  const b = await prisma.booking.findUnique({ where: { id: req.params.id } });
  if (!b?.flightNumber) return res.status(400).json({ message: "This booking has no flight number." });
  if (!flightTrackingConfigured()) return res.status(503).json({ message: "Flight tracking isn't set up yet (AERODATABOX_API_KEY)." });
  const r = await checkBookingFlight(b.id);
  if ("error" in r && r.error) return res.status(503).json({ message: r.error });
  const after = await prisma.booking.findUnique({ where: { id: b.id } });
  res.json({
    message: after?.flightVerified ? `Checked: ${after.flightState?.toLowerCase().replace("_", " ")}` : "The flight wasn't found on that date.",
    change: r.change,
  });
});

/** Fields a new booking gets from the flight entered on the form (best effort: never blocks a booking). */
export async function flightFieldsForNewBooking(body: Record<string, unknown>, packageType: unknown) {
  if (packageType !== "Airport Schedule") return {};
  const number = normalizeFlightNumber(body.flightNumber);
  if (!number || !isDate(body.flightDate)) return {};
  const base = { flightNumber: number, flightDate: body.flightDate as string, flightNextCheckAt: new Date() };
  if (!flightTrackingConfigured()) return base;
  try {
    const r = await lookupFlight(number, body.flightDate as string, {
      prefer: expectedDirection(body.airportService),
      terminalId: typeof body.airportTerminal === "string" ? body.airportTerminal : null,
    });
    // Stored as already checked, so the first background check only reports real changes.
    return r.found ? { ...base, ...snapshotFields(r.snapshot) } : base;
  } catch {
    return base;
  }
}
