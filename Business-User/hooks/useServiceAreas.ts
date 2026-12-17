// Business-User/hooks/useServiceAreas.ts
// States / LGAs the admin has blocked (with reasons), plus each state's LGAs.
import { useEffect, useState } from "react";
import apiClient from "@/api/api";
import { socketService } from "@/api/socket.service";

export type ServiceArea = {
  name: string;
  blockedReason: string | null;
  lgas: { name: string; blockedReason: string | null; locked?: boolean }[];
};

let cached: ServiceArea[] | null = null;
let inflight: Promise<ServiceArea[]> | null = null;

function fetchAreas(): Promise<ServiceArea[]> {
  if (inflight) return inflight;
  inflight = apiClient
    .get<{ states: ServiceArea[] }>("/admin/public/service-areas")
    .then((r) => {
      cached = Array.isArray(r.data?.states) ? r.data.states : [];
      return cached;
    })
    .catch(() => cached ?? [])
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export function useServiceAreas() {
  const [areas, setAreas] = useState<ServiceArea[]>(cached ?? []);
  useEffect(() => {
    let alive = true;
    const refresh = () => fetchAreas().then((a) => alive && setAreas(a));
    refresh();
    const unsubscribe = socketService.onPricesUpdated(() => {
      cached = null;
      refresh();
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  const state = (name?: string | null) => areas.find((a) => a.name === name) ?? null;
  return {
    areas,
    state,
    /** Reason a state is closed, or null. */
    stateReason: (name?: string | null) => state(name)?.blockedReason ?? null,
    /** Reason an LGA of a state is closed, or null. */
    lgaReason: (stateName: string, lga?: string | null) =>
      (lga && state(stateName)?.lgas.find((l) => l.name === lga)?.blockedReason) || null,
  };
}
