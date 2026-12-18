import { Request, Response } from "express";
import crypto from "crypto";
import prisma from "../lib/prisma";
import { getIO } from "../lib/socket";
import { notifyAdmins } from "../lib/notifications";
import { describeShortfall, isPaidInFull, PaystackTxn } from "../lib/paymentAmount";
import { finalizeBookingPayment } from "./booking.controller";
import { finalizeUpgradePayment } from "./upgrade.controller";

// An under/over-currency payment is never marked PAID. We still answer 200
// (a retry can't fix the amount) but alert admins to reconcile it manually.
async function flagMismatch(kind: string, id: string, txn: PaystackTxn, expected: number) {
  const detail = describeShortfall(txn, expected);
  console.error(`Webhook ${kind} ${id} amount mismatch: ${detail}`);
  await notifyAdmins(
    "Payment Amount Mismatch",
    `${kind} ${id}: ${detail}. This has not been marked as paid. Please reconcile it in Paystack.`,
    "PAYMENT_MISMATCH",
    kind === "Booking" ? id : undefined, // notification.bookingId is a Booking FK
  );
}

export const paystackWebhook = async (req: Request, res: Response) => {
  try {
    // Verify webhook signature
    const hash = crypto
      .createHmac("sha512", process.env.PAYSTACK_SECRET_KEY!)
      .update(req.body)
      .digest("hex");

    if (hash !== req.headers["x-paystack-signature"]) {
      return res.status(401).json({ message: "Invalid signature" });
    }

    let payload;
    try {
      payload = JSON.parse(req.body.toString("utf8"));
    } catch {
      return res.status(400).json({ message: "Invalid JSON payload" });
    }

    const { event, data } = payload ?? {};

    if (event === "charge.success") {
      if (typeof data?.reference !== "string" || !data.reference.trim()) {
        return res.status(400).json({ message: "Missing payment reference" });
      }
      const reference = data.reference;

      // Booking payment: same lifecycle as the in-app verify endpoint
      // (driver dispatch, admin alerts, customer notification). Idempotent.
      const booking = await prisma.booking.findFirst({
        where: { paymentRef: reference, paymentStatus: "UNPAID" },
        select: { id: true, totalAmount: true },
      });
      if (booking) {
        if (isPaidInFull(data, booking.totalAmount)) await finalizeBookingPayment(booking.id);
        else await flagMismatch("Booking", booking.id, data, booking.totalAmount);
      }

      // Airport upgrade: applies packageType + airportService and notifies
      // customer, driver and admins. Idempotent.
      const upgrade = await prisma.tripUpgrade.findFirst({
        where: { paymentRef: reference, paymentStatus: "UNPAID" },
        select: { id: true, upgradeAmount: true },
      });
      if (upgrade) {
        if (isPaidInFull(data, upgrade.upgradeAmount)) await finalizeUpgradePayment(upgrade.id);
        else await flagMismatch("Upgrade", upgrade.id, data, upgrade.upgradeAmount);
      }

      const extension = await prisma.tripExtension.findFirst({
        where: { paymentRef: reference, paymentStatus: "UNPAID" },
        include: {
          booking: {
            include: { driver: { select: { id: true } } },
          },
        },
      });
      if (extension && !isPaidInFull(data, extension.amount)) {
        await flagMismatch("Extension", extension.id, data, extension.amount);
      } else if (extension) {
        await prisma.tripExtension.update({
          where: { id: extension.id },
          data: { paymentStatus: "PAID" },
        });
        // Notify driver via socket
        if (extension.booking?.driverId) {
          getIO()
            .to(`user:${extension.booking.driverId}`)
            .emit("booking:updated", {
              id: extension.bookingId,
              extensionPaid: true,
              hours: extension.hours,
            });
        }
      }
    }

    // Acknowledge only after processing succeeds.
    res.sendStatus(200);
  } catch (error) {
    console.error("Webhook error:", error);
    res.sendStatus(500); // Allow Paystack to retry failed processing.
  }
};
