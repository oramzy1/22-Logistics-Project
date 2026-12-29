import { Router } from "express";
import {
  adminLogin,
  getDashboardStats,
  getAllUsers,
  getUserById,
  updateUserRole,
  setUserActiveStatus,
  adminDeleteUser,
  getAllBookings,
  adminCancelBooking,
  getAllDrivers,
  getSettings,
  updateSettings,
  getPublicPrices,
  getPublicInterstateRates,
  getPublicServiceAreas,
  setServiceAreaHandler,
  upsertInterstateRateHandler,
  deleteInterstateRateHandler,
  createPromo,
  getAllPromos,
  togglePromo,
  updatePromo,
  deletePromo,
  validatePromoCode,
  getAuditLog,
  getChartData,
  assignPromoToUsers,
  deleteAddOn,
  updateAddOn,
  getPublicAddOns,
  getAdminAddOns,
  createAddOn,
  resolveRefund,
} from "../controllers/admin.controller";
import {
  verifyDriverLicense,
  assignDriverToBooking,
  getAvailableDrivers,
} from "../controllers/driver.controller";
import {
  confirmAdminEmailChange,
  getTourSeen,
  markTourSeen,
  requestAdminEmailChange,
} from "../controllers/adminAccount.controller";
import {
  acceptAdminInvite, checkAdminInvite, getAdminMe, inviteAdmin, listTeam, resendAdminInvite, resetAdminTwoFactor,
  revokeAdminInvite, setAdminActive, setupEmailConfirm, setupEmailSend, setupTotpConfirm, setupTotpStart, updateAdminAccess,
} from "../controllers/adminTeam.controller";
import { authenticate, authorize, requireActiveAdmin, requirePermission as can } from "../middlewares/auth.middleware";
import { loginLimiter, securityCodeLimiter, securitySendLimiter, verifyCodeLimiter } from "../middlewares/rateLimiter";
import { getStopDemographics } from "../controllers/stops.controller";
import {
  addVehicles, deleteVehicle, getFleet, moveBookingVehicle, releaseBookingDriver, setVehicleDrivers, updateFleetConfig,
  updateVehicle, updateVehicleGroup,
} from "../controllers/fleet.controller";
import { adminCheckBookingFlight, adminUpdateBookingFlight } from "../controllers/flight.controller";

const router = Router();

// Public - no auth
router.post("/auth/login", loginLimiter, adminLogin);
router.get("/public/prices", getPublicPrices);
router.get("/public/addons", getPublicAddOns);
router.get("/public/interstate-rates", getPublicInterstateRates);
router.get("/public/service-areas", getPublicServiceAreas);

// Accepting an invitation, and the two-step setup a new admin may be required
// to finish (proved by a setup token instead of a session).
router.post("/invites/check", verifyCodeLimiter, checkAdminInvite);
router.post("/invites/accept", verifyCodeLimiter, acceptAdminInvite);
router.post("/2fa-setup/totp/start", securityCodeLimiter, setupTotpStart);
router.post("/2fa-setup/totp/confirm", securityCodeLimiter, setupTotpConfirm);
router.post("/2fa-setup/email/send", securitySendLimiter, setupEmailSend);
router.post("/2fa-setup/email/confirm", securityCodeLimiter, setupEmailConfirm);

// All routes below require an active admin; each area also needs its permission
// (lib/adminAccess.ts).
router.use(authenticate, authorize(["ADMIN"]), requireActiveAdmin);

// Own account
router.get("/me", getAdminMe);
router.get("/tour", getTourSeen);
router.post("/tour", markTourSeen);
router.post("/account/email", securitySendLimiter, requestAdminEmailChange);
router.post("/account/email/confirm", verifyCodeLimiter, confirmAdminEmailChange);

// Dashboard (Payment uses the same totals)
router.get("/dashboard", can("dashboard", "payments"), getDashboardStats);
router.get("/charts", can("dashboard", "payments"), getChartData);
router.get("/audit-log", can("admins"), getAuditLog);

// Users (Promotions picks users; bookings and support open a user's details)
router.get("/users", can("users", "promotions"), getAllUsers);
router.get("/users/:id", can("users", "bookings", "support", "promotions"), getUserById);
router.patch("/users/:id/role", can("users"), updateUserRole);
router.patch("/users/:id/status", can("users"), setUserActiveStatus);
router.delete("/users/:id", can("users"), adminDeleteUser);

// Bookings (also read by Payment, Drivers and Live Trips)
router.get("/bookings", can("bookings", "payments", "drivers", "live_trips"), getAllBookings);
router.patch("/bookings/:id/cancel", can("bookings"), adminCancelBooking);
router.post("/bookings/:id/refund", can("payments"), resolveRefund);

// Drivers
router.get("/drivers", can("drivers"), getAllDrivers);
router.post("/drivers/verify-license", can("drivers"), verifyDriverLicense);
router.post("/drivers/assign", can("drivers", "bookings"), assignDriverToBooking);
router.get("/drivers/available", can("drivers", "bookings"), getAvailableDrivers);

// Settings / Pricing
router.get("/settings", can("settings"), getSettings);
router.patch("/settings", can("settings"), updateSettings);
router.get("/interstate-rates", can("settings"), getPublicInterstateRates);
router.put("/interstate-rates", can("settings"), upsertInterstateRateHandler);
router.delete("/interstate-rates/:state", can("settings"), deleteInterstateRateHandler);
router.put("/service-areas", can("settings"), setServiceAreaHandler);

// Promos
router.post("/promos/validate", can("promotions"), validatePromoCode);
router.post("/promos", can("promotions"), createPromo);
router.get("/promos", can("promotions"), getAllPromos);
router.post("/promos/assign", can("promotions"), assignPromoToUsers);
router.patch("/promos/:id/toggle", can("promotions"), togglePromo);
router.patch("/promos/:id", can("promotions"), updatePromo);
router.delete("/promos/:id", can("promotions"), deletePromo);

// Add Ons
router.get("/addons", can("settings"), getAdminAddOns);
router.post("/addons", can("settings"), createAddOn);
router.patch("/addons/:id", can("settings"), updateAddOn);
router.delete("/addons/:id", can("settings"), deleteAddOn);

// Trip Demographics
router.get("/trips/demographics", can("demographics"), getStopDemographics);

// Fleet
router.get("/fleet", can("fleet", "bookings"), getFleet);
router.put("/fleet/config", can("fleet"), updateFleetConfig);
router.post("/fleet/vehicles", can("fleet"), addVehicles);
router.patch("/fleet/groups", can("fleet"), updateVehicleGroup);
router.patch("/fleet/vehicles/:id", can("fleet"), updateVehicle);
router.delete("/fleet/vehicles/:id", can("fleet"), deleteVehicle);
router.put("/fleet/vehicles/:id/drivers", can("fleet"), setVehicleDrivers);
router.patch("/bookings/:id/vehicle", can("fleet", "bookings"), moveBookingVehicle);
router.post("/bookings/:id/release-driver", can("bookings", "drivers"), releaseBookingDriver);
router.patch("/bookings/:id/flight", can("bookings"), adminUpdateBookingFlight);
router.post("/bookings/:id/flight/check", can("bookings"), adminCheckBookingFlight);

// Admin team
router.get("/team", can("admins"), listTeam);
router.post("/team/invites", can("admins"), securitySendLimiter, inviteAdmin);
router.post("/team/invites/:id/resend", can("admins"), securitySendLimiter, resendAdminInvite);
router.delete("/team/invites/:id", can("admins"), revokeAdminInvite);
router.patch("/team/:userId", can("admins"), updateAdminAccess);
router.patch("/team/:userId/status", can("admins"), setAdminActive);
router.post("/team/:userId/reset-2fa", can("admins"), resetAdminTwoFactor);

export default router;
