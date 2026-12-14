"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.verifyAuthToken = exports.signAuthToken = exports.toSelfSignupRole = exports.SELF_SIGNUP_ROLES = void 0;
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
/** Roles a user may choose for themselves at sign-up. ADMIN is never self-assignable. */
exports.SELF_SIGNUP_ROLES = ["INDIVIDUAL", "BUSINESS", "DRIVER"];
const toSelfSignupRole = (v, fallback) => exports.SELF_SIGNUP_ROLES.includes(v) ? v : fallback;
exports.toSelfSignupRole = toSelfSignupRole;
let warnedWeak = false;
function secret() {
    const s = process.env.JWT_SECRET;
    // Fail closed: never fall back to a hard-coded secret.
    if (!s)
        throw new Error("JWT_SECRET is not set");
    if (s.length < 32 && !warnedWeak) {
        warnedWeak = true;
        console.warn("⚠️  JWT_SECRET is shorter than 32 characters - rotate it to a long random value.");
    }
    return s;
}
const signAuthToken = (payload, expiresIn) => jsonwebtoken_1.default.sign(payload, secret(), { expiresIn });
exports.signAuthToken = signAuthToken;
const verifyAuthToken = (token) => {
    const decoded = jsonwebtoken_1.default.verify(token, secret());
    if (typeof decoded !== "object" || typeof decoded.id !== "string" || typeof decoded.role !== "string")
        throw new Error("Malformed token");
    return { id: decoded.id, role: decoded.role };
};
exports.verifyAuthToken = verifyAuthToken;
