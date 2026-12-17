// Places the business doesn't serve (route not plied yet, or temporarily unsafe).
// Admins block a whole state or individual LGAs, with a reason customers see.
// Stored as AppSettings rows, value = reason ("" = default reason):
//   route_blocked:<State>          whole state (never "Rivers")
//   route_blocked:<State>|<LGA>    one LGA (Port Harcourt / Obio-Akpor can't be blocked)
// Unblocking deletes the row. Prices and fuel litres are untouched, so a place
// can be re-opened at any time.
import prisma from "./prisma";
import { PH_LGAS } from "./locationFees";
import { lgasForState, NIGERIA_LGAS } from "./nigeriaLgas";
import { cacheDel, cacheGet, cacheSet } from "./redis";

export const ROUTE_BLOCKED_PREFIX = "route_blocked:";
export const HOME_STATE = "Rivers";
export const DEFAULT_BLOCK_REASON = "We don't currently operate in this area.";
const CACHE_KEY = "public:service_areas";

export const isServiceAreaSettingKey = (key: string) => key.startsWith(ROUTE_BLOCKED_PREFIX);
export const areaKey = (state: string, lga?: string | null) =>
  `${ROUTE_BLOCKED_PREFIX}${state}${lga ? `|${lga}` : ""}`;

export class ServiceAreaError extends Error {}

export type BlockedAreas = {
  /** state -> reason */
  states: Map<string, string>;
  /** "State|LGA" -> reason */
  lgas: Map<string, string>;
};

const reasonOf = (v: string) => v.trim() || DEFAULT_BLOCK_REASON;

export async function getBlockedAreas(): Promise<BlockedAreas> {
  const rows = await prisma.appSettings.findMany({ where: { key: { startsWith: ROUTE_BLOCKED_PREFIX } } });
  const states = new Map<string, string>();
  const lgas = new Map<string, string>();
  for (const r of rows) {
    const rest = r.key.slice(ROUTE_BLOCKED_PREFIX.length);
    const [state, lga] = rest.split("|");
    if (!state) continue;
    if (lga) {
      if (state === HOME_STATE && PH_LGAS.includes(lga)) continue; // core area is always open
      lgas.set(`${state}|${lga}`, reasonOf(r.value));
    } else if (state !== HOME_STATE) {
      states.set(state, reasonOf(r.value));
    }
  }
  return { states, lgas };
}

export type ServiceAreaPayload = {
  states: {
    name: string;
    blockedReason: string | null;
    lgas: { name: string; blockedReason: string | null; locked?: boolean }[];
  }[];
};

/** Rivers first, then the admin's interstate destinations (with their LGAs if known). */
export async function getServiceAreas(interstateStates: string[], opts: { fresh?: boolean } = {}): Promise<ServiceAreaPayload> {
  if (!opts.fresh) {
    const cached = await cacheGet<ServiceAreaPayload>(CACHE_KEY);
    if (cached) return cached;
  }
  const blocked = await getBlockedAreas();
  const names = [HOME_STATE, ...interstateStates.filter((s) => s !== HOME_STATE)];
  const payload: ServiceAreaPayload = {
    states: names.map((name) => ({
      name,
      blockedReason: blocked.states.get(name) ?? null,
      lgas: lgasForState(name).map((lga) => {
        const locked = name === HOME_STATE && PH_LGAS.includes(lga);
        return {
          name: lga,
          blockedReason: locked ? null : blocked.lgas.get(`${name}|${lga}`) ?? null,
          ...(locked ? { locked: true } : {}),
        };
      }),
    })),
  };
  await cacheSet(CACHE_KEY, payload, 300);
  return payload;
}

export async function setAreaBlocked(
  input: { state?: unknown; lga?: unknown; blocked?: unknown; reason?: unknown },
  knownStates: string[],
  adminId: string,
) {
  const state = typeof input.state === "string" ? input.state.trim() : "";
  const lga = typeof input.lga === "string" && input.lga.trim() ? input.lga.trim() : null;
  const reason = typeof input.reason === "string" ? input.reason.trim().slice(0, 200) : "";
  if (!state || !(state in NIGERIA_LGAS || knownStates.includes(state)))
    throw new ServiceAreaError("Unknown state");
  if (lga && !lgasForState(state).includes(lga)) throw new ServiceAreaError(`Unknown LGA for ${state}`);
  if (!lga && state === HOME_STATE) throw new ServiceAreaError("Rivers State can't be blocked as a whole; block its LGAs instead");
  if (lga && state === HOME_STATE && PH_LGAS.includes(lga))
    throw new ServiceAreaError(`${lga} is part of the core service area and can't be blocked`);

  const key = areaKey(state, lga);
  if (input.blocked === true) {
    await prisma.appSettings.upsert({
      where: { key },
      update: { value: reason, updatedBy: adminId },
      create: { key, value: reason, label: `Blocked: ${lga ? `${lga}, ` : ""}${state}`, updatedBy: adminId },
    });
  } else {
    await prisma.appSettings.deleteMany({ where: { key } });
  }
  await cacheDel(CACHE_KEY);
  return { state, lga, blocked: input.blocked === true, reason: input.blocked === true ? reasonOf(reason) : null };
}

export async function clearServiceAreaCache() {
  await cacheDel(CACHE_KEY);
}

/**
 * Throws ServiceAreaError (customer-facing message) if the trip touches a
 * blocked place. pickup/dropoff LGAs are Rivers LGAs; interstateLGA belongs
 * to interstateState.
 */
export function assertServiceable(
  blocked: BlockedAreas,
  i: {
    pickupLGA?: string | null;
    dropoffLGA?: string | null;
    interstateState?: string | null;
    interstateLGA?: string | null;
  },
) {
  for (const lga of [i.pickupLGA, i.dropoffLGA]) {
    const reason = lga ? blocked.lgas.get(`${HOME_STATE}|${lga}`) : undefined;
    if (reason) throw new ServiceAreaError(`${lga} is not available: ${reason}`);
  }
  const state = i.interstateState;
  if (!state) return;
  const stateReason = blocked.states.get(state);
  if (stateReason) throw new ServiceAreaError(`${state} is not available: ${stateReason}`);

  const known = lgasForState(state);
  const lga = i.interstateLGA?.trim() || null;
  if (lga) {
    if (known.length && !known.includes(lga)) throw new ServiceAreaError(`Unknown destination area ${lga} in ${state}`);
    const reason = blocked.lgas.get(`${state}|${lga}`);
    if (reason) throw new ServiceAreaError(`${lga}, ${state} is not available: ${reason}`);
  } else if ([...blocked.lgas.keys()].some((k) => k.startsWith(`${state}|`))) {
    // Older app builds can't choose an area; parts of this state are closed.
    throw new ServiceAreaError(
      `Some areas of ${state} are currently unavailable. Please update the app and choose your destination area.`,
    );
  }
}
