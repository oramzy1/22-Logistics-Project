import type { Prisma } from "@prisma/client";
import prisma from "./prisma";
import { createNotification, notifyAdmins } from "./notifications";
import { sendEmail } from "./email.service";

// The job runs every minute. A short grace period covers a slow or restarted
// server; the saved marker for each reminder stops it being sent twice.
const GRACE_MS = 3 * 60 * 1000;

const hoursText = (minutes: number) => {
  const h = minutes / 60;
  return `${h} hour${h === 1 ? "" : "s"}`;
};

// Duration in minutes for each package type
const PACKAGE_DURATION: Record<string, number> = {
  "3 Hours": 180,
  "6 Hours": 360,
  "10 Hours": 600,
};

// Which reminder keys we've already sent - stored in AppSettings with key = `reminder:${bookingId}:${type}`
async function hasReminder(bookingId: string, type: string): Promise<boolean> {
  const key = `reminder:${bookingId}:${type}`;
  const row = await prisma.appSettings.findUnique({ where: { key } });
  return !!row;
}

async function markReminder(bookingId: string, type: string) {
  const key = `reminder:${bookingId}:${type}`;
  await prisma.appSettings.upsert({
    where: { key },
    update: { value: new Date().toISOString() },
    create: { key, value: new Date().toISOString(), updatedBy: "system" },
  });
}

async function sendReminderNotification(
  userId: string,
  title: string,
  body: string,
  bookingId: string,
  email?: string,
  emailSubject?: string,
) {
  // Admin emails pass no user: their in-app alert is sent by notifyAdmins.
  if (userId) await createNotification(userId, title, body, "BOOKING_REMINDER", bookingId);
  if (email && emailSubject) {
    await sendEmail(
      email,
      emailSubject,
      `
      <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px;border:1px solid #eee;border-radius:16px">
        <h2 style="color:#0B1B2B">${title}</h2>
        <p style="color:#374151">${body}</p>
        <p style="color:#9CA3AF;font-size:12px;text-align:center;margin-top:24px">© 22Logistics - Moving you forward.</p>
      </div>
    `,
    );
  }
}

export async function runReminderCheck() {
  const now = new Date();

  // Fetch all active bookings that are relevant (package types with durations)
  const bookings = await prisma.booking.findMany({
    where: {
      status: { in: ["AWAITING_DRIVER", "ACCEPTED", "ARRIVED", "IN_PROGRESS"] },
      packageType: { in: ["3 Hours", "6 Hours", "10 Hours"] },
      paymentStatus: "PAID",
    },
    include: {
      customer: { select: { id: true, name: true, email: true } },
      driver: { select: { id: true, name: true, email: true } },
      extensions: { where: { paymentStatus: "PAID" }, select: { hours: true } },
    },
  });

  for (const booking of bookings) {
    try {
      await remindForBooking(booking, now);
    } catch (e) {
      // One failing booking must not hold back everyone else's reminders.
      console.error(`Reminder failed for booking ${booking.id}:`, e);
    }
  }
}

type ReminderBooking = Prisma.BookingGetPayload<{
  include: {
    customer: { select: { id: true; name: true; email: true } };
    driver: { select: { id: true; name: true; email: true } };
    extensions: { select: { hours: true } };
  };
}>;

async function remindForBooking(booking: ReminderBooking, now: Date) {
  const baseDuration = PACKAGE_DURATION[booking.packageType ?? ""];
  if (!baseDuration) return;
  // Paid extensions move the end of the trip.
  const extensionHours = booking.extensions.reduce((sum, e) => sum + e.hours, 0);
  const duration = baseDuration + extensionHours * 60;

  const slotMs = booking.scheduledAt.getTime();
  const nowMs = now.getTime();
  const durationMs = duration * 60 * 1000;
  const isDue = (atMs: number) => nowMs >= atMs && nowMs < atMs + GRACE_MS;
  // Booked time range, e.g. "5:40 PM - 8:40 PM".
  const when =
    booking.duration ||
    booking.scheduledAt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Africa/Lagos" });

  const customerEmail = booking.customer?.email;
  const customerId = booking.customer?.id ?? booking.customerId;
  const driverId = booking.driver?.id ?? booking.driverId;
  const driverEmail = booking.driver?.email;
  const trackingId = booking.trackingId ?? booking.id;

  // ── AWAITING_DRIVER: Admin reminders if unaccepted ──────────────
  if (booking.status === "AWAITING_DRIVER") {
    const minus60 = slotMs - 60 * 60 * 1000;
    const minus30 = slotMs - 30 * 60 * 1000;

    if (
      isDue(minus60) &&
      !(await hasReminder(booking.id, "unaccepted_60"))
    ) {
      await markReminder(booking.id, "unaccepted_60");
      await notifyAdmins(
        "No Driver Assigned: 1 Hour to Start",
        `Booking ${trackingId} for ${booking.packageType} at ${when} does not have a driver yet. The trip starts in 60 minutes.`,
        "BOOKING_REMINDER",
        booking.id,
      );
      const admins = await prisma.user.findMany({
        where: { role: "ADMIN", isActive: true },
        select: { email: true },
      });
      admins.forEach((a) =>
        sendReminderNotification(
          "",
          "No Driver Assigned: 1 Hour to Start",
          `Booking ${trackingId} (${booking.packageType}) starts at ${when}. No driver has been assigned yet.`,
          booking.id,
          a.email,
          `Action required: ${trackingId} has no driver (1 hour to start)`,
        ),
      );
    }

    if (
      isDue(minus30) &&
      !(await hasReminder(booking.id, "unaccepted_30"))
    ) {
      await markReminder(booking.id, "unaccepted_30");
      await notifyAdmins(
        "Urgent: No Driver Assigned, 30 Minutes to Start",
        `Booking ${trackingId} still does not have a driver. The trip is scheduled for ${when} and starts in 30 minutes.`,
        "BOOKING_REMINDER",
        booking.id,
      );
      const admins = await prisma.user.findMany({
        where: { role: "ADMIN", isActive: true },
        select: { email: true },
      });
      admins.forEach((a) =>
        sendReminderNotification(
          "",
          "Urgent: No Driver Assigned, 30 Minutes to Start",
          `Booking ${trackingId} (${booking.packageType}) starts at ${when}. No driver has been assigned. Please assign one immediately.`,
          booking.id,
          a.email,
          `Urgent: ${trackingId} has no driver (30 minutes to start)`,
        ),
      );
    }
  }

  // ── ACCEPTED / ARRIVED: Pre-start reminders to driver + user ────
  if (booking.status === "ACCEPTED" || booking.status === "ARRIVED") {
    const minus30 = slotMs - 30 * 60 * 1000;
    const minus5 = slotMs - 5 * 60 * 1000;

    // 30 mins before slot - remind driver and user
    if (
      isDue(minus30) &&
      !(await hasReminder(booking.id, "prestart_30"))
    ) {
      await markReminder(booking.id, "prestart_30");
      const msg = `Your ${booking.packageType} ride is scheduled for ${when} and starts in 30 minutes.`;
      if (driverId)
        await sendReminderNotification(
          driverId,
          "Ride Starts in 30 Minutes",
          msg,
          booking.id,
          driverEmail,
          `Ride ${trackingId} starts in 30 minutes`,
        );
      await sendReminderNotification(
        customerId,
        "Your Ride Starts in 30 Minutes",
        msg,
        booking.id,
        customerEmail,
        "Your ride starts in 30 minutes",
      );
    }

    // 5 mins before slot
    if (
      isDue(minus5) &&
      !(await hasReminder(booking.id, "prestart_5"))
    ) {
      await markReminder(booking.id, "prestart_5");
      const msg = `Your ${booking.packageType} ride, scheduled for ${when}, starts in 5 minutes. Please be ready.`;
      if (driverId)
        await sendReminderNotification(
          driverId,
          "Ride Starts in 5 Minutes",
          msg,
          booking.id,
          driverEmail,
          `Ride ${trackingId} starts in 5 minutes`,
        );
      await sendReminderNotification(
        customerId,
        "Your Ride Starts in 5 Minutes",
        msg,
        booking.id,
        customerEmail,
        "Your ride starts in 5 minutes",
      );
    }
  }
  // 5 mins AFTER slot - trip hasn't started, alert admin
  const plus5 = slotMs + 5 * 60 * 1000;
  const notYetStarted = ["ACCEPTED", "ARRIVED"].includes(booking.status);
  if (
    notYetStarted &&
    isDue(plus5) &&
    !(await hasReminder(booking.id, "late_start"))
  ) {
    await markReminder(booking.id, "late_start");
    const driverInfo = `Driver: ${booking.driver?.name ?? "Unknown"} | Customer: ${booking.customer?.name ?? "Unknown"} | Tracking: ${trackingId}`;
    await notifyAdmins(
      "Trip Not Started on Time",
      `Booking ${trackingId} was scheduled for ${when} but has not started. ${driverInfo}`,
      "BOOKING_REMINDER",
      booking.id,
    );
    const admins = await prisma.user.findMany({
      where: { role: "ADMIN", isActive: true },
      select: { email: true },
    });
    admins.forEach((a) =>
      sendReminderNotification(
        "",
        "Trip Not Started on Time",
        `${driverInfo}. The trip was scheduled for ${when} and has not been started.`,
        booking.id,
        a.email,
        `Urgent: booking ${trackingId} has not started`,
      ),
    );
  }

  // ── IN_PROGRESS: Mid-ride and end reminders ──────────────────────
  if (booking.status === "IN_PROGRESS") {
    // Older trips have no startedAt; updatedAt is the closest we have.
    const tripStartMs = (booking.startedAt ?? booking.updatedAt).getTime();
    // After an extension the time-left reminders are sent again for the new end.
    const endKey = (minutes: number) => `end_${minutes}${extensionHours ? `_ext${extensionHours}` : ""}`;
    const halfMs = tripStartMs + durationMs / 2;
    const end10Ms = tripStartMs + durationMs - 10 * 60 * 1000;
    const end20Ms = tripStartMs + durationMs - 20 * 60 * 1000;
    const end30Ms = tripStartMs + durationMs - 30 * 60 * 1000;
    const startPlus10Ms = tripStartMs + 10 * 60 * 1000;

    // 10 mins after the trip starts - "ride has begun" confirmation
    if (
      isDue(startPlus10Ms) &&
      !(await hasReminder(booking.id, "started_10"))
    ) {
      await markReminder(booking.id, "started_10");
      const msg = `Your ${booking.packageType} ride is underway. It is scheduled to last ${hoursText(duration)}.`;
      if (driverId)
        await sendReminderNotification(
          driverId,
          "Ride In Progress",
          msg,
          booking.id,
          driverEmail,
          `Ride ${trackingId} - In Progress`,
        );
      await sendReminderNotification(
        customerId,
        "Your Ride Is Underway",
        msg,
        booking.id,
        customerEmail,
        `Your Ride ${trackingId} - In Progress`,
      );
    }

    // Halfway reminder
    if (
      isDue(halfMs) &&
      !(await hasReminder(booking.id, "halfway"))
    ) {
      await markReminder(booking.id, "halfway");
      const msg = `You are halfway through your ${booking.packageType} ride, with ${hoursText(duration / 2)} remaining.`;
      if (driverId)
        await sendReminderNotification(
          driverId,
          "Halfway Through Ride",
          msg,
          booking.id,
          driverEmail,
          `Ride ${trackingId} - Halfway`,
        );
      await sendReminderNotification(
        customerId,
        "Halfway Through Your Ride",
        msg,
        booking.id,
        customerEmail,
        `Your Ride ${trackingId} - Halfway`,
      );
    }

    // 30 mins before end
    if (
      isDue(end30Ms) &&
      !(await hasReminder(booking.id, endKey(30)))
    ) {
      await markReminder(booking.id, endKey(30));
      const msg = `You have 30 minutes remaining on your ${booking.packageType} ride. It can be extended in the app if more time is needed.`;
      if (driverId)
        await sendReminderNotification(
          driverId,
          "30 Minutes Remaining",
          msg,
          booking.id,
          driverEmail,
          `Ride ${trackingId} - 30 Minutes Left`,
        );
      await sendReminderNotification(
        customerId,
        "30 Minutes Left on Your Ride",
        msg,
        booking.id,
        customerEmail,
        `Your Ride ${trackingId} - 30 Minutes Left`,
      );
    }

    // 20 mins before end
    if (
      isDue(end20Ms) &&
      !(await hasReminder(booking.id, endKey(20)))
    ) {
      await markReminder(booking.id, endKey(20));
      const msg = `You have 20 minutes remaining on your ${booking.packageType} ride.`;
      if (driverId)
        await sendReminderNotification(
          driverId,
          "20 Minutes Remaining",
          msg,
          booking.id,
          driverEmail,
          `Ride ${trackingId} - 20 Minutes Left`,
        );
      await sendReminderNotification(
        customerId,
        "20 Minutes Left on Your Ride",
        msg,
        booking.id,
        customerEmail,
        `Your Ride ${trackingId} - 20 Minutes Left`,
      );
    }

    // 10 mins before end
    if (
      isDue(end10Ms) &&
      !(await hasReminder(booking.id, endKey(10)))
    ) {
      await markReminder(booking.id, endKey(10));
      const msg = `You have 10 minutes remaining on your ${booking.packageType} ride. It can be extended in the app if more time is needed.`;
      if (driverId)
        await sendReminderNotification(
          driverId,
          "10 Minutes Remaining",
          msg,
          booking.id,
          driverEmail,
          `Ride ${trackingId} - 10 Minutes Left`,
        );
      await sendReminderNotification(
        customerId,
        "10 Minutes Left on Your Ride",
        msg,
        booking.id,
        customerEmail,
        `Your Ride ${trackingId} - 10 Minutes Left`,
      );
    }
  }
}
