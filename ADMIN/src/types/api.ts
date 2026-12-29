// Response shapes of the Admin API (Backend/src/controllers/admin.controller.ts),
// mirroring Backend/prisma/schema.prisma. Dates arrive as ISO strings over JSON.

export type Role = "INDIVIDUAL" | "BUSINESS" | "DRIVER" | "ADMIN";
export type BookingStatus =
  | "PENDING"
  | "AWAITING_DRIVER"
  | "ACCEPTED"
  | "ARRIVED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "CANCELLED";
export type PaymentStatus = "UNPAID" | "PAID" | "REFUNDED";
export type LicenseStatus = "PENDING" | "APPROVED" | "REJECTED";
export type DiscountType = "PERCENTAGE" | "FIXED";
export type PromoTarget = "ALL" | "INDIVIDUAL" | "BUSINESS" | "USER_SPECIFIC";

export type TripExtension = {
  id: string;
  bookingId: string;
  hours: number;
  amount: number;
  paymentRef: string;
  paymentStatus: "UNPAID" | "PAID";
  createdAt: string;
};

export type TripUpgrade = {
  id: string;
  bookingId: string;
  fromPackage: string;
  toPackage: string;
  airportService: string | null;
  originalAmount: number;
  upgradeAmount: number;
  fuelTopUpAmount: number;
  totalAmount: number;
  paymentRef: string;
  paymentStatus: "UNPAID" | "PAID";
  requestedBy: string;
  createdAt: string;
};

export type Booking = {
  id: string;
  customerId: string;
  driverId: string | null;
  pickupAddress: string;
  dropoffAddress: string;
  pickupLat: number | null;
  pickupLng: number | null;
  dropoffLat: number | null;
  dropoffLng: number | null;
  scheduledAt: string;
  duration: string | null;
  packageType: string | null;
  trackingId: string | null;
  pickupDate: string | null;
  pickupTime: string | null;
  outsidePH: boolean | null;
  addOns: string[];
  rideType: Role;
  acceptedByDriverAt: string | null;
  airportService: string | null;
  multiDayTripType: string | null;
  expectedDropoffAt: string | null;
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  paymentRef: string | null;
  totalAmount: number;
  notes: string | null;
  cancellationReason: string | null;
  refundRequested: boolean;
  promoCode: string | null;
  discountAmount: number | null;
  fuelAddOnAmount: number | null;
  createdAt: string;
  updatedAt: string;
};

export type AdminBooking = Booking & {
  vehicle?: { id: string; code: string; brand: string; model: string; type: VehicleType; color: string; plateNumber: string | null } | null;
  vehicleChosen?: boolean;
  /** Airport trips: terminal, round-trip middle stop and the tracked flight (Backend lib/flights). */
  airportTerminal?: string | null;
  viaAddress?: string | null;
  flightNumber?: string | null;
  flightDate?: string | null;
  flightDirection?: "ARRIVAL" | "DEPARTURE" | null;
  flightAirline?: string | null;
  flightRoute?: string | null;
  flightState?: string | null;
  flightScheduledAt?: string | null;
  flightEstimatedAt?: string | null;
  flightTerminal?: string | null;
  flightVerified?: boolean;
  flightCheckedAt?: string | null;
  flightNextCheckAt?: string | null;
  flightNote?: string | null;
  business?: { companyName: string } | null;
  member?: { name: string; role: "ADMIN" | "MANAGER" | "STAFF" } | null;
  department?: string | null;
  arrivedAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
  fuelLitres?: number | null;
  customer?: { name: string; email: string; role: Role; avatarUrl: string | null; phone?: string | null } | null;
  driver?: {
    name: string;
    phone: string | null;
    avatarUrl: string | null;
    driverProfile?: { brandModel: string | null; plateNumber: string | null; vehicleColor: string | null } | null;
  } | null;
  extensions?: TripExtension[];
  upgrade?: TripUpgrade | null;
};

export type Paginated<K extends string, T> = { [P in K]: T[] } & { total: number; page?: number; limit?: number };

export type DriverProfile = {
  id: string;
  userId: string;
  licenseNumber: string | null;
  licenseImageUrl: string | null;
  licenseStatus: LicenseStatus;
  isOnline: boolean;
  isAvailable: boolean;
  currentLat: number | null;
  currentLng: number | null;
  totalTrips: number;
  acceptanceRate: number;
  vehicleType: string | null;
  brandModel: string | null;
  plateNumber: string | null;
  vehicleColor: string | null;
  workingHours: string | null;
  onlineStatus: string;
  rating: number;
  createdAt: string;
  updatedAt: string;
};

export type AdminDriver = DriverProfile & {
  user: { name: string; email?: string; phone: string | null; isActive?: boolean; avatarUrl: string | null };
};

export type AdminUser = {
  id: string;
  email: string;
  name: string;
  role: Role;
  phone: string | null;
  isActive: boolean;
  isVerified: boolean;
  createdAt: string;
  avatarUrl: string | null;
  authProvider: string;
  driverProfile: { licenseStatus: LicenseStatus; isOnline: boolean; rating: number } | null;
  businessProfile: { companyName: string; logoUrl: string | null } | null;
  _count: { bookingsAsCustomer: number };
};

export type DashboardStats = {
  /** Paid bookings whose customer asked for a refund, not yet resolved. */
  refundsPending?: number;
  totalBookings: number;
  bookingsChangeFromYesterday: number;
  totalRevenue: number;
  revenueToday: number;
  revenueThisMonth: number;
  revenueThisYear: number;
  revenueChangePct: number;
  revenueYesterday: number;
  activeDrivers: number;
  pendingAssignments: number;
  registeredUsers: number;
  registeredUsersThisWeek: number;
  pendingBookings: number;
  confirmedBookings: number;
  cancelledBookings: number;
  completedBookings: number;
  pendingLicenses: number;
  businessRevenue: number;
  businessTxnCount: number;
  individualRevenue: number;
  individualTxnCount: number;
  recentTransactions: (Booking & { customer: { name: string; role: Role } | null })[];
  weeklyRevenue: { day: string; v: number }[];
};

export type ChartData = {
  revenueData: { label: string; v: number }[];
  bookingData: { label: string; v: number }[];
  rideBreakdown: { scheduled: number; completed: number; cancelled: number };
};

export type AppSetting = {
  id: string;
  key: string;
  value: string;
  label: string | null;
  updatedAt: string;
  updatedBy: string | null;
};

export type Promo = {
  id: string;
  code: string;
  description: string | null;
  discountType: DiscountType;
  discountValue: number;
  minBookingAmount: number | null;
  maxDiscount: number | null;
  usageLimit: number | null;
  usedCount: number;
  isActive: boolean;
  expiresAt: string | null;
  targetType: PromoTarget;
  targetUserIds: string[];
  targetRole: Role | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  _count?: { usages: number };
  usages?: { userId: string; bookingId: string | null; createdAt: string }[];
};

export type InterstateRate = { state: string; pricePerDay: number };

export type ServiceAreaState = {
  name: string;
  blockedReason: string | null;
  lgas: { name: string; blockedReason: string | null; locked?: boolean }[];
};
export type ServiceAreas = { states: ServiceAreaState[] };

export type AddOn = {
  id: string;
  key: string;
  label: string;
  price: number;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
};

/** Thrown by lib/api request() — carries the server's `message`. */
export const errorMessage = (e: unknown, fallback = "Something went wrong") =>
  e instanceof Error && e.message ? e.message : fallback;

export type AdminUserDetail = AdminUser & {
  driverProfile: DriverProfile | null;
  businessProfile: {
    companyName: string;
    companyEmail: string;
    companyAddress: string;
    companyPhone: string;
    adminName: string;
    adminEmail: string;
    adminPhone: string;
    department: string | null;
    cacNumber: string | null;
    logoUrl: string | null;
  } | null;
  bookingsAsCustomer: Booking[];
  _count: { bookingsAsCustomer: number; bookingsAsDriver: number };
};

// ── Support ─────────────────────────────────────────────────────
export type TicketStatus = "OPEN" | "IN_PROGRESS" | "RESOLVED" | "CLOSED";
export type TicketPriority = "LOW" | "MEDIUM" | "HIGH";
export type SupportCategory = "PAYMENT" | "DRIVER" | "TRIP" | "ACCOUNT" | "OTHER";

export type SupportMessage = {
  id: string;
  ticketId: string;
  senderId: string;
  body: string;
  isAdmin: boolean;
  createdAt: string;
  sender?: { name: string; avatarUrl: string | null };
};

export type SupportTicket = {
  id: string;
  ticketId: string;
  userId: string;
  subject: string;
  category: SupportCategory;
  priority: TicketPriority;
  status: TicketStatus;
  screenshotUrl: string | null;
  createdAt: string;
  updatedAt: string;
  user?: { name: string; avatarUrl: string | null; email: string };
  messages?: SupportMessage[];
  _count?: { messages: number };
};

export type SupportStats = { open: number; inProgress: number; resolvedToday: number; avgResponseTime: string };

// ── Demographics (/admin/trips/demographics) ─────────────────────
export type AddressCount = { address: string; count: number };
export type StopLeader = { name: string; email?: string; totalStops: number };
export type TripDemographics = {
  topPickups: AddressCount[];
  topStops: AddressCount[];
  topDropoffs: AddressCount[];
  mostStopsPerUser: StopLeader[];
  driverStopLeaderboard: StopLeader[];
};

// ── Notifications (/notifications) ───────────────────────────────
export type ApiNotification = {
  id: string;
  userId: string;
  bookingId: string | null;
  title: string;
  body: string;
  type: string;
  read: boolean;
  createdAt: string;
};

// ── Admin socket events (fields the dashboard reads) ─────────────
export type AdminSocketPayloads = {
  "admin:new_booking": { bookingId: string; amount?: number; rideType?: string; customerName?: string; service?: string };
  "admin:driver_online": { driverProfileId?: string; driverName?: string; name?: string };
  "admin:trip_delay": { bookingId: string; trackingId?: string; driverName?: string; driverPhone?: string; delayMinutes?: number };
  "admin:license_submitted": { driverId?: string; driverName?: string; name?: string };
  "admin:user_registered": { userId?: string; role?: string; name?: string };
  "admin:support_new_ticket": { id: string; subject?: string; user?: { name?: string } };
  "admin:payment_received": { bookingId?: string; amount?: number };
  "admin:error": { message?: string };
};

// ── Admin team and roles (Backend lib/adminAccess.ts) ──
export type Permission =
  | "dashboard" | "bookings" | "drivers" | "fleet" | "live_trips" | "users" | "payments"
  | "promotions" | "demographics" | "support" | "settings" | "admins";
export type AdminRole = "SUPER_ADMIN" | "OPERATIONS" | "FINANCE" | "SUPPORT" | "CUSTOM";

export type AdminMe = {
  id: string;
  name: string;
  email: string;
  role: string;
  phone?: string | null;
  avatarUrl?: string | null;
  adminRole: AdminRole;
  permissions: Permission[];
  require2fa: boolean;
  twoFactorOn: boolean;
};

export type TeamAdmin = {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
  isActive: boolean;
  createdAt: string;
  adminRole: AdminRole;
  permissions: Permission[];
  require2fa: boolean;
  twoFactor: ("email" | "totp")[];
  isYou: boolean;
};

export type TeamInvite = {
  id: string;
  email: string;
  name: string;
  adminRole: AdminRole;
  permissions: Permission[];
  require2fa: boolean;
  expiresAt: string;
  createdAt: string;
  expired: boolean;
};

export type TeamData = {
  admins: TeamAdmin[];
  invites: TeamInvite[];
  roles: Record<AdminRole, Permission[]>;
  permissions: Permission[];
};

export type RefundAction = "paystack" | "manual" | "decline";

// ── Fleet (Backend controllers/fleet.controller.ts) ──
export type VehicleType = "SEDAN" | "SUV" | "HATCHBACK" | "MINIVAN" | "VAN" | "BUS" | "PICKUP" | "LUXURY";
export type VehicleStatus = "ACTIVE" | "MAINTENANCE" | "RETIRED";
type TripRef = { id: string; trackingId: string | null; scheduledAt: string; status: BookingStatus; driver: { name: string } | null };
export type FleetVehicle = {
  id: string;
  code: string;
  brand: string;
  model: string;
  type: VehicleType;
  color: string;
  year: number | null;
  seats: number | null;
  plateNumber: string | null;
  status: VehicleStatus;
  notes: string | null;
  drivers: { id: string; name: string; phone: string | null }[];
  busyUntil: string | null;
  current: TripRef | null;
  next: TripRef | null;
  upcomingTrips: number;
};
export type FleetConfig = { enforce: boolean; selection: boolean; bufferMinutes: number };
export type FleetData = {
  config: FleetConfig;
  types: VehicleType[];
  drivers: { id: string; name: string; phone: string | null }[];
  vehicles: FleetVehicle[];
  level: { freeNow: number; active: number; threshold: number };
};
