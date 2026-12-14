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
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const prisma_1 = __importDefault(require("./prisma"));
function seedAdmin() {
    return __awaiter(this, void 0, void 0, function* () {
        var _a, _b, _c;
        const email = (_a = process.env.ADMIN_EMAIL) !== null && _a !== void 0 ? _a : 'giftoramabo@gmail.com';
        const password = (_b = process.env.ADMIN_PASSWORD) !== null && _b !== void 0 ? _b : 'ChangeMe@2026!';
        const name = (_c = process.env.ADMIN_NAME) !== null && _c !== void 0 ? _c : 'Super Admin';
        const existing = yield prisma_1.default.user.findUnique({ where: { email } });
        if (existing) {
            console.log(`Admin already exists: ${email}`);
            return;
        }
        const hashed = yield bcryptjs_1.default.hash(password, 10);
        yield prisma_1.default.user.create({
            data: {
                email,
                password: hashed,
                name,
                role: 'ADMIN',
                isVerified: true,
                isActive: true,
                authProvider: 'email',
            },
        });
        // Seed default prices
        const defaults = [
            { key: 'price_3_hours', value: '24000', label: '3 Hours' },
            { key: 'price_6_hours', value: '34000', label: '6 Hours' },
            { key: 'price_10_hours', value: '54000', label: '10 Hours' },
            { key: 'price_airport', value: '80000', label: 'Airport Schedule' },
            { key: 'price_multiday', value: '80000', label: 'Multi-day' },
            { key: 'ext_price_1_hour', value: '10000', label: 'Extension 1 Hour' },
            { key: 'ext_price_2_hours', value: '15000', label: 'Extension 2 Hours' },
            { key: 'ext_price_3_hours', value: '24000', label: 'Extension 3 Hours' },
        ];
        for (const setting of defaults) {
            yield prisma_1.default.appSettings.upsert({
                where: { key: setting.key },
                update: {},
                create: setting,
            });
        }
        console.log(`✅ Admin seeded: ${email}`);
        console.log(`✅ Default prices seeded`);
    });
}
seedAdmin()
    .catch(console.error)
    .finally(() => prisma_1.default.$disconnect());
