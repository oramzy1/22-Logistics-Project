"use strict";
// // backend/src/lib/redis.ts
// import Redis from "ioredis";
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
exports.cacheGet = cacheGet;
exports.cacheSet = cacheSet;
exports.cacheDel = cacheDel;
// const redis = new Redis(process.env.REDIS_URL!);
// redis.on("error", (err) => console.error("Redis error:", err));
// export default redis;
// export async function cacheGet<T>(key: string): Promise<T | null> {
//   const data = await redis.get(key);
//   return data ? JSON.parse(data) : null;
// }
// export async function cacheSet(key: string, value: any, ttlSeconds: number) {
//   await redis.set(key, JSON.stringify(value), "EX", ttlSeconds);
// }
// export async function cacheDel(key: string | string[]) {
//   await redis.del(...(Array.isArray(key) ? key : [key]));
// }   
const ioredis_1 = __importDefault(require("ioredis"));
const redisUrl = process.env.REDIS_URL;
const mem = new Map();
let redisDownUntil = 0;
if (!redisUrl) {
    console.warn("REDIS_URL is not configured. Redis caching is disabled.");
}
const redis = redisUrl
    ? new ioredis_1.default(redisUrl, {
        connectTimeout: 10000,
        maxRetriesPerRequest: 3,
        enableOfflineQueue: false,
        retryStrategy(times) {
            return Math.min(times * 500, 5000);
        },
    })
    : null;
console.log("Redis URL:", redisUrl === null || redisUrl === void 0 ? void 0 : redisUrl.replace(/:\/\/.*@/, "://***@"));
redis === null || redis === void 0 ? void 0 : redis.on("connect", () => console.log("Redis: TCP connected"));
redis === null || redis === void 0 ? void 0 : redis.on("close", () => console.log("Redis: connection closed"));
redis === null || redis === void 0 ? void 0 : redis.on("reconnecting", (ms) => console.log(`Redis: reconnecting in ${ms}ms`));
redis === null || redis === void 0 ? void 0 : redis.on("error", (err) => {
    var _a;
    console.error("Redis error:", (_a = err.code) !== null && _a !== void 0 ? _a : "", err.message);
});
redis === null || redis === void 0 ? void 0 : redis.on("ready", () => {
    console.log("Redis connection ready");
});
exports.default = redis;
function cacheGet(key) {
    return __awaiter(this, void 0, void 0, function* () {
        const now = Date.now();
        const local = mem.get(key);
        if (local && local.expiresAt > now)
            return JSON.parse(local.value);
        if (local)
            mem.delete(key);
        if (!redis || now < redisDownUntil)
            return null;
        try {
            const data = yield redis.get(key);
            return data === null ? null : JSON.parse(data);
        }
        catch (_a) {
            redisDownUntil = now + 30000;
            return null;
        }
    });
}
function cacheSet(key, value, ttlSeconds) {
    return __awaiter(this, void 0, void 0, function* () {
        const json = JSON.stringify(value);
        mem.set(key, { value: json, expiresAt: Date.now() + ttlSeconds * 1000 });
        if (!redis || Date.now() < redisDownUntil)
            return;
        try {
            yield redis.set(key, json, "EX", ttlSeconds);
        }
        catch (_a) {
            redisDownUntil = Date.now() + 30000;
        }
    });
}
function cacheDel(key) {
    return __awaiter(this, void 0, void 0, function* () {
        const keys = Array.isArray(key) ? key : [key];
        // cacheGet reads this in-memory copy first, so it must go too, or admin
        // changes (prices, service areas...) stay invisible until it expires.
        for (const k of keys)
            mem.delete(k);
        if (!redis)
            return;
        try {
            yield redis.del(...(Array.isArray(key) ? key : [key]));
        }
        catch (error) {
            console.error(`Redis cache delete failed:`, error);
        }
    });
}
