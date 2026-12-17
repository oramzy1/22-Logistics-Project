import prisma from "./prisma";
import { airportServiceLabel } from "./tripLabels";
import { computeLocationFees, OUT_OF_LGA_FEE } from "./locationFees";
import { getAirportPrices, getCustomExtraPrice, getPackagePrices, getUpgradePrice, getAirportFuelPrices, getFuelQuotes } from "./getPrices";

export const AIRPORT_SERVICES = ["AIRPORT_PICKUP", "AIRPORT_DROPOFF", "AIRPORT_ROUND_TRIP"] as const;
export type AirportService = (typeof AIRPORT_SERVICES)[number];
export const isAirportService = (v: unknown): v is AirportService =>
  (AIRPORT_SERVICES as readonly unknown[]).includes(v);
export class PricingError extends Error {}

export type PriceItem = { key: string; label: string; amount: number; detail?: string };

export async function computeBookingPrice(i: {
  packageType: string; airportService?: string; addOnKeys?: string[]; fueling?: boolean; customExtra?: string; multiDayCount?: number;
}) {
  const isAirport = i.packageType === "Airport Schedule";
  const isMulti = i.packageType === "Multi-day";

  let base = 0;
  if (isAirport) {
    if (!isAirportService(i.airportService)) throw new PricingError("Please select an airport service");
    base = (await getAirportPrices())[i.airportService] ?? 0;
  } else {
    base = (await getPackagePrices())[i.packageType] ?? 0;
  }
  if (!base) throw new PricingError("Invalid package type or custom pricing required");

  const basePerDay = base;
  let days = 1;
  if (isMulti) {
    days = Number(i.multiDayCount);
    if (!Number.isInteger(days) || days < 1 || days > 14)
      throw new PricingError("Please select a valid number of days (1-14)");
    base *= days;
  }

  const keys = Array.from(new Set(i.addOnKeys ?? []));
  const catalog = keys.length
    ? await prisma.addOn.findMany({ where: { key: { in: keys }, isActive: true }, orderBy: { sortOrder: "asc" } })
    : [];
  if (catalog.length !== keys.length) throw new PricingError("One or more selected add-ons are no longer available");
  const addOnsTotal = catalog.reduce((s, a) => s + a.price, 0);

  const includeFuel = !isMulti && (isAirport || !!i.fueling);
  const fuelQuote = includeFuel
    ? (await getFuelQuotes())[isAirport ? i.airportService! : i.packageType]
    : undefined;
  const fuel = fuelQuote?.amount ?? 0;

  const custom = i.customExtra?.trim().slice(0, 15) ?? "";
  const customPrice = custom ? await getCustomExtraPrice() : 0;

  const fuelLabel = isAirport ? "Fueling (Included)" : "Fueling (Pre-paid)";
  const baseLabel = isAirport
    ? `${airportServiceLabel(i.airportService) || "Airport"} rate`
    : isMulti
      ? "Multi-day rate"
      : `${i.packageType} rate`;

  // Line items shown to the customer before payment (the subtotal breakdown).
  const items: PriceItem[] = [
    {
      key: "base",
      label: baseLabel,
      amount: base,
      ...(isMulti ? { detail: `₦${basePerDay.toLocaleString("en-NG")}/day × ${days} day${days > 1 ? "s" : ""}` } : {}),
    },
    ...catalog.map((a) => ({ key: `addon:${a.key}`, label: a.label, amount: a.price })),
    ...(includeFuel
      ? [{
          key: "fuel",
          label: fuelLabel,
          amount: fuel,
          ...(fuelQuote?.litres
            ? { detail: `Approx. ${fuelQuote.litres} L × ₦${fuelQuote.pricePerLitre!.toLocaleString("en-NG")}/L` }
            : {}),
        }]
      : []),
    ...(custom ? [{ key: "custom", label: `Other: ${custom}`, amount: customPrice }] : []),
  ];

  return {
    base, basePerDay, days, addOnsTotal, fuel, customPrice, items,
    subtotal: base + addOnsTotal + fuel + customPrice,
    fuelAddOnAmount: includeFuel ? fuel : null,
    fuelLitres: includeFuel ? fuelQuote?.litres ?? null : null,
    labels: [
      ...catalog.map((a) => a.label),
      includeFuel ? fuelLabel : null,
      custom || null,
    ].filter((v): v is string => !!v),
  };
}

/**
 * Final itemised price = package price + location charges.
 * Multi-day INTRA-STATE: multi-day daily rate × days.
 * Multi-day INTER-STATE: destination state's daily rate × days, replacing the
 * multi-day rate (never both). Other packages: an interstate fee is added on top.
 */
export function combineLocationPricing(
  price: Pick<Awaited<ReturnType<typeof computeBookingPrice>>, "items" | "subtotal" | "base">,
  location: ReturnType<typeof computeLocationFees>,
  packageType: string,
) {
  const replacesBase = packageType === "Multi-day" && !!location.interstateState;
  const items: PriceItem[] = replacesBase ? price.items.filter((i) => i.key !== "base") : [...price.items];

  if (location.interstateState) {
    const days = `${location.interstateDays} day${location.interstateDays > 1 ? "s" : ""}`;
    items.splice(replacesBase ? 0 : 1, 0, {
      key: "interstate",
      label: replacesBase ? `Multi-day rate: ${location.interstateState}` : `Interstate: ${location.interstateState}`,
      amount: location.interstateFee,
      detail: `₦${location.interstateRatePerDay.toLocaleString("en-NG")}/day × ${days}`,
    });
  }
  if (location.pickupOutside)
    items.push({ key: "lga:pickup", label: `Pick-up outside PH (${location.pickupOutside})`, amount: OUT_OF_LGA_FEE });
  if (location.dropoffOutside)
    items.push({ key: "lga:dropoff", label: `Drop-off outside PH (${location.dropoffOutside})`, amount: OUT_OF_LGA_FEE });

  return { items, total: price.subtotal - (replacesBase ? price.base : 0) + location.total };
}

export async function getUpgradeQuote(
  booking: { packageType: string | null; addOns: string[]; fuelAddOnAmount: number | null },
  service: AirportService,
) {
  const pkg = booking.packageType ?? "";
  const [pkgPrices, airportPrices, airportFuel, configured, discountRow] = await Promise.all([
    getPackagePrices(), getAirportPrices(), getAirportFuelPrices(), getUpgradePrice(service, pkg),
    prisma.appSettings.findUnique({ where: { key: "price_airport_upgrade_discount" } }),
  ]);

  // Admin-set matrix wins. Fallback = old behaviour, but against the ride's BASE price
  // (not totalAmount, which includes add-ons/promo/interstate fees).
  const discountPct = parseFloat(discountRow?.value ?? "0") || 0;
  const baseUpgradeAmount =
    configured > 0
      ? Math.round(configured)
      : Math.round(Math.max(0, (airportPrices[service] ?? 0) - (pkgPrices[pkg] ?? 0)) * (1 - discountPct / 100));

  const hadFuelAddOn = booking.addOns.some((a) => a.toLowerCase().includes("fuel"));
  const fuelTopUpAmount = hadFuelAddOn
    ? Math.max(0, (airportFuel[service] ?? 0) - (booking.fuelAddOnAmount ?? 0))
    : 0;

  return { baseUpgradeAmount, fuelTopUpAmount, upgradeAmount: baseUpgradeAmount + fuelTopUpAmount, hadFuelAddOn };
}