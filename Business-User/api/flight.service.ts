// Flight lookups for airport schedules (Backend/src/controllers/flight.controller.ts).
import apiClient from "./api";

export type FlightState = "SCHEDULED" | "DELAYED" | "DEPARTED" | "LANDED" | "CANCELLED" | "DIVERTED" | "UNKNOWN";

export type FlightInfo = {
  number: string;
  airline: string | null;
  direction: "ARRIVAL" | "DEPARTURE";
  route: string;
  state: FlightState;
  stateLabel: string;
  scheduledAt: string | null;
  estimatedAt: string | null;
  delayMinutes: number;
  terminal: string | null;
  international: boolean;
  suggestedPickupAt: string | null;
};

export type FlightLookupResult = {
  configured: boolean;
  found: boolean;
  number?: string;
  flight?: FlightInfo;
  warning?: string | null;
  message?: string;
};

export const FLIGHT_STATE_LABEL: Record<FlightState, string> = {
  SCHEDULED: "On schedule",
  DELAYED: "Delayed",
  DEPARTED: "In the air",
  LANDED: "Landed",
  CANCELLED: "Cancelled",
  DIVERTED: "Diverted",
  UNKNOWN: "Status unknown",
};

export const flightStateColor = (s: FlightState | string | null | undefined) =>
  s === "CANCELLED" || s === "DIVERTED" ? "#EF4444" : s === "DELAYED" ? "#F59E0B" : s === "LANDED" || s === "DEPARTED" ? "#3B82F6" : "#16A34A";

/** "2:20 PM" for today, else "Thu 25 Dec, 2:20 PM". */
export const formatFlightTime = (iso: string | null | undefined) => {
  if (!iso) return "time not known";
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  return d.toLocaleString("en-NG", sameDay ? { hour: "numeric", minute: "2-digit" } : { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
};

/** YYYY-MM-DD in the phone's time zone (customers are in Nigeria). */
export const localDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export const FlightService = {
  lookup: async (b: { flightNumber: string; date: string; airportService: string; terminalId: string | null }) =>
    (await apiClient.post("/bookings/flights/lookup", b)).data as FlightLookupResult,
  update: async (bookingId: string, flightNumber: string | null, flightDate: string | null) =>
    (await apiClient.patch(`/bookings/${bookingId}/flight`, { flightNumber, flightDate })).data,
};
