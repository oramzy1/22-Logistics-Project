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
exports.getTicketStats = exports.updateTicket = exports.getTicketById = exports.getTickets = exports.sendMessage = exports.createTicket = void 0;
// import { sendSupportRequestEmail } from "../lib/email.service";
// import { Response } from "express";
const client_1 = require("@prisma/client");
const enums_1 = require("../lib/enums");
const prisma_1 = __importDefault(require("../lib/prisma"));
const socket_1 = require("../lib/socket");
const email_service_1 = require("../lib/email.service");
const notifications_1 = require("../lib/notifications");
const generateTicketId = () => __awaiter(void 0, void 0, void 0, function* () {
    const count = yield prisma_1.default.supportTicket.count();
    return `TKT-${String(count + 1).padStart(3, "0")}`;
});
// User creates a ticket (replaces submitSupportRequest)
const createTicket = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a;
    try {
        const { subject, description, category } = req.body;
        const screenshotUrl = (_a = req.file) === null || _a === void 0 ? void 0 : _a.path;
        if (!subject || !description) {
            return res
                .status(400)
                .json({ message: "Subject and description are required" });
        }
        const user = yield prisma_1.default.user.findUnique({
            where: { id: req.user.id },
            select: { email: true, name: true },
        });
        if (!user)
            return res.status(404).json({ message: "User not found" });
        const ticketId = yield generateTicketId();
        const ticket = yield prisma_1.default.supportTicket.create({
            data: {
                ticketId,
                userId: req.user.id,
                subject,
                category: category !== null && category !== void 0 ? category : "OTHER",
                screenshotUrl,
                messages: {
                    create: {
                        senderId: req.user.id,
                        body: description,
                        isAdmin: false,
                    },
                },
            },
            include: {
                messages: true,
                user: { select: { name: true, email: true } },
            },
        });
        // Notify admins via socket
        // getIO().to('admins').emit('support:new_ticket', ticket);
        (0, socket_1.emitToAdmin)("admin:support_new_ticket", ticket);
        try {
            yield (0, notifications_1.notifyAdmins)("New Support Ticket", `${user.name} submitted: ${subject}`, "SUPPORT_TICKET", undefined);
        }
        catch (notifErr) {
            console.error("Admin notification failed:", notifErr);
        }
        // Still send the email as a backup notification to admins
        try {
            yield (0, email_service_1.sendSupportRequestEmail)(user.email, user.name, subject, description, screenshotUrl);
        }
        catch (e) {
            console.error("Support email failed:", e);
        }
        res.status(201).json({ message: "Ticket created", ticket });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.createTicket = createTicket;
// User/Admin sends a message in a ticket
const sendMessage = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { ticketId } = req.params;
        const { body } = req.body;
        const isAdmin = req.user.role === "ADMIN";
        const ticket = yield prisma_1.default.supportTicket.findUnique({
            where: { id: ticketId },
        });
        if (!ticket)
            return res.status(404).json({ message: "Ticket not found" });
        // Only ticket owner or admin can message
        if (!isAdmin && ticket.userId !== req.user.id) {
            return res.status(403).json({ message: "Forbidden" });
        }
        const message = yield prisma_1.default.supportMessage.create({
            data: { ticketId, senderId: req.user.id, body, isAdmin },
            include: { sender: { select: { name: true, avatarUrl: true } } },
        });
        // Update ticket status if admin is replying
        if (isAdmin && ticket.status === "OPEN") {
            yield prisma_1.default.supportTicket.update({
                where: { id: ticketId },
                data: { status: "IN_PROGRESS" },
            });
        }
        // Emit to ticket room
        (0, socket_1.getIO)().to(`ticket:${ticketId}`).emit("support:new_message", {
            ticketId, // ← include this so frontend can update the list
            message,
        });
        if (isAdmin) {
            (0, socket_1.getIO)().to(`user:${ticket.userId}`).emit("support:new_message", {
                ticketId,
                message,
            });
        }
        // Notify the user (if admin replied)
        if (isAdmin) {
            yield (0, notifications_1.createNotification)(ticket.userId, "Support Reply", `Admin replied to your ticket: ${ticket.subject}`, "SUPPORT_REPLY", ticketId);
            // Also push to user's socket room
            (0, socket_1.getIO)()
                .to(`user:${ticket.userId}`)
                .emit("support:new_message", { ticketId, message });
        }
        res.json({ ticketId, message });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.sendMessage = sendMessage;
// Get all tickets (admin) or own tickets (user)
const getTickets = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const isAdmin = req.user.role === "ADMIN";
        const { status, category, search } = req.query;
        const tickets = yield prisma_1.default.supportTicket.findMany({
            where: Object.assign(Object.assign(Object.assign(Object.assign({}, (isAdmin ? {} : { userId: req.user.id })), ((0, enums_1.isEnum)(client_1.TicketStatus, status) ? { status } : {})), ((0, enums_1.isEnum)(client_1.SupportCategory, category) ? { category } : {})), (search
                ? {
                    OR: [
                        {
                            subject: { contains: search, mode: "insensitive" },
                        },
                        {
                            ticketId: { contains: search, mode: "insensitive" },
                        },
                        {
                            user: {
                                name: { contains: search, mode: "insensitive" },
                            },
                        },
                    ],
                }
                : {})),
            include: {
                user: { select: { name: true, avatarUrl: true, email: true } },
                messages: { orderBy: { createdAt: "desc" }, take: 1 }, // preview
                _count: { select: { messages: true } },
            },
            orderBy: { updatedAt: "desc" },
        });
        res.json(tickets);
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getTickets = getTickets;
// Get single ticket with full messages
const getTicketById = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { ticketId } = req.params;
        const isAdmin = req.user.role === "ADMIN";
        const ticket = yield prisma_1.default.supportTicket.findUnique({
            where: { id: ticketId },
            include: {
                user: { select: { name: true, avatarUrl: true, email: true } },
                messages: {
                    include: { sender: { select: { name: true, avatarUrl: true } } },
                    orderBy: { createdAt: "asc" },
                },
            },
        });
        if (!ticket)
            return res.status(404).json({ message: "Ticket not found" });
        if (!isAdmin && ticket.userId !== req.user.id) {
            return res.status(403).json({ message: "Forbidden" });
        }
        res.json(ticket);
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getTicketById = getTicketById;
// Admin updates ticket status/priority
const updateTicket = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { ticketId } = req.params;
        const { status, priority } = req.body;
        const ticket = yield prisma_1.default.supportTicket.update({
            where: { id: ticketId },
            data: Object.assign(Object.assign({}, (status && { status })), (priority && { priority })),
        });
        (0, socket_1.getIO)()
            .to(`ticket:${ticketId}`)
            .emit("support:ticket_updated", Object.assign(Object.assign({}, ticket), { ticketId }));
        (0, socket_1.getIO)()
            .to("admin:dashboard")
            .emit("support:ticket_updated", Object.assign(Object.assign({}, ticket), { ticketId }));
        res.json(ticket);
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.updateTicket = updateTicket;
// Ticket stats for admin dashboard cards
const getTicketStats = (_req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const [open, inProgress, resolvedToday] = yield Promise.all([
            prisma_1.default.supportTicket.count({ where: { status: "OPEN" } }),
            prisma_1.default.supportTicket.count({ where: { status: "IN_PROGRESS" } }),
            prisma_1.default.supportTicket.count({
                where: {
                    status: "RESOLVED",
                    updatedAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) },
                },
            }),
        ]);
        res.json({ open, inProgress, resolvedToday, avgResponseTime: "2.4 hrs" });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.getTicketStats = getTicketStats;
