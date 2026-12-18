// Human-readable labels for booking service details.
// Keep in sync with Backend/src/lib/tripLabels.ts, Driver/src/utils/tripLabels.ts, Business-User/src/utils/tripLabels.ts
// (separate packages, no shared module).

export const AIRPORT_SERVICE_LABEL: Record<string, string> = {
  AIRPORT_PICKUP: "Airport Pickup",
  AIRPORT_DROPOFF: "Airport Drop-off",
  AIRPORT_ROUND_TRIP: "Airport Round Trip",
};

/** Short form, used where "Airport" is already implied by context. */
export const AIRPORT_SERVICE_SHORT: Record<string, string> = {
  AIRPORT_PICKUP: "Pickup",
  AIRPORT_DROPOFF: "Drop-off",
  AIRPORT_ROUND_TRIP: "Round Trip",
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
  return b.packageType ?? "-";
}

/**
 * Label / value / sub-line for the "duration" footer on trip cards.
 *  - Airport:   AIRPORT SERVICE   · "Round Trip"  · "Airport Schedule"
 *  - Multi-day: MULTI-DAY TRIP    · "3 Days"      · "Inter-State"
 *  - Hourly:    ESTIMATED DURATION· "6 Hours"     · "09:00 AM - 03:00 PM"
 */
export function tripFooter(b: TripLike): { label: string; value: string; sub: string } {
  if (isAirportTrip(b)) {
    return {
      label: "AIRPORT SERVICE",
      value: b.airportService
        ? AIRPORT_SERVICE_SHORT[b.airportService] ?? b.airportService
        : "Not specified",
      sub: "Airport Schedule",
    };
  }
  if (isMultiDayTrip(b)) {
    return {
      label: "MULTI-DAY TRIP",
      value: b.duration && b.duration !== "Multi-Day" ? b.duration : "Multi-day",
      sub: multiDayTripLabel(b.multiDayTripType) || "Multi-day",
    };
  }
  return {
    label: "SCHEDULED DURATION",
    value: b.packageType ?? "-",
    sub: b.duration ?? "Hourly",
  };
}
