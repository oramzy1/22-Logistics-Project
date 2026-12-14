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
exports.verifyAppleIdentityToken = verifyAppleIdentityToken;
const crypto_1 = __importDefault(require("crypto"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
// Verifies a Sign in with Apple identity token against Apple's published keys.
const APPLE_ISSUER = "https://appleid.apple.com";
const APPLE_KEYS_URL = "https://appleid.apple.com/auth/keys";
const KEY_CACHE_MS = 6 * 60 * 60 * 1000;
/** Bundle IDs of our iOS apps; override with APPLE_BUNDLE_IDS="a,b". */
const audiences = () => {
    var _a;
    return ((_a = process.env.APPLE_BUNDLE_IDS) !== null && _a !== void 0 ? _a : "com.vendoramarketplace.logistics,com.vendoramarketplace.logisticsdriver")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
};
let cache = null;
function appleKeys() {
    return __awaiter(this, arguments, void 0, function* (force = false) {
        if (!force && cache && Date.now() - cache.at < KEY_CACHE_MS)
            return cache.keys;
        const res = yield fetch(APPLE_KEYS_URL);
        if (!res.ok)
            throw new Error(`Apple keys fetch failed: ${res.status}`);
        const { keys } = (yield res.json());
        cache = { keys, at: Date.now() };
        return keys;
    });
}
function verifyAppleIdentityToken(identityToken) {
    return __awaiter(this, void 0, void 0, function* () {
        var _a;
        const header = (_a = jsonwebtoken_1.default.decode(identityToken, { complete: true })) === null || _a === void 0 ? void 0 : _a.header;
        if (!(header === null || header === void 0 ? void 0 : header.kid))
            throw new Error("Invalid Apple token");
        let jwk = (yield appleKeys()).find((k) => k.kid === header.kid);
        if (!jwk)
            jwk = (yield appleKeys(true)).find((k) => k.kid === header.kid); // key rotation
        if (!jwk)
            throw new Error("Unknown Apple signing key");
        const publicKey = crypto_1.default.createPublicKey({ key: jwk, format: "jwk" });
        const payload = jsonwebtoken_1.default.verify(identityToken, publicKey, {
            algorithms: ["RS256"],
            issuer: APPLE_ISSUER,
            audience: audiences(),
        });
        if (typeof payload.sub !== "string")
            throw new Error("Invalid Apple token");
        return { sub: payload.sub, email: typeof payload.email === "string" ? payload.email : undefined };
    });
}
