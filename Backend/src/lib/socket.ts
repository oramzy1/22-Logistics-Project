// backend/src/lib/socket.ts
import { Server as HttpServer } from "http";
import { Server as SocketServer, Socket } from "socket.io";
import { createNotification } from "./notifications";
import prisma from "./prisma";
import { verifyAuthToken } from "./jwt";

let io: SocketServer;
const onlineUsers = new Set<string>();

const MAX_MESSAGE_LENGTH = 2000;

type SocketUser = { id: string; role: string; name: string };

const userOf = (socket: Socket): SocketUser => socket.data.user as SocketUser;
const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0 && v.length < 200;

/**
 * Returns the booking if `userId` is its customer or driver (admins may read any).
 * The counterparty is the other side of the trip, used as the only allowed
 * recipient for chat/call events - never a client-supplied user id.
 */
async function tripAccess(bookingId: unknown, user: SocketUser) {
  if (!isStr(bookingId)) return null;
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: { id: true, customerId: true, driverId: true },
  });
  if (!booking) return null;
  const isCustomer = booking.customerId === user.id;
  const isDriver = !!booking.driverId && booking.driverId === user.id;
  if (!isCustomer && !isDriver && user.role !== "ADMIN") return null;
  const counterpartyId = isCustomer ? booking.driverId : isDriver ? booking.customerId : null;
  return { booking, isParticipant: isCustomer || isDriver, counterpartyId };
}

// WebRTC signaling is relayed socket-to-socket. Only relay between two sockets
// whose users are the customer and driver of the same booking.
const signalPairs = new Map<string, Set<string>>();
const allowPair = (a: string, b: string) => {
  if (!signalPairs.has(a)) signalPairs.set(a, new Set());
  if (!signalPairs.has(b)) signalPairs.set(b, new Set());
  signalPairs.get(a)!.add(b);
  signalPairs.get(b)!.add(a);
};

async function canSignal(from: Socket, targetSocketId: unknown, bookingId?: unknown) {
  if (!isStr(targetSocketId)) return false;
  if (signalPairs.get(from.id)?.has(targetSocketId)) return true;
  const target = io.sockets.sockets.get(targetSocketId);
  if (!target?.data.user) return false;
  const access = await tripAccess(bookingId, userOf(from));
  if (!access?.isParticipant || access.counterpartyId !== userOf(target).id) return false;
  allowPair(from.id, targetSocketId);
  return true;
}

export const initSocket = (httpServer: HttpServer): SocketServer => {
  io = new SocketServer(httpServer, {
    cors: { origin: "*", methods: ["GET", "POST"] },
    transports: ["websocket", "polling"],
  });

  // ── Authenticate every connection (JWT in handshake auth or Authorization header)
  io.use(async (socket, next) => {
    try {
      const raw =
        (socket.handshake.auth?.token as string | undefined) ??
        socket.handshake.headers.authorization?.replace(/^Bearer /, "");
      if (!raw) return next(new Error("unauthorized"));
      const decoded = verifyAuthToken(raw);
      const user = await prisma.user.findUnique({
        where: { id: decoded.id },
        select: { id: true, role: true, name: true, isActive: true, isDeleted: true },
      });
      if (!user || !user.isActive || user.isDeleted) return next(new Error("unauthorized"));
      socket.data.user = { id: user.id, role: user.role, name: user.name } satisfies SocketUser;
      next();
    } catch {
      next(new Error("unauthorized"));
    }
  });

  io.on("connection", (socket: Socket) => {
    const me = userOf(socket);
    // A socket only ever joins its own user room.
    socket.join(`user:${me.id}`);
    socket.data.userId = me.id;
    onlineUsers.add(me.id);

    // Legacy event: the argument is ignored, the room comes from the token.
    socket.on("join", () => {
      socket.join(`user:${me.id}`);
    });

    socket.on("join_driver", async () => {
      if (me.role !== "DRIVER") return;
      const profile = await prisma.driverProfile.findUnique({
        where: { userId: me.id },
        select: { id: true },
      });
      if (!profile) return;
      socket.join(`driver:${profile.id}`);
      socket.join("drivers:available");
    });

    socket.on("join_pool", () => {
      if (me.role === "DRIVER") socket.join("drivers:available");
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

    socket.on("support:join_ticket", async (ticketId: unknown) => {
      if (!isStr(ticketId)) return;
      const ticket = await prisma.supportTicket.findUnique({
        where: { id: ticketId },
        select: { userId: true },
      });
      if (!ticket || (ticket.userId !== me.id && me.role !== "ADMIN")) return;
      socket.join(`ticket:${ticketId}`);
    });

    socket.on("support:leave_ticket", (ticketId: unknown) => {
      if (isStr(ticketId)) socket.leave(`ticket:${ticketId}`);
    });

    // Join a trip room and receive its message history
    socket.on("trip:join", async (bookingId: unknown) => {
      try {
        const access = await tripAccess(bookingId, me);
        if (!access) return;
        socket.join(`trip:${access.booking.id}`);
        const history = await prisma.tripMessages.findMany({
          where: { bookingId: access.booking.id, archivedAt: null },
          orderBy: { createdAt: "asc" },
        });
        socket.emit(
          "trip:history",
          history.map((m) => ({
            id: m.id,
            message: m.message,
            sender: m.senderName,
            senderId: m.senderId,
            bookingId: m.bookingId,
            timestamp: m.createdAt.toISOString(),
            isRead: m.isRead,
          })),
        );
      } catch (err) {
        console.error("trip:join history error:", err);
      }
    });

    socket.on("trip:leave", (bookingId: unknown) => {
      if (isStr(bookingId)) socket.leave(`trip:${bookingId}`);
    });

    // Sender, sender name and recipient all come from the server, never the client.
    socket.on("trip:send_message", async (data: { message?: unknown; bookingId?: unknown }) => {
      try {
        const text = typeof data?.message === "string" ? data.message.trim() : "";
        if (!text || text.length > MAX_MESSAGE_LENGTH) {
          socket.emit("trip:message_error", { error: "Invalid message" });
          return;
        }
        const access = await tripAccess(data?.bookingId, me);
        if (!access?.isParticipant || !access.counterpartyId) {
          socket.emit("trip:message_error", { error: "Not allowed" });
          return;
        }
        const targetUserId = access.counterpartyId;

        const saved = await prisma.tripMessages.create({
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
          await createNotification(
            targetUserId,
            `Message from ${me.name}`,
            text.slice(0, 80),
            "TRIP_MESSAGE",
            access.booking.id,
          );
        }
      } catch (err) {
        console.error("trip:send_message error:", err);
        socket.emit("trip:message_error", { error: "Failed to send message" });
      }
    });

    socket.on("trip:mark_read", async (data: { bookingId?: unknown }) => {
      try {
        const access = await tripAccess(data?.bookingId, me);
        if (!access?.isParticipant) return;
        await prisma.tripMessages.updateMany({
          where: { bookingId: access.booking.id, senderId: { not: me.id }, isRead: false },
          data: { isRead: true },
        });
        io.to(`trip:${access.booking.id}`).emit("trip:messages_read", {
          bookingId: access.booking.id,
        });
      } catch (err) {
        console.error("trip:mark_read error:", err);
      }
    });

    // ── WebRTC Signaling ─────────────────────────────────────────
    socket.on(
      "call:initiate",
      async (data: { callerAvatar?: unknown; callType?: unknown; bookingId?: unknown }) => {
        const access = await tripAccess(data?.bookingId, me);
        if (!access?.isParticipant || !access.counterpartyId) return;
        io.to(`user:${access.counterpartyId}`).emit("call:incoming", {
          callerId: me.id,
          callerName: me.name,
          callerAvatar: typeof data.callerAvatar === "string" ? data.callerAvatar : undefined,
          callType: data.callType === "video" ? "video" : "audio",
          bookingId: access.booking.id,
          socketId: socket.id, // needed for direct P2P signaling
        });
      },
    );

    socket.on(
      "call:answer",
      async (data: { targetSocketId?: unknown; accepted?: unknown; bookingId?: unknown }) => {
        if (!(await canSignal(socket, data?.targetSocketId, data?.bookingId))) return;
        io.to(data.targetSocketId as string).emit("call:answered", {
          accepted: !!data.accepted,
          bookingId: data.bookingId,
          answerSocketId: socket.id,
        });
      },
    );

    // Events below carry no bookingId; they're only relayed once a pair was
    // established by call:answer / call:ringing (or carry bookingId themselves).
    type SignalData = {
      targetSocketId?: unknown;
      bookingId?: unknown;
      offer?: unknown;
      answer?: unknown;
      candidate?: unknown;
    };
    const relay = (event: string, outEvent: string, pick: (d: SignalData) => object) =>
      socket.on(event, async (data: SignalData) => {
        if (!(await canSignal(socket, data?.targetSocketId, data?.bookingId))) return;
        io.to(data.targetSocketId as string).emit(outEvent, pick(data));
      });

    relay("call:offer", "call:offer", (d) => ({ offer: d.offer, from: socket.id }));
    relay("call:webrtc_answer", "call:webrtc_answer", (d) => ({ answer: d.answer }));
    relay("call:ice_candidate", "call:ice_candidate", (d) => ({ candidate: d.candidate }));
    relay("call:end", "call:ended", (d) => ({ bookingId: d.bookingId }));
    relay("call:reject", "call:rejected", (d) => ({ bookingId: d.bookingId }));
    relay("call:ringing", "call:ringing", (d) => ({ bookingId: d.bookingId }));

    socket.on("call:cancel", async (data: { bookingId?: unknown }) => {
      const access = await tripAccess(data?.bookingId, me);
      if (!access?.isParticipant || !access.counterpartyId) return;
      io.to(`user:${access.counterpartyId}`).emit("call:cancelled", {
        bookingId: access.booking.id,
      });
    });

    socket.on("disconnect", () => {
      for (const peer of signalPairs.get(socket.id) ?? []) signalPairs.get(peer)?.delete(socket.id);
      signalPairs.delete(socket.id);
      // Only mark offline when this user has no other connected sockets.
      const stillConnected = [...io.sockets.sockets.values()].some(
        (s) => s.id !== socket.id && s.data.user?.id === me.id,
      );
      if (!stillConnected) onlineUsers.delete(me.id);
    });
  });

  return io;
};

export const getIO = (): SocketServer => {
  if (!io) throw new Error("Socket.IO not initialized");
  return io;
};

export const emitTo = (room: string, event: string, data: unknown) => {
  io.to(room).emit(event, data);
};

export const emitToAdmin = (event: AdminDashboardEvent, data: object) => {
  io.to("admin:dashboard").emit(event, data);
};

export type AdminDashboardEvent =
  | "admin:new_booking"
  | "admin:flight_alert"
  | "admin:booking_cancelled"
  | "admin:booking_completed"
  | "admin:driver_online"
  | "admin:driver_offline"
  | "admin:license_submitted"
  | "admin:payment_received"
  | "admin:user_registered"
  | "admin:booking_updated"
  | "admin:support_new_ticket"
  | "admin:trip_delay"
  | "admin:fleet_low";
