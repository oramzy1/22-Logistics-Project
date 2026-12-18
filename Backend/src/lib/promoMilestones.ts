import prisma from "./prisma";
import { sendPromoEmail } from "./email.service";
import { createNotification } from "./notifications";

// Used until an admin saves a policy. Keep in step with the defaults shown on
// the admin page (MILESTONE_KEYS in ADMIN/src/pages/Promotions.tsx).
const WELCOME_DEFAULT = { discount: 10, days: 14 };
const MILESTONE_DEFAULTS: Record<number, { prefix: string; discount: number; days: number }> = {
  1: { prefix: "WELCOME10", discount: 10, days: 14 },
  5: { prefix: "LOYAL15", discount: 15, days: 30 },
  10: { prefix: "VIP20", discount: 20, days: 30 },
  20: { prefix: "ELITE25", discount: 25, days: 30 },
};

/** A saved policy number, or the default when it is missing or out of range. */
const policyNumber = (saved: string | undefined, fallback: number, max: number) => {
  const n = Number(saved);
  return n > 0 && n <= max ? n : fallback;
};

const MILESTONE_COUNTS = [1, 5, 10, 20] as const;

async function getMilestoneSettings() {
  const keys = [
    "policy_welcome_enabled",
    "policy_welcome_discount",
    "policy_welcome_days",
    ...MILESTONE_COUNTS.flatMap((c) => [
      `milestone_${c}_enabled`,
      `milestone_${c}_discount`,
      `milestone_${c}_days`,
    ]),
  ];
  const rows = await prisma.appSettings.findMany({
    where: { key: { in: keys } },
  });
  const map: Record<string, string> = {};
  rows.forEach((r) => {
    map[r.key] = r.value;
  });
  return map;
}

// ── Called after every booking completion ─────────────────────
export async function checkAndGrantMilestonePromo(userId: string) {
  const completedCount = await prisma.booking.count({
    where: { customerId: userId, status: "COMPLETED", paymentStatus: "PAID" },
  });

  // Only fire on exact milestone counts
  if (!(MILESTONE_COUNTS as readonly number[]).includes(completedCount)) return;

  const settings = await getMilestoneSettings();
  const enabledKey = `milestone_${completedCount}_enabled`;
  if (settings[enabledKey] === "false") return; // admin disabled this milestone

  const defaults = MILESTONE_DEFAULTS[completedCount];
  const discount = policyNumber(settings[`milestone_${completedCount}_discount`], defaults.discount, 100);
  const days = policyNumber(settings[`milestone_${completedCount}_days`], defaults.days, 365);
  const prefix = defaults.prefix;
  const suffix = userId.slice(0, 6).toUpperCase();
  const code = `${prefix}-${suffix}`;
  const description = `${discount}% off as a reward for completing ${completedCount} trip${completedCount > 1 ? "s" : ""}.`;

  // Guard: don't double-issue
  const existing = await prisma.promoCode.findUnique({ where: { code } });
  if (existing) return;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { email: true, name: true },
  });
  if (!user) return;

  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

  await prisma.promoCode.create({
    data: {
      code,
      description,
      discountType: "PERCENTAGE",
      discountValue: discount,
      usageLimit: 1,
      expiresAt,
      targetType: "USER_SPECIFIC",
      targetUserIds: [userId],
      isActive: true,
      createdBy: "system",
    },
  });

  await createNotification(
    userId,
    "You Have Earned a Reward",
    `${description} Use code: ${code}`,
    "PROMO_GRANTED",
    undefined,
  );

  await sendPromoEmail(
    user.email,
    user.name,
    code,
    description,
    discount,
    "PERCENTAGE",
    expiresAt,
  );
}

/** Welcome promo for a new customer, however they signed up. Never blocks the sign-up. */
export async function grantNewUserPromo(user: { id: string; email: string; name: string; role: string }) {
  if (user.role !== "INDIVIDUAL") return;
  try {
    const settings = await getMilestoneSettings();
    if (settings["policy_welcome_enabled"] === "false") return;

    const discount = policyNumber(settings["policy_welcome_discount"], WELCOME_DEFAULT.discount, 100);
    const days = policyNumber(settings["policy_welcome_days"], WELCOME_DEFAULT.days, 365);
    const code = `NEW${Math.round(discount)}-${user.id.slice(0, 6).toUpperCase()}`;
    const description = `${discount}% off your first ride`;

    const existing = await prisma.promoCode.findUnique({ where: { code } });
    if (existing) return;

    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);

    await prisma.promoCode.create({
      data: {
        code,
        description,
        discountType: "PERCENTAGE",
        discountValue: discount,
        usageLimit: 1,
        expiresAt,
        targetType: "USER_SPECIFIC",
        targetUserIds: [user.id],
        isActive: true,
        createdBy: "system",
      },
    });

    await createNotification(
      user.id,
      "Welcome Offer Available",
      `Use code ${code} to enjoy ${description}. Valid for ${days} days.`,
      "PROMO_GRANTED",
      undefined,
    );

    await sendPromoEmail(user.email, user.name, code, description, discount, "PERCENTAGE", expiresAt);
  } catch (e) {
    console.error("New user promo failed:", e);
  }
}
