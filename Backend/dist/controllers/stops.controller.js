"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getStopDemographics = exports.getTripStops = exports.addStop = void 0;
const prisma_1 = __importDefault(require("../lib/prisma"));
const socket_1 = require("../lib/socket");
const addStop = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { bookingId, address, lat, lng } = req.body;
        const booking = yield prisma_1.default.booking.findFirst({
            where: { id: bookingId, driverId: req.user.id, status: 'IN_PROGRESS' },
        });
        if (!booking)
            return res.status(404).json({ message: 'Active trip not found' });
        const stopCount = yield prisma_1.default.tripStop.count({ where: { bookingId } });
        const stop = yield prisma_1.default.tripStop.create({
            data: {
                bookingId,
                driverId: req.user.id,
                stopOrder: stopCount + 1,
                address,
                lat: lat !== null && lat !== void 0 ? lat : null,
                lng: lng !== null && lng !== void 0 ? lng : null,
            },
        });
        // Notify customer
        (0, socket_1.getIO)().to(`user:${booking.customerId}`).emit('trip:stop_added', {
            bookingId,
            stop,
        });
        res.status(201).json({ stop });
    }
    catch (error) {
        res.status(500).json({ message: 'Server error', error });
    }
});
exports.addStop = addStop;
const getTripStops = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { bookingId } = req.params;
        const stops = yield prisma_1.default.tripStop.findMany({
            where: { bookingId },
            orderBy: { stopOrder: 'asc' },
        });
        res.json(stops);
    }
    catch (error) {
        res.status(500).json({ message: 'Server error', error });
    }
});
exports.getTripStops = getTripStops;
// ── ADMIN DEMOGRAPHICS ────────────────────────────────────────
const getStopDemographics = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { limit = '10' } = req.query;
        const [topPickups, topStops, topDropoffs, mostStopsPerUser, driverStopLeaderboard] = yield Promise.all([
            // Top pickup locations (from Booking)
            prisma_1.default.$queryRaw `
          SELECT "pickupAddress" AS address, COUNT(*)::text AS count
          FROM "Booking"
          WHERE "paymentStatus" = 'PAID'
          GROUP BY "pickupAddress"
          ORDER BY COUNT(*) DESC
          LIMIT ${parseInt(limit)}
        `,
            // Top intermediate stops
            prisma_1.default.$queryRaw `
          SELECT address, COUNT(*)::text AS count
          FROM "TripStop"
          GROUP BY address
          ORDER BY COUNT(*) DESC
          LIMIT ${parseInt(limit)}
        `,
            // Top dropoff locations
            prisma_1.default.$queryRaw `
          SELECT "dropoffAddress" AS address, COUNT(*)::text AS count
          FROM "Booking"
          WHERE "paymentStatus" = 'PAID'
          GROUP BY "dropoffAddress"
          ORDER BY COUNT(*) DESC
          LIMIT ${parseInt(limit)}
        `,
            // Users with highest total stops across all trips
            prisma_1.default.$queryRaw `
          SELECT u.name, u.email, COUNT(ts.id)::text AS "totalStops"
          FROM "TripStop" ts
          JOIN "Booking" b ON ts."bookingId" = b.id
          JOIN "User" u ON b."customerId" = u.id
          GROUP BY u.id, u.name, u.email
          ORDER BY COUNT(ts.id) DESC
          LIMIT ${parseInt(limit)}
        `,
            // Drivers with most stops recorded
            prisma_1.default.$queryRaw `
          SELECT u.name, COUNT(ts.id)::text AS "totalStops"
          FROM "TripStop" ts
          JOIN "User" u ON ts."driverId" = u.id
          GROUP BY u.id, u.name
          ORDER BY COUNT(ts.id) DESC
          LIMIT ${parseInt(limit)}
        `,
        ]);
        res.json({
            topPickups: topPickups.map(r => ({ address: r.address, count: parseInt(r.count) })),
            topStops: topStops.map(r => ({ address: r.address, count: parseInt(r.count) })),
            topDropoffs: topDropoffs.map(r => ({ address: r.address, count: parseInt(r.count) })),
            mostStopsPerUser: mostStopsPerUser.map(r => (Object.assign(Object.assign({}, r), { totalStops: parseInt(r.totalStops) }))),
            driverStopLeaderboard: driverStopLeaderboard.map(r => (Object.assign(Object.assign({}, r), { totalStops: parseInt(r.totalStops) }))),
        });
    }
    catch (error) {
        console.error('getStopDemographics error:', error);
        res.status(500).json({ message: 'Server error', error });
    }
});
exports.getStopDemographics = getStopDemographics;
