import crypto from "crypto";
import prisma from "./prisma";

/** 6-digit one-time code from a CSPRNG (verification, reset, action OTPs). */
export const generateOtp = () => crypto.randomInt(100000, 1000000).toString();

/** Hashed OTP + 15-minute expiry, as stored on the user row. */
export const generateCode = () => {
  const code = generateOtp();
  const hashed = crypto.createHash("sha256").update(code).digest("hex");
  const expiry = new Date(Date.now() + 15 * 60 * 1000);
  return { code, hashed, expiry };
};

const TRACKING_DIGITS = 8;

/** Random tracking id, e.g. "LOG-48213907" (10^8 space). */
export const randomTrackingId = () =>
  `LOG-${crypto.randomInt(0, 10 ** TRACKING_DIGITS).toString().padStart(TRACKING_DIGITS, "0")}`;

/**
 * Tracking id not yet used by any booking. The @unique constraint on
 * Booking.trackingId remains the final guard (see isUniqueViolation).
 */
export async function generateTrackingId(maxAttempts = 5): Promise<string> {
  for (let i = 0; i < maxAttempts; i++) {
    const id = randomTrackingId();
    const taken = await prisma.booking.findUnique({ where: { trackingId: id }, select: { id: true } });
    if (!taken) return id;
  }
  throw new Error("Could not allocate a unique tracking id");
}

/** Prisma unique-constraint error on the given field. */
export const isUniqueViolation = (e: unknown, field: string) =>
  typeof e === "object" &&
  e !== null &&
  (e as { code?: string }).code === "P2002" &&
  JSON.stringify((e as { meta?: unknown }).meta ?? "").includes(field);
