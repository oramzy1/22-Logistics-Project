// backend/src/controllers/booking.controller.ts

import crypto from "crypto";
import { Prisma } from "@prisma/client";
import { Response } from "express";
import { createNotification, notifyAdmins } from "../lib/notifications";
import { getSwitch, VERIFY_FIRST_MESSAGE } from "../lib/appSwitches";
import {
  initializeTransaction,
  PaystackInitData,
  PaystackVerifyData,
  verifyTransaction,
} from "../lib/paystack";
import { describeShortfall, isPaidInFull, toKobo } from "../lib/paymentAmount";
import prisma from "../lib/prisma";
import { AuthRequest } from "../middlewares/auth.middleware";
import { getIO, emitToAdmin } from "../lib/socket";
import { describeMultiDayFuel, getFuelPrices, getFuelSettings, getPackagePrices, resolveMultiDayFuel } from "../lib/getPrices";
import { sendAdminNewBookingEmail } from "../lib/email.service";
import { checkAndGrantMilestonePromo } from "../lib/promoMilestones";
import { combineLocationPricing, computeBookingPrice, PricingError } from "../lib/pricing";
import { calculatePromoDiscount, PromoError } from "../lib/promo";
import { recordPromoUsage } from "./admin.controller";
import { serviceSummary } from "../lib/tripLabels";
import { generateTrackingId, isUniqueViolation } from "../lib/ids";
import {
  computeLocationFees,
  LocationFeeError,
  parseLegacyLocationNotes,
} from "../lib/locationFees";
import { getInterstateRateMap } from "../lib/interstateRates";
import { assertServiceable, getBlockedAreas, ServiceAreaError } from "../lib/serviceAreas";
import { getBusinessContext, isBusinessProfileComplete, memberSpendThisMonth, resolveTripProfile } from "../lib/business";
import { withinOperatingHours } from "../lib/operatingHours";
import {
  cleanSpec, earliestSlot, FleetError, getFleetConfig, isFree, loadSchedule, lockFleet, pickVehicle, plannedEnd, sameKind,
  tripLengthFor, VehicleSpec,
} from "../lib/fleet";
import { dispatchNewRide, nudgeFleetLevel, nudgeWaitlist } from "../lib/fleetDispatch";
import { waitlistPayload } from "./fleet.controller";
import { flightFieldsForNewBooking } from "./flight.controller";
import { findTerminal } from "../lib/airports";


const ADVANCE_BOOKING_HOURS = 2;

function hoursForPackage(packageType?: string | null) {
  if (!packageType) return null;
  if (packageType.includes("3")) return 3;
  if (packageType.includes("6")) return 6;
  if (packageType.includes("10")) return 10;
  if (packageType.toLowerCase().includes("airport")) return 3;
  return null;
}



export const archiveTripMessages = async (bookingId: string) => {
  await prisma.tripMessages.updateMany({
    where: { bookingId },
    data: { archivedAt: new Date() },
  });
};

export const createBooking = async (req: AuthRequest, res: Response) => {
  try {
    const {
      pickupAddress,
      dropoffAddress,
      pickupLat,
      pickupLng,
      dropoffLat,
      dropoffLng,
      scheduledAt,
      packageType,
      duration,
      notes,
      totalAmount: clientTotal,
      pickupDate,
      pickupTime,
      pickupLGA,
      dropoffLGA,
      interstateState,
      interstateLGA,
       addOnKeys, fueling, customExtra, airportService,
       multiDayTripType, expectedDropoffAt, promoCode,
       multiDayCount,
      tripDirection,
      tripProfile,
      addOns: legacyAddOns,
    } = req.body;

    const customerId = req.user!.id;

    const customer = await prisma.user.findUnique({
      where: { id: customerId },
      select: { email: true, name: true, role: true, isVerified: true },
    });
    if (!customer) return res.status(404).json({ message: "User not found" });
    if (!customer.isVerified && (await getSwitch("require_email_verification")))
      return res.status(403).json({ code: "EMAIL_NOT_VERIFIED", message: `${VERIFY_FIRST_MESSAGE} Then you can book.` });

    // Company owner, or staff booking a Company Trip: a company schedule.
    // Staff can also book a Personal Trip, which the company never sees.
    const profile = resolveTripProfile(await getBusinessContext(customerId), tripProfile);
    if (profile.error) return res.status(403).json({ message: profile.error });
    const business = profile.business;
    const rideType = customer.role === "BUSINESS" || business ? "BUSINESS" : "INDIVIDUAL";
    const pickupAt = new Date(scheduledAt);
const minPickupAt = new Date(Date.now() + ADVANCE_BOOKING_HOURS * 60 * 60 * 1000);

if (Number.isNaN(pickupAt.getTime())) {
  return res.status(400).json({ message: "Invalid pick-up time" });
}

if (pickupAt < minPickupAt) {
  return res.status(400).json({
    message: "Pick-up time must be at least 2 hours from now.",
  });
}

if (!withinOperatingHours(pickupAt)) {
  return res.status(400).json({
    message: "Pick-up time must be between 7:00 AM and 10:00 PM.",
  });
}

const rideHours = hoursForPackage(packageType);
if (rideHours) {
  const endsAt = new Date(pickupAt.getTime() + rideHours * 60 * 60 * 1000);
  if (!withinOperatingHours(endsAt)) {
    return res.status(400).json({
      message: "This ride would end after 10:00 PM. Please choose an earlier pick-up time.",
    });
  }
}

    // ── INTERSTATE PRICE EVALUATION ──
    // let finalAmount = 0;
    // if (outsidePH) {
    //   // If interstate, we trust the dynamic price passed by the frontend
    //   if (!clientTotal)
    //     return res
    //       .status(400)
    //       .json({ message: "Interstate trips require a dynamic total amount" });
    //   // finalAmount = clientTotal;
    // } else {
    //   // Local PH pricing evaluation
    //   const PACKAGE_PRICES = await getPackagePrices();
    //   // const FUEL_PRICES = await getFuelPrices();
    //   const basePrice = PACKAGE_PRICES[packageType] ?? 0;
    //   if (!basePrice)
    //     return res
    //       .status(400)
    //       .json({ message: "Invalid package type or custom pricing required" });


    //   // const fuelAllowance = FUEL_PRICES[packageType] ?? 0;
    //   // const MAX_EXTRAS = 20000 + fuelAllowance;
    //   // finalAmount =
    //   //   clientTotal &&
    //   //   clientTotal >= basePrice &&
    //   //   clientTotal <= basePrice + MAX_EXTRAS
    //   //     ? clientTotal
    //   //     : basePrice;
    // }

        // ── SERVER-SIDE PRICING ──
    // Legacy app builds send add-on labels only; map them to catalogue keys.
    let keys: string[] = Array.isArray(addOnKeys) ? addOnKeys : [];
    let wantsFuel = !!fueling;
    if (!Array.isArray(addOnKeys) && Array.isArray(legacyAddOns)) {
      const found = await prisma.addOn.findMany({ where: { label: { in: legacyAddOns }, isActive: true } });
      keys = found.map((a) => a.key);
      wantsFuel = legacyAddOns.some((a: string) => a.toLowerCase().includes("fuel"));
    }

    let price;
    try {
         price = await computeBookingPrice({
        packageType, airportService, addOnKeys: keys, fueling: wantsFuel, customExtra,
        multiDayCount: multiDayCount ?? parseInt(String(duration), 10),
      });
    } catch (e) {
      if (e instanceof PricingError) return res.status(400).json({ message: e.message });
      throw e;
    }

    // Location surcharges are computed here, never taken from the client.
    // Older app builds only describe the locations in `notes`; parse that format.
    let location;
    try {
      const hasStructured = [pickupLGA, dropoffLGA, interstateState].some((v) => v != null);
      location = computeLocationFees(
        hasStructured
          ? { pickupLGA, dropoffLGA, interstateState }
          : parseLegacyLocationNotes(notes),
        await getInterstateRateMap(),
        // Interstate surcharge is per day of a multi-day schedule.
        packageType === "Multi-day" ? price.days : 1,
      );
    } catch (e) {
      if (e instanceof LocationFeeError) return res.status(400).json({ message: e.message });
      throw e;
    }

    // Destinations switched off in the admin dashboard can't be booked.
    try {
      assertServiceable(await getBlockedAreas(), {
        ...location,
        interstateLGA: typeof interstateLGA === "string" ? interstateLGA : null,
      });
    } catch (e) {
      if (e instanceof ServiceAreaError) return res.status(400).json({ message: e.message });
      throw e;
    }
    // Multi-day INTER-STATE uses the state's daily rate instead of the base rate.
    const combined = combineLocationPricing(price, location, packageType);
    const items = combined.items;
    let preDiscountTotal = combined.total;
    let fuelAddOnAmount = price.fuelAddOnAmount;
    let fuelLitres = price.fuelLitres;
    const addOnLabels = [...price.labels];

    // Multi-day fuel = 2 × admin one-way litres (there and back) + daily
    // allowance × days. A 1-day intra-state ONE-WAY drop-off must include fuel
    // (journey only, no daily allowance); otherwise fuel is an optional add-on. Older app builds send no tripDirection: optional.
    const direction = tripDirection === "ONE_WAY" || tripDirection === "ROUND_TRIP" ? tripDirection : null;
    if (packageType === "Multi-day") {
      const mandatory = !location.interstateState && price.days === 1 && direction === "ONE_WAY";
      if (mandatory || wantsFuel) {
        const q = resolveMultiDayFuel(await getFuelSettings(), {
          pickupLGA: location.pickupLGA, dropoffLGA: location.dropoffLGA, interstateState: location.interstateState,
          days: price.days, oneWay: mandatory,
        });
        if (q.litres) {
          const label = mandatory ? "Fueling (Required: one-way)" : "Fueling (Pre-paid)";
          items.push({
            key: "fuel",
            label,
            amount: q.amount,
            detail: describeMultiDayFuel(q),
          });
          preDiscountTotal += q.amount;
          fuelAddOnAmount = q.amount;
          fuelLitres = q.litres;
          addOnLabels.push(label);
        } else if (!mandatory) {
          return res.status(400).json({ message: "Pre-paid fueling is not yet available for this destination. Please deselect it to continue." });
        } // mandatory but not configured by admin yet: proceed without fuel
      }
    }

    let discountAmount = 0;
    let appliedPromo: string | null = null;
    if (promoCode) {
      try {
        // Same base the app's promo preview uses (/promo/validate gets the full total).
        const r = await calculatePromoDiscount(promoCode, customerId, preDiscountTotal);
        discountAmount = r.discountAmount;
        appliedPromo = r.code;
      } catch (e) {
        if (e instanceof PromoError) return res.status(e.status).json({ message: e.message });
        throw e;
      }
    }

    // The server total is what gets charged; the app shows it on the
    // confirmation screen before payment. A differing client total is only logged.
    const finalAmount = preDiscountTotal - discountAmount;

    // Staff monthly spending limit set by the company.
    if (business?.memberId && business.monthlyLimit != null) {
      const spent = await memberSpendThisMonth(business.memberId);
      if (spent + finalAmount > business.monthlyLimit) {
        const left = Math.max(0, business.monthlyLimit - spent);
        return res.status(403).json({
          message: `This schedule (₦${finalAmount.toLocaleString("en-NG")}) is above your remaining company allowance for this month (₦${left.toLocaleString("en-NG")}). Please contact your company administrator, or schedule this as a Personal Trip.`,
        });
      }
    }
    if (clientTotal != null && Math.round(Number(clientTotal)) !== Math.round(finalAmount)) {
      console.warn(
        `Booking price differs from app (customer ${customerId}): app ₦${clientTotal}, server ₦${finalAmount}`,
      );
    }

    // ── FLEET ──
    // With the fleet check on, a car must be free for the whole trip (plus the
    // gap between trips). Checked here, before payment starts, and again under
    // a lock when the booking is saved, so two people can't take the last car.
    const fleet = await getFleetConfig();
    const tripEnd = plannedEnd({ scheduledAt: pickupAt, packageType, duration: duration ?? (multiDayCount ? String(multiDayCount) : null), expectedDropoffAt: expectedDropoffAt ? new Date(expectedDropoffAt) : null });
    const chosenVehicleId = fleet.selection && typeof req.body.vehicleId === "string" ? req.body.vehicleId : null;
    let chosenSpec: VehicleSpec | undefined = fleet.selection ? cleanSpec(req.body.vehicleSpec) : undefined;
    if (chosenSpec && !chosenSpec.type && !chosenSpec.brand && !chosenSpec.model && !chosenSpec.color) chosenSpec = undefined;
    const pickCar = async (db?: Prisma.TransactionClient) => {
      const s = await loadSchedule({ db, bufferMinutes: fleet.bufferMinutes });
      const start = pickupAt.getTime(), end = tripEnd.getTime();
      let spec = chosenSpec;
      if (chosenVehicleId) {
        const car = s.vehicles.find((v) => v.id === chosenVehicleId);
        if (!car) throw new FleetError("That car is no longer available. Please choose another.", 409, "VEHICLE_UNAVAILABLE");
        if (isFree(s, car.id, start, end)) return { car, chosen: true };
        // Taken meanwhile: an identical car will do.
        spec = { type: car.type, brand: car.brand, model: car.model, color: car.color };
        const twin = s.vehicles.find((v) => v.id !== car.id && sameKind(v, car) && isFree(s, v.id, start, end));
        if (twin) return { car: twin, chosen: true };
      }
      const car = pickVehicle(s, start, end, { spec });
      if (car) return { car, chosen: !!spec };
      const next = earliestSlot(s, start, tripLengthFor({ scheduledAt: pickupAt, packageType, duration: duration ?? null, expectedDropoffAt: expectedDropoffAt ? new Date(expectedDropoffAt) : null }), spec);
      throw new FleetError(
        spec
          ? "No car of that kind is free for this time. Choose another car or time, or save this trip and we'll tell you when one frees up."
          : "No cars are free for this time slot. Choose another time, or save this trip and we'll tell you as soon as one frees up.",
        409,
        chosenVehicleId || spec ? "VEHICLE_UNAVAILABLE" : "FLEET_UNAVAILABLE",
        { suggestedAt: next ? new Date(next) : null, waitlist: true },
      );
    };
    if (fleet.enforce) {
      try {
        await pickCar();
      } catch (e) {
        if (e instanceof FleetError) return res.status(e.status).json({ code: e.code, message: e.message, ...e.extra });
        throw e;
      }
    }

    // Airport schedules: the terminal chosen, the stop in the middle of a round
    // trip, and the flight (looked up now; never blocks the booking).
    const isAirport = packageType === "Airport Schedule";
    const terminal = isAirport ? findTerminal(req.body.airportTerminal) : null;
    if (isAirport && req.body.airportTerminal != null && !terminal)
      return res.status(400).json({ message: "Please choose an airport from the list." });
    const viaAddress = isAirport && typeof req.body.viaAddress === "string" && req.body.viaAddress.trim() ? req.body.viaAddress.trim().slice(0, 300) : null;
    const flightFields = await flightFieldsForNewBooking(req.body, packageType);

    const paymentRef = `22LOG-${Date.now()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

    // Unique, CSPRNG tracking id, e.g. LOG-48213907
    let trackingId = await generateTrackingId();

    let paystackData: PaystackInitData;
    try {
      paystackData = await initializeTransaction(
        customer.email,
        toKobo(finalAmount),
        { customerId, packageType },
        paymentRef,
        ["card"],
      );
    } catch (paystackError) {
      console.error(
        "Paystack init failed:",
        paystackError instanceof Error ? paystackError.message : paystackError,
      );
      return res.status(502).json({ message: "Payment gateway unavailable." });
    }

    // const safeAddOns: string[] = Array.isArray(addOns)
    //   ? addOns.filter((item) => typeof item === "string")
    //   : [];

      // const hasFuelAddOn = safeAddOns.some((a) => a.toLowerCase().includes("fuel"));
      // const fuelAddOnAmount = hasFuelAddOn ? (FUEL_PRICES[packageType] ?? 0) : null;


    const insertBooking = (db: Prisma.TransactionClient | typeof prisma = prisma, car?: { id: string; chosen: boolean }) => db.booking.create({
      data: {
        vehicleId: car?.id ?? null,
        vehicleChosen: car?.chosen ?? false,
        plannedEndAt: tripEnd,
        customerId,
        pickupAddress,
        dropoffAddress,
        pickupLat,
        pickupLng,
        dropoffLat,
        dropoffLng,
        scheduledAt: new Date(scheduledAt), // Frontend passes full ISO Date string here
        packageType,
        // Multi-day trip direction is recorded in the duration text, so drivers
        // and admins see e.g. "1 Day · One-way" without a schema change.
        duration: duration
          ? `${String(duration).replace(/ · (One-way|Round trip)$/, "")}${direction && packageType === "Multi-day" ? ` · ${direction === "ONE_WAY" ? "One-way" : "Round trip"}` : ""}`
          : null,
        notes,
        totalAmount: finalAmount,
        paymentRef,
        status: "PENDING",
        paymentStatus: "UNPAID",
        trackingId,
        pickupDate,
        pickupTime,
        outsidePH: location.outsidePH,
        addOns: addOnLabels,
        rideType,
        fuelAddOnAmount,
        fuelLitres,
        businessId: business?.businessId ?? null,
        memberId: business?.memberId ?? null,
        department: business?.department ?? null,
        airportService: packageType === "Airport Schedule" ? airportService : null,
        airportTerminal: terminal?.id ?? null,
        viaAddress,
        ...flightFields,
        multiDayTripType: multiDayTripType ?? null,
        expectedDropoffAt: expectedDropoffAt ? new Date(expectedDropoffAt) : null,
        promoCode: appliedPromo,
        discountAmount,
      },
    });
    // The pre-check can race with a concurrent booking; the unique index decides.
    const save = () =>
      fleet.enforce
        ? prisma.$transaction(async (tx) => {
            await lockFleet(tx);
            const { car, chosen } = await pickCar(tx);
            return insertBooking(tx, { id: car.id, chosen });
          })
        : insertBooking();
    let booking;
    try {
      try {
        booking = await save();
      } catch (e) {
        if (!isUniqueViolation(e, "trackingId")) throw e;
        trackingId = await generateTrackingId();
        booking = await save();
      }
    } catch (e) {
      if (e instanceof FleetError) return res.status(e.status).json({ code: e.code, message: e.message, ...e.extra });
      throw e;
    }
    if (typeof req.body.waitlistId === "string")
      await prisma.fleetWaitlist.updateMany({ where: { id: req.body.waitlistId, userId: customerId }, data: { status: "BOOKED" } });
    if (fleet.enforce) nudgeFleetLevel();

    await prisma.booking.update({
      where: { id: booking.id },
      data: { paystackAccessCode: paystackData.access_code },
    });

    res.status(201).json({
      booking,
      pricing: {
        items,
        subtotal: preDiscountTotal,
        interstateFee: location.interstateFee,
        outOfLGAFee: 0, // no longer charged; kept for older app builds
        discountAmount,
        totalAmount: finalAmount,
      },
      payment: {
        authorizationUrl: paystackData.authorization_url,
        accessCode: paystackData.access_code,
        reference: paymentRef,
      },
    });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const getBookings = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    // Business owners keep two records: Business Mode shows business trips,
    // Individual Mode shows personal ones. Trips under way always show, so
    // switching mode mid-trip never hides the ride being tracked.
    const me = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true, businessProfile: { select: { companyName: true, companyEmail: true, companyAddress: true, companyPhone: true } } },
    });
    const modeFilter: Prisma.BookingWhereInput = isBusinessProfileComplete(me?.businessProfile)
      ? {
          OR: [
            { rideType: me?.role === "BUSINESS" ? "BUSINESS" : "INDIVIDUAL" },
            { status: { in: ["AWAITING_DRIVER", "ACCEPTED", "ARRIVED", "IN_PROGRESS"] } },
          ],
        }
      : {};
    const bookings = await prisma.booking.findMany({
      where: {
        customerId: userId,
        ...modeFilter,
        NOT: {
          AND: [
            { paymentStatus: "UNPAID" },
            { createdAt: { lt: new Date(Date.now() - 30 * 60 * 1000) } },
          ],
        },
      },
      orderBy: { createdAt: "desc" },
      include: {
        // The fleet car on this trip (customers see it instead of the driver's own car).
        vehicle: { select: { code: true, brand: true, model: true, type: true, color: true, plateNumber: true } },
        driver: {
          select: {
            id: true,
            name: true,
            phone: true,
            avatarUrl: true,
            driverProfile: {
              select: {
                brandModel: true,
                vehicleColor: true,
                plateNumber: true,
                rating: true,
                acceptanceRate: true,
                totalTrips: true,
              },
            },
          },
        },
        extensions: {
          orderBy: { createdAt: "asc" },
        },
        upgrade: true,
        stops: { orderBy: { createdAt: "asc" } },
        business: { select: { companyName: true } },
      },
    });
    res.json(bookings);
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const getBookingById = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const booking = await prisma.booking.findFirst({
      where: { id, customerId: req.user!.id },
      include: {
        // The fleet car on this trip (customers see it instead of the driver's own car).
        vehicle: { select: { code: true, brand: true, model: true, type: true, color: true, plateNumber: true } },
        driver: {
          select: {
            id: true,
            name: true,
            phone: true,
            avatarUrl: true,
            driverProfile: {
              select: {
                brandModel: true,
                vehicleColor: true,
                plateNumber: true,
                rating: true,
                acceptanceRate: true,
                totalTrips: true,
              },
            },
          },
        },
        extensions: {
          orderBy: { createdAt: "asc" },
        },
        upgrade: true,
        stops: { orderBy: { createdAt: "asc" } },
      },
    });
    if (!booking) return res.status(404).json({ message: "Booking not found" });
    res.json(booking);
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const cancelBooking = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const booking = await prisma.booking.findFirst({
      where: { id, customerId: req.user!.id },
    });

    if (!booking) return res.status(404).json({ message: "Booking not found" });
    if (["IN_PROGRESS", "COMPLETED"].includes(booking.status)) {
      return res.status(400).json({ message: "Cannot cancel this booking" });
    }

    const updated = await prisma.booking.update({
      where: { id },
      data: { status: "CANCELLED" },
    });

    await archiveTripMessages(updated.id);

    if (booking.driverId) {
      await prisma.driverProfile.update({
        where: { userId: booking.driverId },
        data: { isAvailable: true },
      });
      getIO().to(`user:${booking.driverId}`).emit("booking:updated", updated);
    } else {
      getIO().to(`drivers:available`).emit("ride:removed", booking.id);
    }

    await createNotification(
      req.user!.id,
      "Booking Cancelled",
      `Your booking for ${booking.packageType} has been cancelled.`,
      "BOOKING_CANCELLED",
      id,
    );

    res.json({ message: "Booking cancelled" });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};


export const verifyPayment = async (req: AuthRequest, res: Response) => {
  try {
    const { reference } = req.params;


    const booking = await prisma.booking.findFirst({
      where: {
        OR: [{ paymentRef: reference }, { id: reference }],
        customerId: req.user!.id,
      },
      include: { customer: { select: { name: true } } },
    });

    if (!booking) return res.status(404).json({ message: "Booking not found" });

    // Already updated (by webhook or previous verify call)
    if (booking.paymentStatus === "PAID") {
      return res.json({ message: "Payment already verified", booking });
    }

    if (!booking.paymentRef) {
      return res
        .status(400)
        .json({ message: "Booking has no payment reference" });
    }

    // Retry verifying with Paystack up to 5 times with backoff
    let paystackData: PaystackVerifyData | null = null;
    for (let attempt = 1; attempt <= 5; attempt++) {
      paystackData = await verifyTransaction(booking.paymentRef); // no const here - assign to outer variable

      if (paystackData.status === "success") break;

      if (attempt < 5) {
        await new Promise((r) => setTimeout(r, attempt * 1000));
      }
    }

    if (paystackData?.status === "success") {
      if (!isPaidInFull(paystackData, booking.totalAmount)) {
        console.error(`Booking ${booking.id} amount mismatch: ${describeShortfall(paystackData, booking.totalAmount)}`);
        return res.status(400).json({ message: "Payment amount does not match the booking total." });
      }
      const updated = await finalizeBookingPayment(booking.id);
      if (!updated) {
        const current = await prisma.booking.findUnique({ where: { id: booking.id } });
        return res.json({ message: "Payment already verified", booking: current });
      }
      return res.json({ message: "Payment verified", booking: updated });
    }

    console.error(
      "All verify attempts failed. Final status:",
      paystackData?.status,
    );
    return res.status(400).json({
      message: "Payment not successful after retries",
      status: paystackData?.status,
    });
  } catch (error) {
    console.error("Verify payment error:", error);
    res.status(500).json({ message: "Server error", error });
  }
}; 

/**
 * Moves a booking from UNPAID to PAID/AWAITING_DRIVER and runs the post-payment
 * lifecycle: driver pool dispatch, promo usage, admin alerts, customer notification.
 * Idempotent: shared by the in-app verify endpoint and the Paystack webhook, and only
 * the call that performs the UNPAID -> PAID transition runs side effects.
 * Returns the updated booking, or null if it was already finalized.
 */
export async function finalizeBookingPayment(bookingId: string) {
  const claimed = await prisma.booking.updateMany({
    where: { id: bookingId, paymentStatus: "UNPAID" },
    data: { paymentStatus: "PAID", status: "AWAITING_DRIVER" },
  });
  if (claimed.count === 0) return null;

  const updated = await prisma.booking.findUniqueOrThrow({
    where: { id: bookingId },
    include: {
      customer: { select: { name: true, email: true } },
    },
  });
  const service = serviceSummary(updated);

  if (updated.promoCode)
    await recordPromoUsage(updated.promoCode, updated.customerId, updated.id, updated.discountAmount ?? 0);

  try {
    // Full booking row goes to the drivers who should see it (lib/fleetDispatch.ts).
    await dispatchNewRide(updated);
  } catch (err) {
    console.log("Ride dispatch failed:", err);
  }

  emitToAdmin("admin:new_booking", {
    bookingId: updated.id,
    amount: updated.totalAmount,
    rideType: updated.rideType,
    packageType: updated.packageType,
    airportService: updated.airportService,
    multiDayTripType: updated.multiDayTripType,
    service,
    customerName: updated.customer?.name,
  });

  const admins = await prisma.user.findMany({
    where: { role: "ADMIN", isActive: true },
    select: { email: true },
  });
  admins.forEach((a) =>
    sendAdminNewBookingEmail(
      a.email,
      updated.customer?.name ?? "Customer",
      updated.trackingId ?? updated.id,
      updated.packageType ?? "-",
      updated.pickupAddress,
      updated.dropoffAddress,
      updated.scheduledAt,
      updated.totalAmount,
      updated.rideType,
      {
        airportService: updated.airportService,
        multiDayTripType: updated.multiDayTripType,
        duration: updated.duration,
        addOns: updated.addOns,
        fuelAddOnAmount: updated.fuelAddOnAmount,
        promoCode: updated.promoCode,
        discountAmount: updated.discountAmount,
        outsidePH: updated.outsidePH,
        notes: updated.notes,
      },
    ),
  );

  await notifyAdmins(
    "New Booking Payment Received",
    `₦${updated.totalAmount?.toLocaleString()} · ${service} · ${updated.rideType === "BUSINESS" ? "Business" : "Individual"}${updated.customer?.name ? ` from ${updated.customer.name}` : ""}`,
    "NEW_BOOKING",
    updated.id,
  );

  await createNotification(
    updated.customerId,
    "Payment Confirmed",
    `Your payment for ${service} was successful. A driver will be assigned shortly.`,
    "PAYMENT_CONFIRMED",
    updated.id,
  );

  return updated;
}

export const reinitializePayment = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const { channel } = req.body; // 'card' | 'bank_transfer'

    const booking = await prisma.booking.findFirst({
      where: { id, customerId: req.user!.id },
      include: {
        customer: { select: { email: true } }, // ✅ 'customer' matches your schema relation
      },
    });

    if (!booking) return res.status(404).json({ message: "Booking not found" });
    if (booking.paymentStatus === "PAID")
      return res.status(400).json({ message: "Already paid" });

    const validChannels = ["card", "bank_transfer"];
    if (!validChannels.includes(channel)) {
      return res.status(400).json({ message: "Invalid payment channel" });
    }

    const newRef = `22LOG-${Date.now()}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;

    const paystackData = await initializeTransaction(
      booking.customer.email,
      toKobo(booking.totalAmount),
      {
        bookingId: booking.id,
        customerId: booking.customerId,
        packageType: booking.packageType,
      },
      newRef,
      [channel],
    );

    await prisma.booking.update({
      where: { id: booking.id },
      data: {
        paymentRef: newRef,
        paystackAccessCode: paystackData.access_code,
      },
    });

    res.json({
      authorizationUrl: paystackData.authorization_url,
      reference: newRef,
    });
  } catch (error) {
    console.error("Reinitialize payment error:", error);
    res.status(500).json({ message: "Server error", error });
  }
};

export const endTrip = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const booking = await prisma.booking.findFirst({
      where: { id, customerId: req.user!.id },
    });

    if (!booking) return res.status(404).json({ message: "Booking not found" });
    if (!["IN_PROGRESS", "AWAITING_DRIVER", "ARRIVED"].includes(booking.status)) {
      return res.status(400).json({ message: "Trip cannot be ended" });
    }

    const updated = await prisma.booking.update({
      where: { id },
      data: { status: "COMPLETED", completedAt: new Date() },
    });

    await archiveTripMessages(updated.id);

    if (booking.driverId) {
      await prisma.driverProfile.update({
        where: { userId: booking.driverId },
        data: { isAvailable: true, onlineStatus: "ONLINE" },
      });
      const { getIO } = require("../lib/socket");
      getIO().to(`user:${booking.customerId}`).emit("booking:updated", updated);
      getIO().to(`user:${booking.driverId}`).emit("booking:updated", updated);
    }

    await createNotification(
      booking.customerId,
      "Trip Completed",
      `Your ${booking.packageType} trip has been completed. Thank you for riding with 22 Logistics.`,
      "BOOKING_COMPLETED",
      id,
    );

    nudgeWaitlist(); // the car is free again
    nudgeFleetLevel();
    res.json({ message: "Trip ended", booking: updated });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const rateDriver = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params; // bookingId
    const { rating, comment } = req.body;

    if (!rating || rating < 1 || rating > 5) {
      return res
        .status(400)
        .json({ message: "Rating must be between 1 and 5" });
    }

    const booking = await prisma.booking.findFirst({
      where: { id, customerId: req.user!.id, status: "COMPLETED" },
      include: { review: true },
    });

    if (!booking)
      return res
        .status(404)
        .json({ message: "Booking not found or not completed" });
    if (!booking.driverId)
      return res.status(400).json({ message: "No driver assigned" });

    // Prevent duplicate reviews
    if (booking.review) {
      return res
        .status(400)
        .json({ message: "You have already rated this trip" });
    }

    const review = await prisma.driverReview.create({
      data: {
        bookingId: id,
        driverId: booking.driverId,
        customerId: req.user!.id,
        rating,
        comment: comment ?? null,
      },
    });

    // Recalculate average rating from ALL reviews for this driver
    const aggregate = await prisma.driverReview.aggregate({
      where: { driverId: booking.driverId },
      _avg: { rating: true },
      _count: { rating: true },
    });

    const totalCompleted = await prisma.booking.count({
      where: { driverId: booking.driverId, status: "COMPLETED" },
    });
    const totalAccepted = await prisma.booking.count({
      where: {
        driverId: booking.driverId,
        status: { in: ["ACCEPTED", "IN_PROGRESS", "COMPLETED"] },
      },
    });
    const totalRequests = await prisma.booking.count({
      where: { driverId: booking.driverId },
    });

    await prisma.driverProfile.update({
      where: { userId: booking.driverId },
      data: {
        rating: parseFloat((aggregate._avg.rating ?? 5.0).toFixed(2)), // ← THIS WAS MISSING
        acceptanceRate:
          totalRequests > 0
            ? Math.round((totalAccepted / totalRequests) * 100)
            : 0,
        totalTrips: totalCompleted,
      },
    });

    res.json({ message: "Driver rated", review });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const cancelBookingWithReason = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const { id } = req.params;
    const { reason, requestRefund } = req.body;

    const booking = await prisma.booking.findFirst({
      where: { id, customerId: req.user!.id },
    });

    if (!booking) return res.status(404).json({ message: "Booking not found" });
    if (["IN_PROGRESS", "COMPLETED"].includes(booking.status)) {
      return res.status(400).json({ message: "Cannot cancel this booking" });
    }

    const updated = await prisma.booking.update({
      where: { id },
      data: {
        status: "CANCELLED",
        cancellationReason: reason,
        refundRequested: requestRefund && booking.paymentStatus === "PAID",
      },
    });

    if (booking.driverId) {
      await prisma.driverProfile.update({
        where: { userId: booking.driverId },
        data: { isAvailable: true },
      });
      getIO().to(`user:${booking.driverId}`).emit("booking:updated", updated);
      getIO().to(`user:${booking.customerId}`).emit("booking:updated", updated);
    } else {
      getIO().to(`drivers:available`).emit("ride:removed", booking.id);
      getIO().to(`user:${booking.customerId}`).emit("booking:updated", updated);
    }

    await createNotification(
      req.user!.id,
      "Booking Cancelled",
      `Your booking for ${booking.packageType} has been cancelled.${requestRefund && booking.paymentStatus === "PAID" ? " Your refund request is being processed." : ""}`,
      "BOOKING_CANCELLED",
      id,
    );

    nudgeWaitlist(); // the car is free again
    if (requestRefund && booking.paymentStatus === "PAID") {
      await notifyAdmins(
        "Refund Requested",
        `A customer cancelled booking ${booking.trackingId ?? id} and asked for a refund of ₦${booking.totalAmount.toLocaleString("en-NG")}. See Payment → Refunds.`,
        "REFUND_REQUESTED",
        id,
      ).catch((e) => console.error("notifyAdmins (refund) failed:", e instanceof Error ? e.message : e));
    }

    res.json({
      message: "Booking cancelled",
      refundRequested: requestRefund && booking.paymentStatus === "PAID",
    });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const getAvailablePromos = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { role: true },
    });

    const now = new Date();
    const promos = await prisma.promoCode.findMany({
      where: {
        isActive: true,
        OR: [
          { expiresAt: null },
          { expiresAt: { gt: now } },
        ],
        AND: [
          // not usage-limit exhausted
          { OR: [{ usageLimit: null }, { usedCount: { lt: prisma.promoCode.fields.usageLimit } }] },
        ],
      },
      select: {
        id: true, code: true, description: true,
        discountType: true, discountValue: true,
        expiresAt: true, targetType: true, targetUserIds: true,
        usageLimit: true, usedCount: true,
      },
    });

    // Filter by targeting + not already used by this user
    const usedPromoIds = (await prisma.promoUsage.findMany({
      where: { userId },
      select: { promoId: true },
    })).map(u => u.promoId);

    const visible = promos.filter(p => {
      if (usedPromoIds.includes(p.id)) return false;
      if (p.usageLimit && p.usedCount >= p.usageLimit) return false;
      if (p.targetType === 'USER_SPECIFIC') return p.targetUserIds.includes(userId);
      if (p.targetType === 'INDIVIDUAL') return user?.role === 'INDIVIDUAL';
      if (p.targetType === 'BUSINESS') return user?.role === 'BUSINESS';
      return true; // ALL
    });

    res.json(visible.map(({ targetUserIds, ...rest }) => rest));
  } catch (error) {
    res.status(500).json({ message: 'Server error', error });
  }
};
/** Books a trip saved while no car was free, with the details saved then. */
export const bookFromWaitlist = async (req: AuthRequest, res: Response) => {
  try {
    req.body = await waitlistPayload(req.params.id, req.user!.id);
  } catch (e) {
    if (e instanceof FleetError) return res.status(e.status).json({ code: e.code, message: e.message });
    return res.status(500).json({ message: "Server error" });
  }
  const json = res.json.bind(res);
  // Still no car: the saved trip goes back to waiting.
  res.json = (body: { code?: string }) => {
    if (res.statusCode === 409 && (body?.code === "FLEET_UNAVAILABLE" || body?.code === "VEHICLE_UNAVAILABLE"))
      prisma.fleetWaitlist.updateMany({ where: { id: req.params.id, userId: req.user!.id }, data: { status: "WAITING", notifiedAt: null } }).catch(() => {});
    return json(body);
  };
  return createBooking(req, res);
};
