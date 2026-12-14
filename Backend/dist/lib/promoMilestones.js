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
exports.checkAndGrantMilestonePromo = checkAndGrantMilestonePromo;
exports.grantNewUserPromo = grantNewUserPromo;
const prisma_1 = __importDefault(require("./prisma"));
const email_service_1 = require("./email.service");
const notifications_1 = require("./notifications");
// Define milestone rules
const MILESTONE_RULES = [
    {
        bookingCount: 1,
        code: "WELCOME10",
        discountType: "PERCENTAGE",
        discountValue: 10,
        description: "10% off your second ride!",
    },
    {
        bookingCount: 5,
        code: "LOYAL15",
        discountType: "PERCENTAGE",
        discountValue: 15,
        description: "15% off - thanks for 5 trips!",
    },
    {
        bookingCount: 10,
        code: "VIP20",
        discountType: "PERCENTAGE",
        discountValue: 20,
        description: "20% off - you're a VIP!",
    },
    {
        bookingCount: 20,
        code: "ELITE25",
        discountType: "PERCENTAGE",
        discountValue: 25,
        description: "25% off - Elite member reward!",
    },
];
const MILESTONE_COUNTS = [1, 5, 10, 20];
function getMilestoneSettings() {
    return __awaiter(this, void 0, void 0, function* () {
        const keys = [
            "policy_welcome_enabled",
            "policy_welcome_discount",
            "policy_welcome_days",
            ...MILESTONE_COUNTS.flatMap((c) => [
                `milestone_${c}_enabled`,
                `milestone_${c}_discount`,
                `milestone_${c}_days`,
            ]),
        ];
        const rows = yield prisma_1.default.appSettings.findMany({
            where: { key: { in: keys } },
        });
        const map = {};
        rows.forEach((r) => {
            map[r.key] = r.value;
        });
        return map;
    });
}
// ── Called after every booking completion ─────────────────────
function checkAndGrantMilestonePromo(userId) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a, _b, _c;
        const completedCount = yield prisma_1.default.booking.count({
            where: { customerId: userId, status: "COMPLETED", paymentStatus: "PAID" },
        });
        // Only fire on exact milestone counts
        if (!MILESTONE_COUNTS.includes(completedCount))
            return;
        const settings = yield getMilestoneSettings();
        const enabledKey = `milestone_${completedCount}_enabled`;
        if (settings[enabledKey] === "false")
            return; // admin disabled this milestone
        const discount = parseFloat((_a = settings[`milestone_${completedCount}_discount`]) !== null && _a !== void 0 ? _a : "10");
        const days = parseInt((_b = settings[`milestone_${completedCount}_days`]) !== null && _b !== void 0 ? _b : "30");
        const prefixMap = {
            1: "WELCOME10",
            5: "LOYAL15",
            10: "VIP20",
            20: "ELITE25",
        };
        const prefix = (_c = prefixMap[completedCount]) !== null && _c !== void 0 ? _c : `MILE${completedCount}`;
        const suffix = userId.slice(0, 6).toUpperCase();
        const code = `${prefix}-${suffix}`;
        const description = `${discount}% off - reward for ${completedCount} trip${completedCount > 1 ? "s" : ""}!`;
        // Guard: don't double-issue
        const existing = yield prisma_1.default.promoCode.findUnique({ where: { code } });
        if (existing)
            return;
        const user = yield prisma_1.default.user.findUnique({
            where: { id: userId },
            select: { email: true, name: true },
        });
        if (!user)
            return;
        const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
        yield prisma_1.default.promoCode.create({
            data: {
                code,
                description,
                discountType: "PERCENTAGE",
                discountValue: discount,
                usageLimit: 1,
                expiresAt,
                targetType: "USER_SPECIFIC",
                targetUserIds: [userId],
                isActive: true,
                createdBy: "system",
            },
        });
        yield (0, notifications_1.createNotification)(userId, "🎉 You earned a promo!", `${description} Use code: ${code}`, "PROMO_GRANTED", undefined);
        yield (0, email_service_1.sendPromoEmail)(user.email, user.name, code, description, discount, "PERCENTAGE", expiresAt);
    });
}
function grantNewUserPromo(userId, email, name) {
    return __awaiter(this, void 0, void 0, function* () {
        const code = `NEW10-${userId.slice(0, 6).toUpperCase()}`;
        const existing = yield prisma_1.default.promoCode.findUnique({ where: { code } });
        if (existing)
            return;
        const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000); // 14 days
        yield prisma_1.default.promoCode.create({
            data: {
                code,
                description: "Welcome! 10% off your first ride.",
                discountType: "PERCENTAGE",
                discountValue: 10,
                usageLimit: 1,
                expiresAt,
                targetType: "USER_SPECIFIC",
                targetUserIds: [userId],
                isActive: true,
                createdBy: "system",
            },
        });
        yield (0, notifications_1.createNotification)(userId, "🎁 Welcome promo unlocked!", `Use code ${code} for 10% off your first ride. Valid for 14 days.`, "PROMO_GRANTED", undefined);
        yield (0, email_service_1.sendPromoEmail)(email, name, code, "Welcome! 10% off your first ride.", 10, "PERCENTAGE", expiresAt);
    });
}
