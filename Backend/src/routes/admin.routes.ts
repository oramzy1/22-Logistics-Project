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
import { authenticate, authorize } from "../middlewares/auth.middleware";
import { loginLimiter, securitySendLimiter, verifyCodeLimiter } from "../middlewares/rateLimiter";
import { getStopDemographics } from "../controllers/stops.controller";

const router = Router();

// Public - no auth
router.post("/auth/login", loginLimiter, adminLogin);
router.get("/public/prices", getPublicPrices);
router.get("/public/addons", getPublicAddOns);
router.get("/public/interstate-rates", getPublicInterstateRates);
router.get("/public/service-areas", getPublicServiceAreas);

// All routes below require admin JWT
router.use(authenticate, authorize(["ADMIN"]));

// Own account
router.get("/tour", getTourSeen);
router.post("/tour", markTourSeen);
router.post("/account/email", securitySendLimiter, requestAdminEmailChange);
router.post("/account/email/confirm", verifyCodeLimiter, confirmAdminEmailChange);

// Dashboard
router.get("/dashboard", getDashboardStats);
router.get("/audit-log", getAuditLog);
router.get("/charts", getChartData);

// Users
router.get("/users", getAllUsers);
router.get("/users/:id", getUserById);
router.patch("/users/:id/role", updateUserRole);
router.patch("/users/:id/status", setUserActiveStatus);
router.delete("/users/:id", adminDeleteUser);

// Bookings
router.get("/bookings", getAllBookings);
router.patch("/bookings/:id/cancel", adminCancelBooking);

// Drivers
router.get("/drivers", getAllDrivers);
router.post("/drivers/verify-license", verifyDriverLicense);
router.post("/drivers/assign", assignDriverToBooking);
router.get("/drivers/available", getAvailableDrivers);

// Settings / Pricing
router.get("/settings", getSettings);
router.patch("/settings", updateSettings);
router.get("/interstate-rates", getPublicInterstateRates);
router.put("/interstate-rates", upsertInterstateRateHandler);
router.delete("/interstate-rates/:state", deleteInterstateRateHandler);
router.put("/service-areas", setServiceAreaHandler);

// Promos
router.post("/promos", createPromo);
router.get("/promos", getAllPromos);
router.post("/promos/assign", assignPromoToUsers);
router.patch("/promos/:id/toggle", togglePromo);
router.patch("/promos/:id", updatePromo);
router.delete("/promos/:id", deletePromo);

// Add Ons
router.get("/addons", getAdminAddOns);
router.post("/addons", createAddOn);
router.patch("/addons/:id", updateAddOn);
router.delete("/addons/:id", deleteAddOn);

// Promo validation (also usable by authenticated users at checkout)
router.post("/promos/validate", authenticate, validatePromoCode);

// Trip Demographics
router.get("/trips/demographics", getStopDemographics);

export default router;
