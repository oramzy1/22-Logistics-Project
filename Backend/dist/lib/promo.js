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
exports.PromoError = void 0;
exports.calculatePromoDiscount = calculatePromoDiscount;
const prisma_1 = __importDefault(require("./prisma"));
class PromoError extends Error {
    constructor(message, status = 400) {
        super(message);
        this.status = status;
    }
}
exports.PromoError = PromoError;
function calculatePromoDiscount(code, userId, amount) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a;
        const [user, promo] = yield Promise.all([
            prisma_1.default.user.findUnique({ where: { id: userId }, select: { role: true } }),
            prisma_1.default.promoCode.findUnique({ where: { code: code.toUpperCase() } }),
        ]);
        if (!promo || !promo.isActive)
            throw new PromoError("Invalid or inactive promo code", 404);
        if (promo.expiresAt && new Date() > promo.expiresAt)
            throw new PromoError("Promo code has expired");
        if (promo.usageLimit && promo.usedCount >= promo.usageLimit)
            throw new PromoError("Promo code usage limit reached");
        if (promo.minBookingAmount && amount < promo.minBookingAmount)
            throw new PromoError(`Minimum booking amount is ₦${promo.minBookingAmount.toLocaleString()}`);
        if (promo.targetType === "USER_SPECIFIC" && !promo.targetUserIds.includes(userId))
            throw new PromoError("This promo code is not available for your account", 403);
        if (promo.targetType === "INDIVIDUAL" && (user === null || user === void 0 ? void 0 : user.role) !== "INDIVIDUAL")
            throw new PromoError("This promo is for individual customers only", 403);
        if (promo.targetType === "BUSINESS" && (user === null || user === void 0 ? void 0 : user.role) !== "BUSINESS")
            throw new PromoError("This promo is for business customers only", 403);
        if (yield prisma_1.default.promoUsage.findFirst({ where: { promoId: promo.id, userId } }))
            throw new PromoError("You have already used this promo code");
        let discountAmount = promo.discountType === "PERCENTAGE"
            ? Math.min((amount * promo.discountValue) / 100, (_a = promo.maxDiscount) !== null && _a !== void 0 ? _a : Infinity)
            : Math.min(promo.discountValue, amount);
        discountAmount = Math.round(discountAmount); // whole naira, so Paystack kobo stays an integer
        return { promo, code: promo.code, discountAmount, finalAmount: amount - discountAmount };
    });
}
