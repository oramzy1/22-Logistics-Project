// Destinations the business doesn't serve yet. Admins switch Rivers LGAs and
// interstate destinations on/off; the pricing for a switched-off place is kept
// so it can be re-enabled later. Stored as AppSettings rows:
//   route_blocked:lga:<LGA>     = "1" (blocked) | "0" (available)
//   route_blocked:state:<State> = "1" | "0"
// They are also served in /admin/public/prices, so the apps can grey them out.
import prisma from "./prisma";
import { PH_LGAS } from "./locationFees";

export const ROUTE_BLOCKED_PREFIX = "route_blocked:";
export const blockedKey = (kind: "lga" | "state", name: string) => `${ROUTE_BLOCKED_PREFIX}${kind}:${name}`;

export class ServiceAreaError extends Error {}

export async function getBlockedAreas() {
  const rows = await prisma.appSettings.findMany({ where: { key: { startsWith: ROUTE_BLOCKED_PREFIX } } });
  const lgas = new Set<string>();
  const states = new Set<string>();
  for (const r of rows) {
    if (r.value !== "1") continue;
    const [, kind, ...rest] = r.key.split(":");
    const name = rest.join(":");
    // The core service area can never be switched off.
    if (kind === "lga" && !PH_LGAS.includes(name)) lgas.add(name);
    if (kind === "state") states.add(name);
  }
  return { lgas, states };
}

/** Throws ServiceAreaError with a customer-facing message if any place is switched off. */
export function assertServiceable(
  blocked: { lgas: Set<string>; states: Set<string> },
  i: { pickupLGA?: string | null; dropoffLGA?: string | null; interstateState?: string | null },
) {
  if (i.interstateState && blocked.states.has(i.interstateState))
    throw new ServiceAreaError(`We don't currently operate trips to ${i.interstateState}. Please choose another destination.`);
  for (const lga of [i.pickupLGA, i.dropoffLGA])
    if (lga && blocked.lgas.has(lga))
      throw new ServiceAreaError(`We don't currently operate in ${lga} LGA. Please choose another location.`);
}
