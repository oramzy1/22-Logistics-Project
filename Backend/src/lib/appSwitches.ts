// On/off switches the admin sets in Settings → Individual & Business Controls.
// Stored in AppSettings as "true" / "false"; a missing row means the default.
import prisma from "./prisma";
import { cacheDel, cacheGet, cacheSet } from "./redis";

export const SWITCHES = {
  /** Off: nobody can create a new business account (existing ones keep working). */
  allow_business_registration: { default: true, label: "New Business Registrations" },
  /** Off: customers who sign up with a password can sign in and book before confirming their email. */
  require_email_verification: { default: true, label: "Require Email Verification" },
  /** On: a booking needs a free fleet car for its whole trip (Fleet page). */
  fleet_enforce: { default: false, label: "Fleet availability check" },
  /** On: customers pick the type, model and car. Turns the availability check on too. */
  fleet_selection: { default: false, label: "Customers choose their car" },
} as const;
export type SwitchKey = keyof typeof SWITCHES;

export const isSwitchKey = (k: string): k is SwitchKey => k in SWITCHES;
const CACHE_KEY = "app:switches";

export async function getSwitches(): Promise<Record<SwitchKey, boolean>> {
  const cached = await cacheGet<Record<SwitchKey, boolean>>(CACHE_KEY);
  if (cached) return cached;
  const keys = Object.keys(SWITCHES) as SwitchKey[];
  const rows = await prisma.appSettings.findMany({ where: { key: { in: keys } } });
  const out = Object.fromEntries(
    keys.map((k) => {
      const row = rows.find((r) => r.key === k);
      return [k, row ? row.value === "true" : SWITCHES[k].default];
    }),
  ) as Record<SwitchKey, boolean>;
  await cacheSet(CACHE_KEY, out, 60);
  return out;
}

export const getSwitch = async (key: SwitchKey) => (await getSwitches())[key];
export const forgetSwitches = () => cacheDel(CACHE_KEY);

export const BUSINESS_PAUSED_MESSAGE =
  "New business accounts are paused at the moment. You can still book as an individual, or try again later.";
export const VERIFY_FIRST_MESSAGE = "Please verify your email first.";
