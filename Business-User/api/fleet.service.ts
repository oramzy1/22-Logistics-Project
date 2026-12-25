// Fleet availability and saved trips (Backend/src/controllers/fleet.controller.ts).
import apiClient from "./api";

export type FleetSlot = {
  scheduledAt: string;
  packageType: string;
  duration?: string;
  multiDayCount?: number;
  expectedDropoffAt?: string;
};

export type FleetSpec = { type?: string; brand?: string; model?: string; color?: string };

export type FleetUnit = {
  id: string;
  code: string;
  brand: string;
  model: string;
  type: string;
  color: string;
  seats: number | null;
  year: number | null;
  imageUrl: string | null;
  free: boolean;
  availableFrom: string | null;
};

export type FleetAvailability = {
  enforce: boolean;
  selection: boolean;
  available: boolean;
  freeCount?: number;
  suggestedAt?: string | null;
  bufferMinutes?: number;
  units?: FleetUnit[];
};

export type SavedTrip = {
  id: string;
  status: "WAITING" | "NOTIFIED";
  scheduledAt: string;
  summary: string;
  suggestedAt: string | null;
  notifiedAt: string | null;
  createdAt: string;
};

/** The error body the server sends when no car is free (HTTP 409). */
export type FleetBusy = { code: "FLEET_UNAVAILABLE" | "VEHICLE_UNAVAILABLE"; message: string; suggestedAt: string | null };
export const fleetBusy = (err: any): FleetBusy | null => {
  const d = err?.response?.data;
  return err?.response?.status === 409 && (d?.code === "FLEET_UNAVAILABLE" || d?.code === "VEHICLE_UNAVAILABLE") ? d : null;
};

export const TYPE_LABEL: Record<string, string> = {
  SEDAN: "Sedan", SUV: "SUV", HATCHBACK: "Hatchback", MINIVAN: "Minivan", VAN: "Van", BUS: "Bus", PICKUP: "Pickup", LUXURY: "Luxury",
};

export const FleetService = {
  config: async () =>
    (await apiClient.get("/bookings/fleet/config")).data as { enforce: boolean; selection: boolean; types: string[] },
  availability: async (slot: FleetSlot, vehicleSpec?: FleetSpec) =>
    (await apiClient.post("/bookings/fleet/availability", { ...slot, vehicleSpec })).data as FleetAvailability,
  saveTrip: async (payload: object) =>
    (await apiClient.post("/bookings/fleet/waitlist", { payload })).data as { message: string },
  savedTrips: async () => (await apiClient.get("/bookings/fleet/waitlist")).data as SavedTrip[],
  removeTrip: async (id: string) => (await apiClient.delete(`/bookings/fleet/waitlist/${id}`)).data as { message: string },
  bookTrip: async (id: string) => (await apiClient.post(`/bookings/fleet/waitlist/${id}/book`)).data,
};

/** "Thu 25 Dec, 2:15 PM" in the phone's time (customers are in Nigeria). */
export const formatSlot = (iso: string) =>
  new Date(iso).toLocaleString("en-NG", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
