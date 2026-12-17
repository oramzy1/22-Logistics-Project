"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const admin_controller_1 = require("../controllers/admin.controller");
const driver_controller_1 = require("../controllers/driver.controller");
const auth_middleware_1 = require("../middlewares/auth.middleware");
const rateLimiter_1 = require("../middlewares/rateLimiter");
const stops_controller_1 = require("../controllers/stops.controller");
const router = (0, express_1.Router)();
// Public - no auth
router.post("/auth/login", rateLimiter_1.loginLimiter, admin_controller_1.adminLogin);
router.get("/public/prices", admin_controller_1.getPublicPrices);
router.get("/public/addons", admin_controller_1.getPublicAddOns);
router.get("/public/interstate-rates", admin_controller_1.getPublicInterstateRates);
router.get("/public/service-areas", admin_controller_1.getPublicServiceAreas);
// All routes below require admin JWT
router.use(auth_middleware_1.authenticate, (0, auth_middleware_1.authorize)(["ADMIN"]));
// Dashboard
router.get("/dashboard", admin_controller_1.getDashboardStats);
router.get("/audit-log", admin_controller_1.getAuditLog);
router.get("/charts", admin_controller_1.getChartData);
// Users
router.get("/users", admin_controller_1.getAllUsers);
router.get("/users/:id", admin_controller_1.getUserById);
router.patch("/users/:id/role", admin_controller_1.updateUserRole);
router.patch("/users/:id/status", admin_controller_1.setUserActiveStatus);
router.delete("/users/:id", admin_controller_1.adminDeleteUser);
// Bookings
router.get("/bookings", admin_controller_1.getAllBookings);
router.patch("/bookings/:id/cancel", admin_controller_1.adminCancelBooking);
// Drivers
router.get("/drivers", admin_controller_1.getAllDrivers);
router.post("/drivers/verify-license", driver_controller_1.verifyDriverLicense);
router.post("/drivers/assign", driver_controller_1.assignDriverToBooking);
router.get("/drivers/available", driver_controller_1.getAvailableDrivers);
// Settings / Pricing
router.get("/settings", admin_controller_1.getSettings);
router.patch("/settings", admin_controller_1.updateSettings);
router.get("/interstate-rates", admin_controller_1.getPublicInterstateRates);
router.put("/interstate-rates", admin_controller_1.upsertInterstateRateHandler);
router.delete("/interstate-rates/:state", admin_controller_1.deleteInterstateRateHandler);
router.put("/service-areas", admin_controller_1.setServiceAreaHandler);
// Promos
router.post("/promos", admin_controller_1.createPromo);
router.get("/promos", admin_controller_1.getAllPromos);
router.post("/promos/assign", admin_controller_1.assignPromoToUsers);
router.patch("/promos/:id/toggle", admin_controller_1.togglePromo);
router.delete("/promos/:id", admin_controller_1.deletePromo);
// Add Ons
router.get("/addons", admin_controller_1.getAdminAddOns);
router.post("/addons", admin_controller_1.createAddOn);
router.patch("/addons/:id", admin_controller_1.updateAddOn);
router.delete("/addons/:id", admin_controller_1.deleteAddOn);
// Promo validation (also usable by authenticated users at checkout)
router.post("/promos/validate", auth_middleware_1.authenticate, admin_controller_1.validatePromoCode);
// Trip Demographics
router.get("/trips/demographics", stops_controller_1.getStopDemographics);
exports.default = router;
