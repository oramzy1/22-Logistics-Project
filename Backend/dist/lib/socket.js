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
exports.emitToAdmin = exports.emitTo = exports.getIO = exports.initSocket = void 0;
const socket_io_1 = require("socket.io");
const notifications_1 = require("./notifications");
const prisma_1 = __importDefault(require("./prisma"));
const jwt_1 = require("./jwt");
let io;
const onlineUsers = new Set();
const MAX_MESSAGE_LENGTH = 2000;
const userOf = (socket) => socket.data.user;
const isStr = (v) => typeof v === "string" && v.length > 0 && v.length < 200;
/**
 * Returns the booking if `userId` is its customer or driver (admins may read any).
 * The counterparty is the other side of the trip, used as the only allowed
 * recipient for chat/call events - never a client-supplied user id.
 */
function tripAccess(bookingId, user) {
    return __awaiter(this, void 0, void 0, function* () {
        if (!isStr(bookingId))
            return null;
        const booking = yield prisma_1.default.booking.findUnique({
            where: { id: bookingId },
            select: { id: true, customerId: true, driverId: true },
        });
        if (!booking)
            return null;
        const isCustomer = booking.customerId === user.id;
        const isDriver = !!booking.driverId && booking.driverId === user.id;
        if (!isCustomer && !isDriver && user.role !== "ADMIN")
            return null;
        const counterpartyId = isCustomer ? booking.driverId : isDriver ? booking.customerId : null;
        return { booking, isParticipant: isCustomer || isDriver, counterpartyId };
    });
}
// WebRTC signaling is relayed socket-to-socket. Only relay between two sockets
// whose users are the customer and driver of the same booking.
const signalPairs = new Map();
const allowPair = (a, b) => {
    if (!signalPairs.has(a))
        signalPairs.set(a, new Set());
    if (!signalPairs.has(b))
        signalPairs.set(b, new Set());
    signalPairs.get(a).add(b);
    signalPairs.get(b).add(a);
};
function canSignal(from, targetSocketId, bookingId) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a;
        if (!isStr(targetSocketId))
            return false;
        if ((_a = signalPairs.get(from.id)) === null || _a === void 0 ? void 0 : _a.has(targetSocketId))
            return true;
        const target = io.sockets.sockets.get(targetSocketId);
        if (!(target === null || target === void 0 ? void 0 : target.data.user))
            return false;
        const access = yield tripAccess(bookingId, userOf(from));
        if (!(access === null || access === void 0 ? void 0 : access.isParticipant) || access.counterpartyId !== userOf(target).id)
            return false;
        allowPair(from.id, targetSocketId);
        return true;
    });
}
const initSocket = (httpServer) => {
    io = new socket_io_1.Server(httpServer, {
        cors: { origin: "*", methods: ["GET", "POST"] },
        transports: ["websocket", "polling"],
    });
    // ── Authenticate every connection (JWT in handshake auth or Authorization header)
    io.use((socket, next) => __awaiter(void 0, void 0, void 0, function* () {
        var _a, _b, _c;
        try {
            const raw = (_b = (_a = socket.handshake.auth) === null || _a === void 0 ? void 0 : _a.token) !== null && _b !== void 0 ? _b : (_c = socket.handshake.headers.authorization) === null || _c === void 0 ? void 0 : _c.replace(/^Bearer /, "");
            if (!raw)
                return next(new Error("unauthorized"));
            const decoded = (0, jwt_1.verifyAuthToken)(raw);
            const user = yield prisma_1.default.user.findUnique({
                where: { id: decoded.id },
                select: { id: true, role: true, name: true, isActive: true, isDeleted: true },
            });
            if (!user || !user.isActive || user.isDeleted)
                return next(new Error("unauthorized"));
            socket.data.user = { id: user.id, role: user.role, name: user.name };
            next();
        }
        catch (_d) {
            next(new Error("unauthorized"));
        }
    }));
    io.on("connection", (socket) => {
        const me = userOf(socket);
        // A socket only ever joins its own user room.
        socket.join(`user:${me.id}`);
        socket.data.userId = me.id;
        onlineUsers.add(me.id);
        // Legacy event: the argument is ignored, the room comes from the token.
        socket.on("join", () => {
            socket.join(`user:${me.id}`);
        });
        socket.on("join_driver", () => __awaiter(void 0, void 0, void 0, function* () {
            if (me.role !== "DRIVER")
                return;
            const profile = yield prisma_1.default.driverProfile.findUnique({
                where: { userId: me.id },
                select: { id: true },
            });
            if (!profile)
                return;
            socket.join(`driver:${profile.id}`);
            socket.join("drivers:available");
        }));
        socket.on("join_pool", () => {
            if (me.role === "DRIVER")
                socket.join("drivers:available");
        });
        // Legacy event: the token argument is ignored, role comes from the handshake.
        socket.on("join_admin", () => {
            if (me.role !== "ADMIN") {
                socket.emit("admin:error", { message: "Unauthorized" });
                return;
            }
            socket.join("admin:dashboard");
            socket.data.adminId = me.id;
            socket.emit("admin:joined", { message: "Connected to admin channel" });
        });
        socket.on("support:join_ticket", (ticketId) => __awaiter(void 0, void 0, void 0, function* () {
            if (!isStr(ticketId))
                return;
            const ticket = yield prisma_1.default.supportTicket.findUnique({
                where: { id: ticketId },
                select: { userId: true },
            });
            if (!ticket || (ticket.userId !== me.id && me.role !== "ADMIN"))
                return;
            socket.join(`ticket:${ticketId}`);
        }));
        socket.on("support:leave_ticket", (ticketId) => {
            if (isStr(ticketId))
                socket.leave(`ticket:${ticketId}`);
        });
        // Join a trip room and receive its message history
        socket.on("trip:join", (bookingId) => __awaiter(void 0, void 0, void 0, function* () {
            try {
                const access = yield tripAccess(bookingId, me);
                if (!access)
                    return;
                socket.join(`trip:${access.booking.id}`);
                const history = yield prisma_1.default.tripMessages.findMany({
                    where: { bookingId: access.booking.id, archivedAt: null },
                    orderBy: { createdAt: "asc" },
                });
                socket.emit("trip:history", history.map((m) => ({
                    id: m.id,
                    message: m.message,
                    sender: m.senderName,
                    senderId: m.senderId,
                    bookingId: m.bookingId,
                    timestamp: m.createdAt.toISOString(),
                    isRead: m.isRead,
                })));
            }
            catch (err) {
                console.error("trip:join history error:", err);
            }
        }));
        socket.on("trip:leave", (bookingId) => {
            if (isStr(bookingId))
                socket.leave(`trip:${bookingId}`);
        });
        // Sender, sender name and recipient all come from the server, never the client.
        socket.on("trip:send_message", (data) => __awaiter(void 0, void 0, void 0, function* () {
            try {
                const text = typeof (data === null || data === void 0 ? void 0 : data.message) === "string" ? data.message.trim() : "";
                if (!text || text.length > MAX_MESSAGE_LENGTH) {
                    socket.emit("trip:message_error", { error: "Invalid message" });
                    return;
                }
                const access = yield tripAccess(data === null || data === void 0 ? void 0 : data.bookingId, me);
                if (!(access === null || access === void 0 ? void 0 : access.isParticipant) || !access.counterpartyId) {
                    socket.emit("trip:message_error", { error: "Not allowed" });
                    return;
                }
                const targetUserId = access.counterpartyId;
                const saved = yield prisma_1.default.tripMessages.create({
                    data: {
                        bookingId: access.booking.id,
                        senderId: me.id,
                        senderName: me.name,
                        message: text,
                    },
                });
                const payload = {
                    id: saved.id,
                    message: saved.message,
                    sender: saved.senderName,
                    senderId: saved.senderId,
                    bookingId: saved.bookingId,
                    timestamp: saved.createdAt.toISOString(),
                    isRead: false,
                };
                io.to(`user:${targetUserId}`).emit("trip:new_message", payload);
                // Echo to sender (replaces the optimistic message with the real id)
                socket.emit("trip:message_sent", payload);
                // Offline recipient: in-app notification + push (createNotification sends the push)
                if (!onlineUsers.has(targetUserId)) {
                    yield (0, notifications_1.createNotification)(targetUserId, `Message from ${me.name}`, text.slice(0, 80), "TRIP_MESSAGE", access.booking.id);
                }
            }
            catch (err) {
                console.error("trip:send_message error:", err);
                socket.emit("trip:message_error", { error: "Failed to send message" });
            }
        }));
        socket.on("trip:mark_read", (data) => __awaiter(void 0, void 0, void 0, function* () {
            try {
                const access = yield tripAccess(data === null || data === void 0 ? void 0 : data.bookingId, me);
                if (!(access === null || access === void 0 ? void 0 : access.isParticipant))
                    return;
                yield prisma_1.default.tripMessages.updateMany({
                    where: { bookingId: access.booking.id, senderId: { not: me.id }, isRead: false },
                    data: { isRead: true },
                });
                io.to(`trip:${access.booking.id}`).emit("trip:messages_read", {
                    bookingId: access.booking.id,
                });
            }
            catch (err) {
                console.error("trip:mark_read error:", err);
            }
        }));
        // ── WebRTC Signaling ─────────────────────────────────────────
        socket.on("call:initiate", (data) => __awaiter(void 0, void 0, void 0, function* () {
            const access = yield tripAccess(data === null || data === void 0 ? void 0 : data.bookingId, me);
            if (!(access === null || access === void 0 ? void 0 : access.isParticipant) || !access.counterpartyId)
                return;
            io.to(`user:${access.counterpartyId}`).emit("call:incoming", {
                callerId: me.id,
                callerName: me.name,
                callerAvatar: typeof data.callerAvatar === "string" ? data.callerAvatar : undefined,
                callType: data.callType === "video" ? "video" : "audio",
                bookingId: access.booking.id,
                socketId: socket.id, // needed for direct P2P signaling
            });
        }));
        socket.on("call:answer", (data) => __awaiter(void 0, void 0, void 0, function* () {
            if (!(yield canSignal(socket, data === null || data === void 0 ? void 0 : data.targetSocketId, data === null || data === void 0 ? void 0 : data.bookingId)))
                return;
            io.to(data.targetSocketId).emit("call:answered", {
                accepted: !!data.accepted,
                bookingId: data.bookingId,
                answerSocketId: socket.id,
            });
        }));
        const relay = (event, outEvent, pick) => socket.on(event, (data) => __awaiter(void 0, void 0, void 0, function* () {
            if (!(yield canSignal(socket, data === null || data === void 0 ? void 0 : data.targetSocketId, data === null || data === void 0 ? void 0 : data.bookingId)))
                return;
            io.to(data.targetSocketId).emit(outEvent, pick(data));
        }));
        relay("call:offer", "call:offer", (d) => ({ offer: d.offer, from: socket.id }));
        relay("call:webrtc_answer", "call:webrtc_answer", (d) => ({ answer: d.answer }));
        relay("call:ice_candidate", "call:ice_candidate", (d) => ({ candidate: d.candidate }));
        relay("call:end", "call:ended", (d) => ({ bookingId: d.bookingId }));
        relay("call:reject", "call:rejected", (d) => ({ bookingId: d.bookingId }));
        relay("call:ringing", "call:ringing", (d) => ({ bookingId: d.bookingId }));
        socket.on("call:cancel", (data) => __awaiter(void 0, void 0, void 0, function* () {
            const access = yield tripAccess(data === null || data === void 0 ? void 0 : data.bookingId, me);
            if (!(access === null || access === void 0 ? void 0 : access.isParticipant) || !access.counterpartyId)
                return;
            io.to(`user:${access.counterpartyId}`).emit("call:cancelled", {
                bookingId: access.booking.id,
            });
        }));
        socket.on("disconnect", () => {
            var _a, _b;
            for (const peer of (_a = signalPairs.get(socket.id)) !== null && _a !== void 0 ? _a : [])
                (_b = signalPairs.get(peer)) === null || _b === void 0 ? void 0 : _b.delete(socket.id);
            signalPairs.delete(socket.id);
            // Only mark offline when this user has no other connected sockets.
            const stillConnected = [...io.sockets.sockets.values()].some((s) => { var _a; return s.id !== socket.id && ((_a = s.data.user) === null || _a === void 0 ? void 0 : _a.id) === me.id; });
            if (!stillConnected)
                onlineUsers.delete(me.id);
        });
    });
    return io;
};
exports.initSocket = initSocket;
const getIO = () => {
    if (!io)
        throw new Error("Socket.IO not initialized");
    return io;
};
exports.getIO = getIO;
const emitTo = (room, event, data) => {
    io.to(room).emit(event, data);
};
exports.emitTo = emitTo;
const emitToAdmin = (event, data) => {
    io.to("admin:dashboard").emit(event, data);
};
exports.emitToAdmin = emitToAdmin;
