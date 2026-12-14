// Human-readable labels for booking service details.
// Keep in sync with Driver/src/utils/tripLabels.ts, Business-User/src/utils/tripLabels.ts
// and ADMIN/src/lib/tripLabels.ts (separate packages, no shared module).

export const AIRPORT_SERVICE_LABEL: Record<string, string> = {
  AIRPORT_PICKUP: "Airport Pickup",
  AIRPORT_DROPOFF: "Airport Drop-off",
  AIRPORT_ROUND_TRIP: "Airport Round Trip",
};

export const MULTI_DAY_LABEL: Record<string, string> = {
  INTRA_STATE: "Intra-State",
  INTER_STATE: "Inter-State",
};

export type TripLike = {
  packageType?: string | null;
  airportService?: string | null;
  multiDayTripType?: string | null;
  duration?: string | null;
};

export const airportServiceLabel = (v?: string | null) =>
  v ? AIRPORT_SERVICE_LABEL[v] ?? v : "";

export const multiDayTripLabel = (v?: string | null) =>
  v ? MULTI_DAY_LABEL[v] ?? v : "";

export const isAirportTrip = (b: TripLike) =>
  b.packageType === "Airport Schedule" || !!b.airportService;

export const isMultiDayTrip = (b: TripLike) =>
  b.packageType === "Multi-day" || !!b.multiDayTripType;

/** One-line summary, e.g. "Airport Round Trip", "Multi-day · Inter-State · 3 Days", "6 Hours". */
export function serviceSummary(b: TripLike): string {
  if (isAirportTrip(b)) return airportServiceLabel(b.airportService) || "Airport Schedule";
  if (isMultiDayTrip(b)) {
    return ["Multi-day", multiDayTripLabel(b.multiDayTripType), b.duration]
      .filter(Boolean)
      .join(" · ");
  }
  return b.packageType ?? "Ride";
}
