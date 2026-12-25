// backend/src/controllers/driver.controller.ts

import bcrypt from "bcryptjs";
import crypto from "crypto";
import { generateCode } from "../lib/ids";
import { Request, Response } from "express";
import {
  sendVerificationEmail,
  sendWelcomeEmail,
  sendTripCompletionEmail,
} from "../lib/email.service";
import { getIO, emitToAdmin } from "../lib/socket";
import prisma from "../lib/prisma";
import { AuthRequest } from "../middlewares/auth.middleware";
import { createNotification, notifyAdmins } from "../lib/notifications";
import { checkAndGrantMilestonePromo } from "../lib/promoMilestones";
import { serviceSummary } from "../lib/tripLabels";
import { DRIVER_CAR, claimForDriver, nudgeFleetLevel, nudgeWaitlist, poolFor } from "../lib/fleetDispatch";
import {
  sendAdminBookingStatusEmail,
  sendDriverStatusEmail,
} from "../lib/email.service";


// ── REGISTRATION ──────────────────────────────────────────────
export const registerDriver = async (req: Request, res: Response) => {
  try {
    const { name, email, phone, password, licenseNumber } = req.body;

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing)
      return res.status(400).json({ message: "Email already registered" });

    const hashedPassword = await bcrypt.hash(password, 10);
    const { code, hashed, expiry } = generateCode();

    const licenseImageUrl = req.file ? req.file.path : null;
    const user = await prisma.user.create({
      data: {
        email,
        password: hashedPassword,
        name,
        role: "DRIVER",
        phone,
        verificationToken: hashed,
        verificationExpiry: expiry,
        driverProfile: {
          create: {
            licenseNumber: licenseNumber ?? null,
            licenseImageUrl: licenseImageUrl, // 3. Store the image instantly!
            licenseStatus: licenseImageUrl ? "PENDING" : "REJECTED",
          },
        },
      },
    });

    try {
      await sendVerificationEmail(email, code);
    } catch (e) {
      console.error("Email send failed:", e);
    }

    try {
      await sendWelcomeEmail(email, name, "DRIVER"); // or 'BUSINESS' / 'DRIVER'
    } catch (e) {
      console.error("Welcome email failed:", e);
    }

    res.status(201).json({
      message: "Driver registered. Check your email for the verification code.",
      email,
    });
  } catch (error) {
    console.error("Driver register error:", error);
    res.status(500).json({ message: "Server error", error });
  }
};

// ── LICENSE UPLOAD ─────────────────────────────────────────────
export const uploadLicense = async (
  req: AuthRequest & { file?: Express.Multer.File },
  res: Response,
) => {
  try {
    if (!req.file) return res.status(400).json({ message: "No file uploaded" });

    const licenseImageUrl = req.file.path;

    await prisma.driverProfile.update({
      where: { userId: req.user!.id },
      data: { licenseImageUrl, licenseStatus: "PENDING" },
    });

    res.json({
      message: "License uploaded. Pending admin verification.",
      licenseImageUrl,
    });
    emitToAdmin("admin:license_submitted", {
      driverId: req.user!.id,
      licenseImageUrl,
    });
    await notifyAdmins(
      "License Review Required",
      "A driver has submitted a license for verification.",
      "LICENSE_SUBMITTED",
      req.user!.id,
    );
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

// ── GET DRIVER PROFILE ─────────────────────────────────────────
export const getDriverProfile = async (req: AuthRequest, res: Response) => {
  try {
    const profile = await prisma.driverProfile.findUnique({
      where: { userId: req.user!.id },
      include: {
        user: {
          select: { name: true, email: true, phone: true, avatarUrl: true },
        },
      },
    });
    if (!profile)
      return res.status(404).json({ message: "Driver profile not found" });
    res.json(profile);
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const updateDriverProfile = async (req: AuthRequest, res: Response) => {
  try {
    const { vehicleType, brandModel, plateNumber, vehicleColor, workingHours } =
      req.body;
    const profile = await prisma.driverProfile.update({
      where: { userId: req.user!.id },
      data: {
        vehicleType,
        brandModel,
        plateNumber,
        vehicleColor,
        workingHours,
      },
    });
    res.json({ message: "Profile updated", profile });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

// ── TOGGLE ONLINE STATUS ────────────────────────────────────────
export const setOnlineStatus = async (req: AuthRequest, res: Response) => {
  try {
    const { status } = req.body;

    const profile = await prisma.driverProfile.update({
      where: { userId: req.user!.id },
      data: {
        onlineStatus: status,
        isOnline: status !== "OFFLINE",
        isAvailable: status === "ONLINE",
      },
    });

    // Broadcast status change so admin dashboard updates in real-time
    getIO().emit("driver:status_changed", {
      driverProfileId: profile.id,
      isOnline: profile.isOnline,
      isAvailable: profile.isAvailable,
    });

    emitToAdmin(
      profile.isOnline ? "admin:driver_online" : "admin:driver_offline",
      { driverProfileId: profile.id, isAvailable: profile.isAvailable },
    );
    if (profile.isOnline) {
      await notifyAdmins(
        "Driver Online",
        "A driver is now online and available for assignments.",
        "DRIVER_ONLINE",
        undefined,
      );
    }

    res.json({ message: `Status updated to ${status}`, profile });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

// ── TOGGLE AVAILABILITY ─────────────────────────────────────────
export const setAvailability = async (req: AuthRequest, res: Response) => {
  try {
    const { isAvailable } = req.body;

    const profile = await prisma.driverProfile.findUnique({
      where: { userId: req.user!.id },
    });

    if (!profile) return res.status(404).json({ message: "Profile not found" });
    if (!profile.isOnline && isAvailable) {
      return res
        .status(400)
        .json({ message: "You must be online to set availability" });
    }

    const updated = await prisma.driverProfile.update({
      where: { userId: req.user!.id },
      data: { isAvailable },
    });

    getIO().emit("driver:availability_changed", {
      driverProfileId: updated.id,
      isAvailable: updated.isAvailable,
    });

    res.json({ message: `Availability updated`, profile: updated });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

// ── GET AVAILABLE RIDE REQUESTS ─────────────────────────────────
// export const getMyRideRequests = async (req: AuthRequest, res: Response) => {
//   try {
//     const profile = await prisma.driverProfile.findUnique({
//       where: { userId: req.user!.id },
//     });
//     if (!profile) return res.status(404).json({ message: 'Profile not found' });

//     const requests = await prisma.rideRequest.findMany({
//       where: {
//         driverProfileId: profile.id,
//         status: 'PENDING',
//         expiresAt: { gt: new Date() }, // not expired
//       },
//       include: {
//         booking: {
//           include: {
//             customer: { select: { name: true, phone: true } },
//           },
//         },
//       },
//       orderBy: { createdAt: 'desc' },
//     });

//     res.json(requests);
//   } catch (error) {
//     res.status(500).json({ message: 'Server error', error });
//   }
// };

export const getMyRideRequests = async (req: AuthRequest, res: Response) => {
  try {
    // Paid bookings with no driver yet that this driver should see: all of
    // them without the fleet, otherwise those for the cars they drive
    // (lib/fleetDispatch.ts).
    res.json(await poolFor(req.user!.id));
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const respondToRideRequest = async (req: AuthRequest, res: Response) => {
  try {
    const { requestId } = req.params; // In this case, requestId is actually the Booking ID
    const { action } = req.body;
    const profile = await prisma.driverProfile.findUnique({
      where: { userId: req.user!.id },
      include: { user: { select: { name: true } } },
    });
    if (!profile) return res.status(404).json({ message: "Profile not found" });

    // If they decline, we don't modify the database. We just let them ignore it on the frontend so other drivers can still see it.
    if (action === "DECLINED") {
      return res.json({ message: "Ride ignored locally" });
    }
    if (action === "ACCEPTED") {
      const existingActiveTrip = await prisma.booking.findFirst({
        where: {
          driverId: profile.userId,
          status: { in: ["ACCEPTED", "IN_PROGRESS", "ARRIVED"] },
        },
      });

      if (existingActiveTrip) {
        return res.status(409).json({
          message:
            "You already have an active trip. Please complete it before accepting a new one.",
        });
      }

      // Fleet: only drivers of the reserved car (or a car that can stand in)
      // may take it; taking it with their own car moves the trip to that car.
      try {
        await claimForDriver(requestId, profile.userId);
      } catch (e) {
        return res.status(403).json({ message: e instanceof Error ? e.message : "You can't take this ride." });
      }

      const result = await prisma.booking.updateMany({
        where: {
          id: requestId,
          status: "AWAITING_DRIVER", // guard - atomic check+update in one query
          driverId: null, // double guard - not yet assigned
        },
        data: {
          driverId: profile.userId,
          status: "ACCEPTED",
          acceptedByDriverAt: new Date(),
        },
      });

      // If count is 0, another driver beat this one to it
      if (result.count === 0) {
        return res.status(409).json({
          message: "This ride has already been accepted by another driver.",
        });
      }

      // Fetch updated booking for socket emit
      const updated = await prisma.booking.findUnique({
        where: { id: requestId },
        include: {
          driver: {
            select: {
              name: true,
              phone: true,
              avatarUrl: true,
              driverProfile: {
                select: {
                  brandModel: true,
                  vehicleColor: true,
                  plateNumber: true,
                },
              },
            },
          },
          vehicle: { select: DRIVER_CAR },
        },
      });

      try {
        getIO()
          .to(`user:${updated!.customerId}`)
          .emit("booking:updated", updated);
        getIO().emit("ride:removed", updated!.id);
      } catch (err) {
        console.log("Socket emit failed", err);
      }

      const admins = await prisma.user.findMany({
        where: { role: "ADMIN", isActive: true },
        select: { email: true },
      });
      admins.forEach((a) =>
        sendAdminBookingStatusEmail(
          a.email,
          updated!.trackingId ?? requestId,
          "",
          "ACCEPTED",
          profile.user?.name,
        ),
      );

      await prisma.driverProfile.update({
        where: { id: profile.id },
        data: {
          isAvailable: false,
          totalTrips: { increment: 1 },
          onlineStatus: "AWAY",
        },
      });

      await createNotification(
        updated!.customerId,
        "Driver Assigned",
        "A driver has accepted your booking. You can view their details in the app.",
        "DRIVER_ASSIGNED",
        requestId,
      );

      return res.json({
        message: "Ride accepted successfully",
        booking: updated,
      });
    }
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

// ── GET DRIVER TRIP HISTORY ─────────────────────────────────────
export const getDriverTripHistory = async (req: AuthRequest, res: Response) => {
  try {
    const trips = await prisma.booking.findMany({
      where: {
        driverId: req.user!.id,
        status: { in: ["COMPLETED", "CANCELLED"] },
      },
      orderBy: { createdAt: "desc" },
      include: {
        customer: { select: { name: true, phone: true, avatarUrl: true } },
        review: { select: { rating: true, comment: true } },
      },
    });
    res.json(trips);
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

// ── GET ACTIVE TRIP ─────────────────────────────────────────────
export const getActiveTrip = async (req: AuthRequest, res: Response) => {
  try {
    const trip = await prisma.booking.findFirst({
      where: {
        driverId: req.user!.id,
        status: { in: ["ACCEPTED", "IN_PROGRESS", "ARRIVED"] },
      },
      include: {
        customer: { select: { name: true, phone: true, avatarUrl: true } },
        extensions: { where: { paymentStatus: "PAID" } },
        upgrade: true,
        stops: { orderBy: { createdAt: "asc" } },
        vehicle: { select: DRIVER_CAR },
      },
    });
    res.json(trip ?? null);
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

// ── START TRIP ──────────────────────────────────────────────────
export const arriveAtPickup = async (req: AuthRequest, res: Response) => {
  try {
    const { bookingId } = req.params;

    const booking = await prisma.booking.findFirst({
      where: { id: bookingId, driverId: req.user!.id, status: "ACCEPTED" },
    });
    if (!booking)
      return res
        .status(404)
        .json({ message: "Booking not found or not in accepted state" });

    const updated = await prisma.booking.update({
      where: { id: bookingId },
      data: { status: "ARRIVED", arrivedAt: new Date() },
      include: {
        driver: {
          select: {
            name: true,
            phone: true,
            avatarUrl: true,
            driverProfile: {
              select: {
                brandModel: true,
                vehicleColor: true,
                plateNumber: true,
              },
            },
          },
        },
        customer: { select: { email: true, name: true } },
      },
    });

    // Notify customer in-app
    getIO().to(`user:${booking.customerId}`).emit("booking:updated", updated);

    await createNotification(
      booking.customerId,
      "Driver Arrived",
      "Your driver has arrived at the pick-up location. Please proceed to the vehicle.",
      "DRIVER_ARRIVED",
      bookingId,
    );

    // Email customer
    if (updated.customer) {
      sendDriverStatusEmail(
        updated.customer.email,
        updated.customer.name,
        "ARRIVED",
        updated.driver?.name ?? "Your driver",
        updated.trackingId ?? bookingId,
      );
    }

    // Notify admins
    await notifyAdmins(
      "Driver Arrived at Pick-up",
      `The driver has arrived for booking ${updated.trackingId ?? bookingId}.`,
      "BOOKING_UPDATED",
      bookingId,
    );

    res.json({ message: "Marked as arrived", booking: updated });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

// ── START TRIP ──────────────────────────────────────────────────
export const startTrip = async (req: AuthRequest, res: Response) => {
  try {
    const { bookingId } = req.params;

    const booking = await prisma.booking.findFirst({
      where: {
        id: bookingId,
        driverId: req.user!.id,
        status: { in: ["ACCEPTED", "ARRIVED"] },
      },
    });
    if (!booking)
      return res
        .status(404)
        .json({ message: "Booking not found or not accepted" });

    const updated = await prisma.booking.update({
      where: { id: bookingId },
      data: { status: "IN_PROGRESS", startedAt: new Date() },
      include: {
        driver: {
          select: {
            name: true,
            phone: true,
            avatarUrl: true,
            driverProfile: {
              select: {
                brandModel: true,
                vehicleColor: true,
                plateNumber: true,
              },
            },
          },
        },
      },
    });

    const admins = await prisma.user.findMany({
      where: { role: "ADMIN", isActive: true },
      select: { email: true },
    });

    admins.forEach((a) =>
      sendAdminBookingStatusEmail(
        a.email,
        updated.trackingId ?? bookingId,
        "",
        "IN_PROGRESS",
      ),
    );

    // Notify customer
    getIO().to(`user:${booking.customerId}`).emit("booking:updated", updated);
    // Also log for debugging
    console.log(
      `🚗 startTrip emitted booking:updated to user:${booking.customerId}`,
      {
        bookingId,
        status: updated.status,
      },
    );

    const customer = await prisma.user.findUnique({
      where: { id: booking.customerId },
      select: { email: true, name: true },
    });
    if (customer) {
      sendDriverStatusEmail(
        customer.email,
        customer.name,
        "IN_PROGRESS",
        updated.driver?.name ?? "Your driver",
        updated.trackingId ?? bookingId,
      );
    }

    await createNotification(
      booking.customerId,
      "Trip Started",
      "Your trip has started. We wish you a safe journey.",
      "TRIP_STARTED",
      bookingId,
    );

    res.json({ message: "Trip started", booking: updated });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

// ── ADMIN: VERIFY LICENSE ───────────────────────────────────────
export const verifyDriverLicense = async (req: AuthRequest, res: Response) => {
  try {
    const { driverProfileId, status, rejectionReason } = req.body;
    // status: 'APPROVED' | 'REJECTED'

    if (!["APPROVED", "REJECTED"].includes(status)) {
      return res.status(400).json({ message: "Invalid status" });
    }

    const profile = await prisma.driverProfile.update({
      where: { id: driverProfileId },
      data: { licenseStatus: status },
      include: { user: { select: { id: true, name: true } } },
    });

    // Notify driver in real-time
    getIO()
      .to(`user:${profile.user.id}`)
      .emit("license:verified", { status, rejectionReason });

    await createNotification(
      profile.user.id,
      status === "APPROVED" ? "License Approved" : "License Rejected",
      status === "APPROVED"
        ? "Your driver's license has been verified. You can now receive ride requests."
        : `Your driver's license could not be approved. ${rejectionReason ?? "Please re-upload a valid license."}`,
      "LICENSE_STATUS",
      undefined,
    );

    res.json({ message: `License ${status.toLowerCase()}`, profile });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

// ── ADMIN: ASSIGN DRIVER TO BOOKING ────────────────────────────
export const assignDriverToBooking = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const { bookingId, driverProfileId } = req.body;

    const driverProfile = await prisma.driverProfile.findUnique({
      where: { id: driverProfileId },
      include: {
        user: {
          select: { id: true, name: true, phone: true, avatarUrl: true },
        },
      },
    });

    if (!driverProfile)
      return res.status(404).json({ message: "Driver not found" });
    if (!driverProfile.isOnline)
      return res.status(400).json({ message: "Driver is offline" });
    if (driverProfile.licenseStatus !== "APPROVED")
      return res.status(400).json({ message: "Driver license not verified" });

    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
    });
    if (!booking) return res.status(404).json({ message: "Booking not found" });
    if (booking.status !== "AWAITING_DRIVER")
      return res
        .status(400)
        .json({ message: "Booking is not awaiting a driver" });

    const driverBusy = await prisma.booking.findFirst({
      where: {
        driverId: driverProfile.userId,
        status: { in: ["ACCEPTED", "ARRIVED", "IN_PROGRESS"] },
      },
      select: { id: true },
    });
    if (driverBusy)
      return res
        .status(409)
        .json({ message: "This driver already has an active trip." });

    // Atomic claim: only succeeds if nobody (another admin or a driver accepting
    // from the pool) assigned the booking between the checks above and now.
    const claimed = await prisma.booking.updateMany({
      where: { id: bookingId, status: "AWAITING_DRIVER", driverId: null },
      data: {
        driverId: driverProfile.userId,
        status: "ACCEPTED",
        acceptedByDriverAt: new Date(),
      },
    });
    if (claimed.count === 0)
      return res
        .status(409)
        .json({ message: "This booking was just assigned to another driver." });

    const updated = await prisma.booking.findUniqueOrThrow({
      where: { id: bookingId },
      include: {
        customer: { select: { name: true, phone: true } },
        driver: {
          select: {
            name: true,
            phone: true,
            avatarUrl: true,
            driverProfile: {
              select: {
                brandModel: true,
                vehicleColor: true,
                plateNumber: true,
              },
            },
          },
        },
      },
    });

    await prisma.driverProfile.update({
      where: { id: driverProfileId },
      data: {
        isAvailable: false,
        onlineStatus: "AWAY",
        totalTrips: { increment: 1 },
      },
    });

    // Notify customer
    getIO().to(`user:${booking.customerId}`).emit("booking:updated", updated);
    // Notify driver
    getIO().to(`user:${driverProfile.userId}`).emit("booking:updated", updated);
    // Remove from pool for all drivers
    getIO().emit("ride:removed", bookingId);

    await createNotification(
      booking.customerId,
      "Driver Assigned",
      "A driver has been assigned to your booking. You can view their details in the app.",
      "DRIVER_ASSIGNED",
      bookingId,
    );

    // Tell the driver what they've been assigned, not just that something changed.
    await createNotification(
      driverProfile.userId,
      "New Trip Assigned",
      `${serviceSummary(updated)} · ${new Date(updated.scheduledAt).toLocaleString("en-NG")} · Pick-up: ${updated.pickupAddress}`,
      "DRIVER_ASSIGNED",
      bookingId,
    );

    res.json({ message: "Driver assigned successfully", booking: updated });
  } catch (error) {
    console.error("Assign driver error:", error);
    res.status(500).json({ message: "Server error", error });
  }
};

// ── GET ALL AVAILABLE DRIVERS (Admin) ──────────────────────────
export const getAvailableDrivers = async (req: AuthRequest, res: Response) => {
  try {
    const drivers = await prisma.driverProfile.findMany({
      where: {
        isOnline: true,
        isAvailable: true,
        licenseStatus: "APPROVED",
      },
      include: {
        user: { select: { name: true, phone: true, avatarUrl: true } },
      },
    });
    res.json(drivers);
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const endTrip = async (req: AuthRequest, res: Response) => {
  try {
    const { bookingId } = req.params;

    const booking = await prisma.booking.findFirst({
      where: { id: bookingId, driverId: req.user!.id, status: "IN_PROGRESS" },
    });
    if (!booking)
      return res
        .status(404)
        .json({ message: "Trip not found or not running." });

    const updated = await prisma.booking.update({
      where: { id: bookingId },
      data: { status: "COMPLETED", completedAt: new Date() },
      include: {
        driver: {
          select: {
            name: true,
            phone: true,
            avatarUrl: true,
            driverProfile: {
              select: {
                brandModel: true,
                vehicleColor: true,
                plateNumber: true,
              },
            },
          },
        },
      },
    }); 

    await checkAndGrantMilestonePromo(booking.customerId);

    const customer = await prisma.user.findUnique({
      where: { id: booking.customerId },
      select: { email: true, name: true },
    });

    const admins = await prisma.user.findMany({
      where: { role: "ADMIN", isActive: true },
      select: { email: true },
    });
    admins.forEach((a) =>
      sendAdminBookingStatusEmail(
        a.email,
        updated.trackingId ?? updated.id,
        customer?.name ?? "Customer",
        "COMPLETED",
        updated.driver?.name,
      ),
    );

    await prisma.driverProfile.update({
      where: { userId: req.user!.id },
      data: { isAvailable: true, onlineStatus: "ONLINE" },
    });
    // The car is free again: tell anyone waiting, re-check the fleet level.
    nudgeWaitlist();
    nudgeFleetLevel();



    console.log(
      `✅ endTrip: emitting booking:updated to user:${booking.customerId}`,
      {
        bookingId,
        status: updated.status,
      },
    );
    getIO().to(`user:${booking.customerId}`).emit("booking:updated", updated);

    await createNotification(
      booking.customerId,
      "Trip Completed",
      "Your trip has been completed. Thank you for riding with 22 Logistics.",
      "TRIP_COMPLETED",
      bookingId,
    );

    if (customer && updated.driver) {
      try {
        sendTripCompletionEmail(
          customer.email,
          customer.name,
          updated.packageType ?? "Trip",
          updated.driver.name,
          bookingId,
          updated.totalAmount,
        );
      } catch (e) {
        console.error("Trip email failed:", e);
      }
    }

    res.json({ message: "Trip ended successfully", booking: updated });
  } catch (error) {
  console.error("End trip error:", error);
  res.status(500).json({ message: "Server error", error });
  }
};
