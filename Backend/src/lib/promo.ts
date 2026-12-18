import type { PromoCode } from "@prisma/client";
import prisma from "./prisma";

export class PromoError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

export async function calculatePromoDiscount(code: string, userId: string, amount: number) {
  const [user, promo] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { role: true } }),
    prisma.promoCode.findUnique({ where: { code: code.toUpperCase() } }),
  ]);
  if (!promo || !promo.isActive) throw new PromoError("Invalid or inactive promo code", 404);
  if (promo.expiresAt && new Date() > promo.expiresAt) throw new PromoError("Promo code has expired");
  if (promo.usageLimit && promo.usedCount >= promo.usageLimit) throw new PromoError("Promo code usage limit reached");
  if (promo.minBookingAmount && amount < promo.minBookingAmount)
    throw new PromoError(`Minimum booking amount is ₦${promo.minBookingAmount.toLocaleString()}`);
  if (promo.targetType === "USER_SPECIFIC" && !promo.targetUserIds.includes(userId))
    throw new PromoError("This promo code is not available for your account", 403);
  if (promo.targetType === "INDIVIDUAL" && user?.role !== "INDIVIDUAL")
    throw new PromoError("This promo is for individual customers only", 403);
  if (promo.targetType === "BUSINESS" && user?.role !== "BUSINESS")
    throw new PromoError("This promo is for business customers only", 403);
  if (await prisma.promoUsage.findFirst({ where: { promoId: promo.id, userId } }))
    throw new PromoError("You have already used this promo code");

  let discountAmount =
    promo.discountType === "PERCENTAGE"
      ? Math.min((amount * promo.discountValue) / 100, promo.maxDiscount ?? Infinity)
      : Math.min(promo.discountValue, amount);
  discountAmount = Math.round(discountAmount); // whole naira, so Paystack kobo stays an integer

  return { promo, code: promo.code, discountAmount, finalAmount: amount - discountAmount };
}

type PromoInput = Pick<
  PromoCode,
  "description" | "discountType" | "discountValue" | "minBookingAmount" | "maxDiscount" | "usageLimit" | "expiresAt" | "targetType" | "targetUserIds"
>;

const TARGETS = ["ALL", "INDIVIDUAL", "BUSINESS", "USER_SPECIFIC"];

/** A chosen expiry day counts in full, Nigerian time. */
function parseExpiry(value: unknown): Date | null {
  if (value === null || value === "") return null;
  const text = String(value);
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T23:59:59+01:00` : text);
  if (Number.isNaN(date.getTime())) throw new PromoError("Please enter a valid expiry date");
  if (date <= new Date()) throw new PromoError("The expiry date must be in the future");
  return date;
}

/**
 * Validates the admin's promo details. When editing, pass the saved promo:
 * fields left out keep their value, and null clears an optional one.
 */
export function parsePromoInput(body: Record<string, unknown>, current?: PromoInput & { usedCount: number }): PromoInput {
  const pick = (key: keyof PromoInput, fallback: unknown) => body[key] ?? (body[key] === undefined ? current?.[key] : undefined) ?? fallback;
  const optionalAmount = (key: "minBookingAmount" | "maxDiscount" | "usageLimit", label: string) => {
    const raw = pick(key, null);
    if (raw === null || raw === "") return null;
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0) throw new PromoError(`${label} must be more than 0, or left blank`);
    return n;
  };

  const discountType = pick("discountType", "PERCENTAGE") as PromoCode["discountType"];
  if (!["PERCENTAGE", "FIXED"].includes(discountType)) throw new PromoError("Please select a valid discount type");
  const discountValue = Number(pick("discountValue", NaN));
  if (!Number.isFinite(discountValue) || discountValue <= 0) throw new PromoError("Discount value must be more than 0");
  if (discountType === "PERCENTAGE" && discountValue > 100) throw new PromoError("A percentage discount cannot be more than 100%");

  const usageLimit = optionalAmount("usageLimit", "Usage limit");
  if (usageLimit !== null && !Number.isInteger(usageLimit)) throw new PromoError("Usage limit must be a whole number");
  if (usageLimit !== null && body.usageLimit !== undefined && current && usageLimit < current.usedCount)
    throw new PromoError(`This promo has already been used ${current.usedCount} time(s), so the usage limit cannot be lower than that`);

  const targetType = pick("targetType", "ALL") as PromoCode["targetType"];
  if (!TARGETS.includes(targetType)) throw new PromoError("Please select who the promo is for");
  const userIds = pick("targetUserIds", []);
  const targetUserIds = targetType === "USER_SPECIFIC" && Array.isArray(userIds) ? [...new Set(userIds.map(String))] : [];
  if (targetType === "USER_SPECIFIC" && !targetUserIds.length) throw new PromoError("Please select at least one user for this promo");

  return {
    description: String(pick("description", "")).trim() || null,
    discountType,
    discountValue,
    minBookingAmount: optionalAmount("minBookingAmount", "Minimum booking amount"),
    maxDiscount: discountType === "PERCENTAGE" ? optionalAmount("maxDiscount", "Maximum discount") : null,
    usageLimit,
    // An untouched expiry is kept as it is, even if it has already passed.
    expiresAt: body.expiresAt === undefined ? current?.expiresAt ?? null : parseExpiry(body.expiresAt),
    targetType,
    targetUserIds,
  };
}
