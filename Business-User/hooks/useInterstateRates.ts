// Business-User/hooks/useInterstateRates.ts
// Interstate destinations + per-day surcharge, managed in the admin dashboard.
import { useEffect, useState } from "react";
import apiClient from "@/api/api";
import { socketService } from "@/api/socket.service";
import { INTERSTATE_STATES } from "@/src/utils/nigeriaLocations";

export type InterstateRate = { state: string; pricePerDay: number };

// Shown only until the first successful fetch (or if the server is unreachable).
// The server always prices the booking from its own table.
const FALLBACK: InterstateRate[] = INTERSTATE_STATES.map((s) => ({ state: s.label, pricePerDay: s.price }));

let cached: InterstateRate[] | null = null;
let inflight: Promise<InterstateRate[]> | null = null;

function fetchRates(): Promise<InterstateRate[]> {
  if (inflight) return inflight;
  inflight = apiClient
    .get<InterstateRate[]>("/admin/public/interstate-rates")
    .then((r) => {
      cached = Array.isArray(r.data) ? r.data : FALLBACK;
      return cached;
    })
    .catch(() => cached ?? FALLBACK)
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export function useInterstateRates() {
  const [rates, setRates] = useState<InterstateRate[]>(cached ?? FALLBACK);

  useEffect(() => {
    let alive = true;
    const refresh = () => fetchRates().then((r) => alive && setRates(r));
    refresh();
    // Admin edits emit "prices:updated"
    const unsubscribe = socketService.onPricesUpdated(() => {
      cached = null;
      refresh();
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  return rates;
}
