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
exports.isUniqueViolation = exports.randomTrackingId = exports.generateCode = exports.generateOtp = void 0;
exports.generateTrackingId = generateTrackingId;
const crypto_1 = __importDefault(require("crypto"));
const prisma_1 = __importDefault(require("./prisma"));
/** 6-digit one-time code from a CSPRNG (verification, reset, action OTPs). */
const generateOtp = () => crypto_1.default.randomInt(100000, 1000000).toString();
exports.generateOtp = generateOtp;
/** Hashed OTP + 15-minute expiry, as stored on the user row. */
const generateCode = () => {
    const code = (0, exports.generateOtp)();
    const hashed = crypto_1.default.createHash("sha256").update(code).digest("hex");
    const expiry = new Date(Date.now() + 15 * 60 * 1000);
    return { code, hashed, expiry };
};
exports.generateCode = generateCode;
const TRACKING_DIGITS = 8;
/** Random tracking id, e.g. "LOG-48213907" (10^8 space). */
const randomTrackingId = () => `LOG-${crypto_1.default.randomInt(0, 10 ** TRACKING_DIGITS).toString().padStart(TRACKING_DIGITS, "0")}`;
exports.randomTrackingId = randomTrackingId;
/**
 * Tracking id not yet used by any booking. The @unique constraint on
 * Booking.trackingId remains the final guard (see isUniqueViolation).
 */
function generateTrackingId() {
    return __awaiter(this, arguments, void 0, function* (maxAttempts = 5) {
        for (let i = 0; i < maxAttempts; i++) {
            const id = (0, exports.randomTrackingId)();
            const taken = yield prisma_1.default.booking.findUnique({ where: { trackingId: id }, select: { id: true } });
            if (!taken)
                return id;
        }
        throw new Error("Could not allocate a unique tracking id");
    });
}
/** Prisma unique-constraint error on the given field. */
const isUniqueViolation = (e, field) => {
    var _a;
    return typeof e === "object" &&
        e !== null &&
        e.code === "P2002" &&
        JSON.stringify((_a = e.meta) !== null && _a !== void 0 ? _a : "").includes(field);
};
exports.isUniqueViolation = isUniqueViolation;
