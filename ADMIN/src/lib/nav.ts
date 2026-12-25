// Dashboard pages and the permission each needs (Backend lib/adminAccess.ts).
import {
  LayoutDashboard, CalendarCheck, Truck, Car, MapPin, Users, CreditCard, LifeBuoy, Settings, Gem, ChartBar, ShieldCheck,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { AdminRole, Permission } from "@/types/api";

export type NavItem = { label: string; to: string; icon: LucideIcon; permission: Permission; end?: boolean };

export const NAV_ITEMS: NavItem[] = [
  { label: "Dashboard", to: "/", icon: LayoutDashboard, permission: "dashboard", end: true },
  { label: "Booking Management", to: "/bookings", icon: CalendarCheck, permission: "bookings" },
  { label: "Drivers Management", to: "/drivers", icon: Truck, permission: "drivers" },
  { label: "Fleet", to: "/fleet", icon: Car, permission: "fleet" },
  { label: "Live Trips & Tracking", to: "/live-trips", icon: MapPin, permission: "live_trips" },
  { label: "Users Management", to: "/users", icon: Users, permission: "users" },
  { label: "Payment", to: "/payment", icon: CreditCard, permission: "payments" },
  { label: "Promotions", to: "/promotions", icon: Gem, permission: "promotions" },
  { label: "Demographics", to: "/demographics", icon: ChartBar, permission: "demographics" },
  { label: "Support", to: "/support", icon: LifeBuoy, permission: "support" },
  { label: "Admin Team", to: "/team", icon: ShieldCheck, permission: "admins" },
  { label: "Settings", to: "/settings", icon: Settings, permission: "settings" },
];

export const PERMISSION_LABELS: Record<Permission, { label: string; desc: string }> = {
  dashboard: { label: "Dashboard", desc: "Totals, charts and recent activity" },
  bookings: { label: "Bookings", desc: "See, assign and cancel bookings" },
  drivers: { label: "Drivers", desc: "Approve licences and assign drivers" },
  fleet: { label: "Fleet", desc: "Cars, their drivers and the fleet settings" },
  live_trips: { label: "Live trips", desc: "Watch trips in progress" },
  users: { label: "Users", desc: "Customer and driver accounts" },
  payments: { label: "Payments & refunds", desc: "Revenue, transactions and refunds" },
  promotions: { label: "Promotions", desc: "Promo codes and milestones" },
  demographics: { label: "Demographics", desc: "Trip location reports" },
  support: { label: "Support", desc: "Answer support tickets" },
  settings: { label: "Settings", desc: "Prices, service areas, add-ons and switches" },
  admins: { label: "Admin team", desc: "Invite admins, change roles, see the audit log" },
};

export const ROLE_LABELS: Record<AdminRole, { label: string; desc: string }> = {
  SUPER_ADMIN: { label: "Super Admin", desc: "Everything, including managing other admins" },
  OPERATIONS: { label: "Operations", desc: "Day-to-day trips: bookings, drivers, fleet, live trips, users and support" },
  FINANCE: { label: "Finance", desc: "Money: payments, refunds, promotions and bookings" },
  SUPPORT: { label: "Support", desc: "Customer care: support tickets, bookings, live trips and users" },
  CUSTOM: { label: "Custom", desc: "Pick exactly which areas they can open" },
};
