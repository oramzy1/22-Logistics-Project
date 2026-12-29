// Business-User/context/BookingContext.tsx

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { AppState, AppStateStatus } from "react-native";
import { BookingService, BookingPayload } from "../api/booking.service";
import { useAuth } from "./AuthContext";

export type BookingStatus =
  | "PENDING"
  | "AWAITING_DRIVER"
  | "ACCEPTED"
  | "ARRIVED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED";

export type TripExtension = {
  id: string;
  bookingId: string;
  hours: number;
  amount: number;
  paymentRef: string;
  paymentStatus: "UNPAID" | "PAID";
  paystackAccessCode?: string;
  createdAt: string;
};

export type Booking = {
  id: string;
  pickupAddress: string;
  dropoffAddress: string;
  scheduledAt: string;
  packageType: string;
  rideType?: string;
  /** Set on company trips. */
  business?: { companyName: string } | null;
  duration?: string | null;
  airportService?: string | null;
  multiDayTripType?: string | null;
  expectedDropoffAt?: string | null;
  pickupDate?: string | null;
  pickupTime?: string | null;
  outsidePH?: boolean | null;
  totalAmount: number;
  promoCode?: string | null;
  discountAmount?: number | null;
  status: BookingStatus;
  paymentStatus: "UNPAID" | "PAID";
  paymentRef: string;
  notes?: string;
  trackingId: string;
  addOns?: string[];
  fuelAddOnAmount?: number | null;
  /** Airport trips: the terminal, the middle leg of a round trip, and the tracked flight. */
  airportTerminal?: string | null;
  viaAddress?: string | null;
  flightNumber?: string | null;
  flightDirection?: "ARRIVAL" | "DEPARTURE" | null;
  flightAirline?: string | null;
  flightRoute?: string | null;
  flightState?: string | null;
  flightScheduledAt?: string | null;
  flightEstimatedAt?: string | null;
  flightTerminal?: string | null;
  flightVerified?: boolean;
  flightCheckedAt?: string | null;
  flightNote?: string | null;
  driver?: {
    name: string;
    phone: string;
    avatarUrl?: string;
    id?: string;
  } | null;
  extensions?: TripExtension[];
  /** The fleet car reserved for this trip (when the fleet check is on). */
  vehicle?: {
    code: string;
    brand: string;
    model: string;
    type: string;
    color: string;
    plateNumber?: string | null;
  } | null;
upgrade?: {
  id: string;
  fromPackage: string;
  toPackage: string;
  originalAmount: number;
  upgradeAmount: number;
  totalAmount: number;
  paymentStatus: 'UNPAID' | 'PAID';
  requestedBy: string;
} | null;
stops?: Array<{
  id: string;
  stopOrder: number;
  address: string;
  arrivedAt: string;
}>;
  _count?: {
    extensions: number;
  };
  createdAt: string;
};

type BookingContextType = {
  bookings: Booking[];
  activeBookings: Booking[];
  isLoading: boolean;
  error: string | null;
  fetchBookings: () => Promise<void>;
  patchBooking: (booking: Booking) => void;
  createBooking: (payload: BookingPayload) => Promise<{
    booking: Booking;
    /** Server-computed price breakdown (absent on older servers). */
    pricing?: {
      /** Every charge, itemised (absent on older servers). */
      items?: { key: string; label: string; amount: number; detail?: string }[];
      /** Sum of all items, before promo. */
      subtotal: number;
      interstateFee: number;
      discountAmount: number;
      totalAmount: number;
    };
    payment: {
      authorizationUrl: string;
      accessCode: string;
      reference: string;
    };
  }>;
  cancelBooking: (id: string) => Promise<void>;
  verifyPayment: (reference: string) => Promise<void>;
  reinitializeBooking: (
    bookingId: string,
    channel: "card" | "bank_transfer",
  ) => Promise<{
    authorizationUrl: string;
    reference: string;
  }>;
};

const BookingContext = createContext<BookingContextType>(
  {} as BookingContextType,
);

const ACTIVE_STATUSES: BookingStatus[] = [
  "ARRIVED",
  "IN_PROGRESS",
  "ACCEPTED",
];

export function BookingProvider({ children }: { children: React.ReactNode }) {
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const loadedOnce = useRef(false);
  const [error, setError] = useState<string | null>(null);
    const {
    token,
    isAuthenticated,
    isLoading: isAuthLoading,
  } = useAuth();

  const fetchBookings = useCallback(async () => {
      if (isAuthLoading || !isAuthenticated || !token) {
      setBookings([]);
      setError(null);
      loadedOnce.current = false;
      return;
    }
    // Skeletons only on the first load; later refreshes (tab focus, sockets)
    // keep the current list on screen so switching tabs stays smooth.
    if (!loadedOnce.current) setIsLoading(true);
    setError(null);
    try {
      const data = await BookingService.getAll();
      setBookings(data);
      loadedOnce.current = true;
    } catch (err: any) {
      setError(err?.response?.data?.message ?? "Failed to load bookings");
    } finally {
      setIsLoading(false);
    }
  }, [isAuthLoading, isAuthenticated, token]);

  useEffect(() => {
    const { socketService } = require("../api/socket.service");

    const unsubscribe = socketService.onBookingUpdated(
      (updatedBooking: any) => {
        console.log(
          "⚡ BookingContext socket update:",
          updatedBooking.id,
          updatedBooking.status,
        );
        setBookings((prev) => {
          const exists = prev.find((b) => b.id === updatedBooking.id);
          if (exists) {
            return prev.map((b) =>
              b.id === updatedBooking.id ? { ...b, ...updatedBooking } : b,
            );
          }
          return [updatedBooking, ...prev];
        });
      },
    );
    const unsubRemoved = socketService.onRideRemoved?.((bookingId: string) => {
      // Only remove from list if it's genuinely cancelled (not accepted by this driver)
      setBookings((prev) =>
        prev.filter((b) => {
          if (b.id !== bookingId) return true; // keep unrelated bookings
          if (b.status === "ACCEPTED") return true; // keep our own accepted booking
          return false; // remove cancelled/taken ride
        }),
      );
    });
    return () => {
      if (unsubscribe) unsubscribe();
      if (unsubRemoved) unsubRemoved();
    };
  }, []);

  const createBooking = useCallback(async (payload: BookingPayload) => {
    const data = await BookingService.create(payload);
    // Optimistically add the new booking to state
    setBookings((prev) => [data.booking, ...prev]);
    return data;
  }, []);

  const cancelBooking = useCallback(async (id: string) => {
    await BookingService.cancel(id);
    setBookings((prev) =>
      prev.map((b) => (b.id === id ? { ...b, status: "CANCELLED" } : b)),
    );
  }, []);

  const verifyPayment = useCallback(async (reference: string) => {
    try {
      const data = await BookingService.verifyPayment(reference);
      setBookings((prev) =>
        prev.map((b) => (b.id === data.booking?.id ? data.booking : b)),
      );
    } catch (err: any) {
      // 400 means already paid (webhook beat us to it) - not a real error
      if (err?.response?.status !== 400) throw err;
    }
  }, []);

  //   const patchBooking = useCallback((updated: Booking) => {
  //   setBookings((prev) =>
  //     prev.map((b) => (b.id === updated.id ? updated : b))
  //   );
  // }, []);

  const patchBooking = useCallback((updated: Booking) => {
    setBookings((prev) =>
      prev.map((b) => (b.id === updated.id ? { ...b, ...updated } : b)),
    );
  }, []);

  const reinitializeBooking = useCallback(
    async (bookingId: string, channel: "card" | "bank_transfer") => {
      const data = await BookingService.reinitialize(bookingId, channel);
      return data; // { authorizationUrl, reference }
    },
    [],
  );

   useEffect(() => {
    if (isAuthLoading) return;

    if (!isAuthenticated || !token) {
      setBookings([]);
      setError(null);
      return;
    }

    fetchBookings();
  }, [fetchBookings, isAuthLoading, isAuthenticated, token]);

    useEffect(() => {
    const handleAppStateChange = (nextState: AppStateStatus) => {
      if (nextState === "active") {
        fetchBookings();
      }
    };
    const sub = AppState.addEventListener("change", handleAppStateChange);
    return () => sub.remove();
  }, [fetchBookings]);

  const activeBookings = bookings.filter((b) =>
    ACTIVE_STATUSES.includes(b.status),
  );

  return (
    <BookingContext.Provider
      value={{
        bookings,
        activeBookings,
        isLoading,
        error,
        fetchBookings,
        createBooking,
        cancelBooking,
        verifyPayment,
        reinitializeBooking,
        patchBooking,
      }}
    >
      {children}
    </BookingContext.Provider>
  );
}

export const useBookings = () => useContext(BookingContext);
