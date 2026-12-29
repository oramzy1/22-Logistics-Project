// Must be first: other modules read process.env at import time.
import "dotenv/config";
import cors from "cors";
import express from "express";
import authRoutes from "./routes/auth.routes";
import userRoutes from "./routes/user.routes";
import path from "path";
import bookingRoutes from "./routes/booking.routes";
import notificationRoutes from "./routes/notification.routes";
import paymentRoutes from "./routes/payment.routes";
import upgradeRoutes from "./routes/upgrade.routes";
import extensionRoutes from "./routes/extension.route";
import { cleanupStaleBookings, expireRideRequests } from "./lib/cleanup";
import { createServer } from "http";
import { initSocket } from "./lib/socket";
import driverRoutes from "./routes/driver.routes";
import supportRouter from "./routes/support.route";
import adminRoutes from "./routes/admin.routes";
import publicRoutes from "./routes/public.routes";
import businessRoutes from "./routes/business.routes";
import securityRoutes from "./routes/security.routes";
import { checkTripDelays } from "./lib/tripDelayMonitor";
import { startKeepAlive } from "./lib/keepAlive";
import { runReminderCheck } from "./lib/reminderSchedule";
import { checkDueFlights } from "./lib/flights/flightMonitor";
import { checkFleetLevel, processWaitlist } from "./lib/fleetDispatch";

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection:", reason);
});
process.on("uncaughtException", (err) => {
  console.error("Uncaught exception:", err);
});

const safe = (fn: () => Promise<unknown>) => () =>
  Promise.resolve(fn()).catch((e) =>
    console.error("Background task failed:", e),
  );

const SERVER_URL = process.env.API_URL ?? "https://two2-logistics.onrender.com";

const app = express();
const httpServer = createServer(app);
const io = initSocket(httpServer);
setInterval(safe(checkTripDelays), 60 * 1000);
startKeepAlive(SERVER_URL);
runReminderCheck().catch((e) => console.error("runReminderCheck failed:", e));
setInterval(safe(runReminderCheck), 60 * 1000);
// Fleet: tell customers when a saved trip can be booked; alert admins when few cars are free.
setInterval(safe(processWaitlist), 5 * 60 * 1000);
setInterval(safe(checkFleetLevel), 5 * 60 * 1000);
// Flight status for paid airport bookings (each booking decides when it's next due).
setInterval(safe(checkDueFlights), 5 * 60 * 1000);
app.use(cors());

app.use("/api/payments", paymentRoutes);
app.use(express.json());

app.use("/api/auth", authRoutes);
app.use("/api/users", userRoutes);
app.use("/uploads", express.static(path.join(__dirname, "../uploads")));
app.use("/api/bookings/webhook", express.raw({ type: "application/json" }));
app.use("/api/bookings", bookingRoutes);
app.use("/api/notifications", notificationRoutes);
app.use("/api/extensions", extensionRoutes);
app.use("/api/driver", driverRoutes);
app.use("/api/upgrade", upgradeRoutes);
app.use("/api/support", supportRouter);
app.use("/api/admin", adminRoutes);
app.use("/api/public", publicRoutes);
app.use("/api/business", businessRoutes);
app.use("/api/security", securityRoutes);

app.get("/health", (req, res) => {
  res.json({
    status: "ok",
    timestamp: new Date().toISOString(),
    message: "Logistics API is running",
  });
});

cleanupStaleBookings().catch((e) =>
  console.error("cleanupStaleBookings failed:", e),
);
setInterval(safe(cleanupStaleBookings), 60 * 60 * 1000);
setInterval(safe(expireRideRequests), 10 * 1000);

const PORT = process.env.PORT || 5000;

httpServer.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});

// Add at the very bottom of index.ts, after all routes:
app.use(
  (
    err: Error,
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    console.error("Global error:", err);
    if (res.headersSent) return next(err);
    res.status(500).json({
      message: err.message || "Internal server error",
      details: err.toString(),
    });
  },
);
