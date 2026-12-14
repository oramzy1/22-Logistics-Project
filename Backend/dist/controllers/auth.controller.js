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
exports.verifyResetCode = exports.completeDriverProfile = exports.completeBusiness = exports.appleAuth = exports.googleAuth = exports.resendVerification = exports.resetPassword = exports.forgotPassword = exports.verifyEmail = exports.login = exports.register = void 0;
const bcryptjs_1 = __importDefault(require("bcryptjs"));
const crypto_1 = __importDefault(require("crypto"));
const ids_1 = require("../lib/ids");
const jwt_1 = require("../lib/jwt");
const appleAuth_1 = require("../lib/appleAuth");
const email_service_1 = require("../lib/email.service");
const prisma_1 = __importDefault(require("../lib/prisma"));
const email_service_2 = require("../lib/email.service");
const google_auth_library_1 = require("google-auth-library");
const password_validator_1 = require("../lib/password.validator");
const promoMilestones_1 = require("../lib/promoMilestones");
const ALLOWED_GOOGLE_CLIENT_IDS = [
    process.env.GOOGLE_CLIENT_ID_USER_APP,
    process.env.GOOGLE_CLIENT_ID_DRIVER_APP,
].filter(Boolean);
const register = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { role } = req.body;
        // ADMIN can never be self-assigned at registration.
        const userRole = (0, jwt_1.toSelfSignupRole)(role, "INDIVIDUAL");
        if (userRole === "BUSINESS") {
            const { password, 
            // Company Info
            companyName, companyEmail, companyAddress, companyPhone, 
            // Admin Details
            adminName, adminEmail, department, adminPhone, scheduleType, 
            // Business Setup
            cacNumber, } = req.body;
            const adminEmailNormalized = adminEmail.trim().toLowerCase();
            const passwordCheck = (0, password_validator_1.validatePassword)(password);
            if (!passwordCheck.valid) {
                return res.status(400).json({
                    message: "Password does not meet requirements",
                    errors: passwordCheck.errors,
                });
            }
            // adminEmail is the login identity for business accounts
            const existingUser = yield prisma_1.default.user.findUnique({
                where: { email: adminEmailNormalized },
            });
            if (existingUser)
                return res
                    .status(400)
                    .json({ message: "An account with this admin email already exists" });
            const hashedPassword = yield bcryptjs_1.default.hash(password, 10);
            const { code, hashed, expiry } = (0, ids_1.generateCode)();
            console.log("req.file:", req.file);
            console.log("req.body keys:", Object.keys(req.body));
            yield prisma_1.default.user.create({
                data: {
                    email: adminEmailNormalized, // admin email is the login email
                    password: hashedPassword,
                    name: adminName,
                    role: userRole,
                    phone: adminPhone,
                    verificationToken: hashed,
                    verificationExpiry: expiry,
                    businessProfile: {
                        create: {
                            companyName,
                            companyEmail,
                            companyAddress,
                            companyPhone,
                            adminName,
                            adminEmail,
                            department,
                            adminPhone,
                            scheduleType: scheduleType || "others",
                            cacNumber: cacNumber || null,
                            logoUrl: req.file
                                ? req.file.path // Cloudinary URL from multer
                                : null,
                        },
                    },
                },
            });
            try {
                yield (0, email_service_1.sendVerificationEmail)(adminEmailNormalized, code);
            }
            catch (emailError) {
                console.error("Verification email failed to send:", emailError);
            }
            return res.status(201).json({
                message: "Business registered successfully. Check your admin email for the verification code.",
                email: adminEmail,
            });
        }
        const { email, password, name, phone } = req.body;
        const emailNormalized = email.trim().toLowerCase();
        const existingUser = yield prisma_1.default.user.findUnique({
            where: { email: emailNormalized },
        });
        if (existingUser)
            return res.status(400).json({ message: "User already exists" });
        const hashedPassword = yield bcryptjs_1.default.hash(password, 10);
        const { code, hashed, expiry } = (0, ids_1.generateCode)();
        const createdUser = yield prisma_1.default.user.create({
            data: {
                email: emailNormalized,
                password: hashedPassword,
                name,
                role: userRole,
                phone,
                verificationToken: hashed,
                verificationExpiry: expiry,
            },
        });
        try {
            yield (0, email_service_1.sendVerificationEmail)(emailNormalized, code);
        }
        catch (emailError) {
            console.error("Verification email failed to send:", emailError);
            // User is created, just warn - they can request resend
        }
        try {
            yield (0, email_service_2.sendWelcomeEmail)(emailNormalized, name, "INDIVIDUAL");
            try {
                yield (0, promoMilestones_1.grantNewUserPromo)(createdUser.id, emailNormalized, name);
            }
            catch (e) {
                console.error("New user promo failed:", e);
            }
        }
        catch (e) {
            console.error("Welcome email failed:", e);
        }
        return res.status(201).json({
            message: "Registration successful. Check your email for the verification code.",
            email: emailNormalized,
        });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.register = register;
const login = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c;
    try {
        const { email, password, appType } = req.body;
        const normalizedEmail = email.trim().toLowerCase();
        const user = yield prisma_1.default.user.findUnique({
            where: { email: normalizedEmail },
            include: {
                businessProfile: true,
                driverProfile: true,
            },
        });
        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }
        if (!user.isActive) {
            return res.status(403).json({
                message: "Account is deactivated. Contact support to reactivate.",
            });
        }
        if (!user.isVerified)
            return res
                .status(403)
                .json({ message: "Please verify your email first." });
        if (appType === "driver-app" && user.role !== "DRIVER") {
            return res.status(403).json({
                message: "This account is not a driver account. Please use the correct app.",
            });
        }
        if (appType === "user-app" && user.role === "DRIVER") {
            return res.status(403).json({
                message: "Driver accounts must use the Driver app to sign in.",
            });
        }
        if (!user.password ||
            user.authProvider === "google" ||
            user.authProvider === "apple") {
            return res.status(403).json({
                message: `This account was created with ${user.authProvider === "google" ? "Google" : "Apple"} sign-in. Please use that method instead.`,
            });
        }
        const isMatch = yield bcryptjs_1.default.compare(password, user.password);
        if (!isMatch) {
            return res.status(400).json({ message: "Invalid credentials" });
        }
        const token = (0, jwt_1.signAuthToken)({ id: user.id, role: user.role }, "1d");
        res.json({
            token,
            user: {
                id: user.id,
                email: user.email,
                phone: user.phone,
                name: user.name,
                role: user.role,
                avatarUrl: (_a = user.avatarUrl) !== null && _a !== void 0 ? _a : null,
                isActive: user.isActive,
                isVerified: user.isVerified,
                businessProfile: user.businessProfile
                    ? { logoUrl: (_b = user.businessProfile.logoUrl) !== null && _b !== void 0 ? _b : null }
                    : null,
                driverProfile: (_c = user.driverProfile) !== null && _c !== void 0 ? _c : null,
            },
        });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.login = login;
const verifyEmail = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { email, code } = req.body;
        const normalizedEmail = email.trim().toLowerCase();
        const hashed = crypto_1.default.createHash("sha256").update(code).digest("hex");
        const user = yield prisma_1.default.user.findFirst({
            where: {
                email: normalizedEmail,
                verificationToken: hashed,
                verificationExpiry: { gt: new Date() },
            },
        });
        if (!user)
            return res.status(400).json({ message: "Invalid or expired code." });
        yield prisma_1.default.user.update({
            where: { id: user.id },
            data: {
                isVerified: true,
                verificationToken: null,
                verificationExpiry: null,
            },
        });
        res.json({ message: "Email verified successfully." });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.verifyEmail = verifyEmail;
const forgotPassword = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { email } = req.body;
        const user = yield prisma_1.default.user.findUnique({ where: { email } });
        if (!user)
            return res.json({
                message: "If that email exists, a reset code was sent.",
            });
        const { code, hashed, expiry } = (0, ids_1.generateCode)();
        yield prisma_1.default.user.update({
            where: { id: user.id },
            data: { resetToken: hashed, resetTokenExpiry: expiry },
        });
        yield (0, email_service_1.sendPasswordResetEmail)(email, code);
        res.json({ message: "If that email exists, a reset code was sent." });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.forgotPassword = forgotPassword;
const resetPassword = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { email, code, newPassword } = req.body;
        const hashed = crypto_1.default.createHash("sha256").update(code).digest("hex");
        const normalizedEmail = email.trim().toLowerCase();
        const passwordCheck = (0, password_validator_1.validatePassword)(newPassword);
        if (!passwordCheck.valid) {
            return res.status(400).json({
                message: "Password does not meet requirements",
                errors: passwordCheck.errors,
            });
        }
        const user = yield prisma_1.default.user.findFirst({
            where: {
                email: normalizedEmail,
                resetToken: hashed,
                resetTokenExpiry: { gt: new Date() },
            },
        });
        if (!user)
            return res.status(400).json({ message: "Invalid or expired code." });
        const hashedPassword = yield bcryptjs_1.default.hash(newPassword, 10);
        yield prisma_1.default.user.update({
            where: { id: user.id },
            data: {
                password: hashedPassword,
                resetToken: null,
                resetTokenExpiry: null,
            },
        });
        res.json({ message: "Password reset successfully." });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.resetPassword = resetPassword;
const resendVerification = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { email } = req.body;
        const normalizedEmail = email.trim().toLowerCase();
        const user = yield prisma_1.default.user.findUnique({
            where: { email: normalizedEmail },
        });
        // Silent success to prevent email enumeration
        if (!user || user.isVerified) {
            return res.json({
                message: "If that email exists and is unverified, a code was sent.",
            });
        }
        const { code, hashed, expiry } = (0, ids_1.generateCode)();
        yield prisma_1.default.user.update({
            where: { id: user.id },
            data: { verificationToken: hashed, verificationExpiry: expiry },
        });
        yield (0, email_service_1.sendVerificationEmail)(normalizedEmail, code);
        res.json({ message: "Verification code resent." });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.resendVerification = resendVerification;
function verifyGoogleToken(idToken) {
    return __awaiter(this, void 0, void 0, function* () {
        for (const clientId of ALLOWED_GOOGLE_CLIENT_IDS) {
            try {
                const client = new google_auth_library_1.OAuth2Client(clientId);
                const ticket = yield client.verifyIdToken({
                    idToken,
                    audience: clientId,
                });
                return ticket.getPayload();
            }
            catch (_a) {
                continue;
            }
        }
        return null;
    });
}
const googleAuth = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    try {
        const { idToken, role: explicitRole, appType, mode = "signin" } = req.body;
        const payload = yield verifyGoogleToken(idToken);
        if (!(payload === null || payload === void 0 ? void 0 : payload.email))
            return res.status(400).json({ message: "Invalid Google token" });
        const { email, name } = payload;
        let user = yield prisma_1.default.user.findUnique({
            where: { email },
            include: { driverProfile: true, businessProfile: true },
        });
        if (user) {
            if (user.authProvider === "email" || user.authProvider === "hybrid") {
                return res.status(403).json({
                    message: "This account uses email and password sign-in. Please sign in with your email instead.",
                });
            }
            // Existing user - enforce role gate
            if (appType === "driver-app" && user.role !== "DRIVER") {
                return res
                    .status(403)
                    .json({ message: "This account is not a driver account." });
            }
            if (appType === "user-app" && user.role === "DRIVER") {
                return res
                    .status(403)
                    .json({ message: "Driver accounts must use the Driver app." });
            }
            if (!user.isActive) {
                return res.status(403).json({
                    message: "Account is deactivated. Contact support to reactivate.",
                });
            }
            if (!user.isVerified) {
                return res.status(403).json({
                    message: "Account is not Verified. Please check email for verification code.",
                });
            }
        }
        else {
            if (mode === "signin") {
                // Sign-in page: reject unknown users entirely
                return res.status(404).json({
                    message: "No account found with this Google account. Please register first.",
                });
            }
            // Register mode: create with explicit role
            const role = (0, jwt_1.toSelfSignupRole)(explicitRole, appType === "driver-app" ? "DRIVER" : "INDIVIDUAL");
            user = yield prisma_1.default.user.create({
                data: Object.assign({ email, name: name !== null && name !== void 0 ? name : email, password: null, authProvider: "google", role, isVerified: true, avatarUrl: null }, (role === "DRIVER" && {
                    driverProfile: { create: { licenseStatus: "PENDING" } },
                })),
                include: { driverProfile: true, businessProfile: true },
            });
            try {
                yield (0, email_service_2.sendWelcomeEmail)(email, user.name, role);
            }
            catch (_c) { }
        }
        const token = (0, jwt_1.signAuthToken)({ id: user.id, role: user.role }, "1d");
        // Flags the frontend on what additional steps are needed
        const needsLicenseUpload = user.role === "DRIVER" && !((_a = user.driverProfile) === null || _a === void 0 ? void 0 : _a.licenseImageUrl);
        const needsBusinessProfile = user.role === "BUSINESS" && !user.businessProfile;
        res.json({
            token,
            needsProfileCompletion: needsLicenseUpload || needsBusinessProfile,
            needsLicenseUpload,
            needsBusinessProfile,
            user: {
                id: user.id,
                email: user.email,
                phone: user.phone,
                name: user.name,
                role: user.role,
                avatarUrl: user.avatarUrl,
                isActive: user.isActive,
                isVerified: user.isVerified,
                businessProfile: user.businessProfile
                    ? { logoUrl: user.businessProfile.logoUrl }
                    : null,
                driverProfile: (_b = user.driverProfile) !== null && _b !== void 0 ? _b : null,
            },
        });
    }
    catch (error) {
        console.error("Google auth error:", error);
        res.status(500).json({ message: "Google authentication failed", error });
    }
});
exports.googleAuth = googleAuth;
const appleAuth = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b, _c, _d, _e;
    try {
        const { identityToken, fullName, appType, role: explicitRole, mode = "signin", } = req.body;
        if (!identityToken)
            return res.status(400).json({ message: "Missing identity token" });
        // Verify signature, issuer, audience and expiry against Apple's public keys.
        let decoded;
        try {
            decoded = yield (0, appleAuth_1.verifyAppleIdentityToken)(identityToken);
        }
        catch (_f) {
            return res.status(401).json({ message: "Invalid Apple token" });
        }
        // Apple may hide real email after first sign-in - fall back to sub-based placeholder
        const email = (_a = decoded.email) !== null && _a !== void 0 ? _a : `apple_${decoded.sub}@privaterelay.appleid.com`;
        const givenName = (_b = fullName === null || fullName === void 0 ? void 0 : fullName.givenName) !== null && _b !== void 0 ? _b : "";
        const familyName = (_c = fullName === null || fullName === void 0 ? void 0 : fullName.familyName) !== null && _c !== void 0 ? _c : "";
        const resolvedName = [givenName, familyName].filter(Boolean).join(" ") || email.split("@")[0];
        let user = yield prisma_1.default.user.findUnique({
            where: { email },
            include: { driverProfile: true, businessProfile: true },
        });
        if (user) {
            if (user.authProvider === "email" || user.authProvider === "hybrid") {
                return res.status(403).json({
                    message: "This account uses email and password sign-in. Please sign in with your email instead.",
                });
            }
            if (appType === "driver-app" && user.role !== "DRIVER") {
                return res
                    .status(403)
                    .json({ message: "This account is not a driver account." });
            }
            if (appType === "user-app" && user.role === "DRIVER") {
                return res
                    .status(403)
                    .json({ message: "Driver accounts must use the Driver app." });
            }
            if (!user.isActive) {
                return res.status(403).json({
                    message: "Account is deactivated. Contact support to reactivate.",
                });
            }
            if (!user.isVerified) {
                return res.status(403).json({
                    message: "Account is not Verified. Please check email for verification code.",
                });
            }
        }
        else {
            if (mode === "signin") {
                return res.status(404).json({
                    message: "No account found with this Apple account. Please register first.",
                });
            }
            const role = (0, jwt_1.toSelfSignupRole)(explicitRole, appType === "driver-app" ? "DRIVER" : "INDIVIDUAL");
            user = yield prisma_1.default.user.create({
                data: Object.assign({ email, name: resolvedName, password: null, authProvider: "apple", role, isVerified: true }, (role === "DRIVER" && {
                    driverProfile: { create: { licenseStatus: "PENDING" } },
                })),
                include: { driverProfile: true, businessProfile: true },
            });
            try {
                yield (0, email_service_2.sendWelcomeEmail)(email, resolvedName, role);
            }
            catch (_g) { }
        }
        const token = (0, jwt_1.signAuthToken)({ id: user.id, role: user.role }, "1d");
        const needsLicenseUpload = user.role === "DRIVER" && !((_d = user.driverProfile) === null || _d === void 0 ? void 0 : _d.licenseImageUrl);
        const needsBusinessProfile = user.role === "BUSINESS" && !user.businessProfile;
        res.json({
            token,
            needsProfileCompletion: needsLicenseUpload || needsBusinessProfile,
            needsLicenseUpload,
            needsBusinessProfile,
            user: {
                id: user.id,
                email: user.email,
                phone: user.phone,
                name: user.name,
                role: user.role,
                avatarUrl: user.avatarUrl,
                isActive: user.isActive,
                isVerified: user.isVerified,
                businessProfile: user.businessProfile
                    ? { logoUrl: user.businessProfile.logoUrl }
                    : null,
                driverProfile: (_e = user.driverProfile) !== null && _e !== void 0 ? _e : null,
            },
        });
    }
    catch (error) {
        console.error("Apple auth error:", error);
        res.status(500).json({ message: "Apple authentication failed", error });
    }
});
exports.appleAuth = appleAuth;
const completeBusiness = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    try {
        const { companyName, companyEmail, companyAddress, companyPhone, department, adminPhone, scheduleType, cacNumber, } = req.body;
        // Check they don't already have a business profile
        const existing = yield prisma_1.default.businessProfile.findUnique({
            where: { userId: req.user.id },
        });
        if (existing) {
            return res
                .status(400)
                .json({ message: "Business profile already exists" });
        }
        const authUser = yield prisma_1.default.user.findUnique({
            where: { id: req.user.id },
            select: { name: true, email: true },
        });
        if (!authUser)
            return res.status(404).json({ message: "User not found" });
        yield prisma_1.default.user.update({
            where: { id: req.user.id },
            data: {
                role: "BUSINESS",
                phone: adminPhone,
                businessProfile: {
                    create: {
                        companyName,
                        companyEmail,
                        companyAddress,
                        companyPhone,
                        adminName: authUser.name,
                        adminEmail: authUser.email,
                        department: department !== null && department !== void 0 ? department : "",
                        adminPhone,
                        scheduleType: scheduleType || "others",
                        cacNumber: cacNumber || null,
                        logoUrl: (_b = (_a = req.file) === null || _a === void 0 ? void 0 : _a.path) !== null && _b !== void 0 ? _b : null,
                    },
                },
            },
        });
        res.json({ message: "Business profile completed" });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.completeBusiness = completeBusiness;
const completeDriverProfile = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    try {
        const { licenseNumber } = req.body;
        const licenseImageUrl = (_b = (_a = req.file) === null || _a === void 0 ? void 0 : _a.path) !== null && _b !== void 0 ? _b : null;
        if (!licenseImageUrl) {
            return res.status(400).json({ message: "License image is required" });
        }
        yield prisma_1.default.driverProfile.upsert({
            where: { userId: req.user.id },
            update: {
                licenseNumber: licenseNumber !== null && licenseNumber !== void 0 ? licenseNumber : null,
                licenseImageUrl,
                licenseStatus: "PENDING",
            },
            create: {
                userId: req.user.id,
                licenseNumber: licenseNumber !== null && licenseNumber !== void 0 ? licenseNumber : null,
                licenseImageUrl,
                licenseStatus: "PENDING",
            },
        });
        // Ensure role is DRIVER
        yield prisma_1.default.user.update({
            where: { id: req.user.id },
            data: { role: "DRIVER" },
        });
        res.json({
            message: "Driver profile submitted. Pending admin verification.",
        });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.completeDriverProfile = completeDriverProfile;
const verifyResetCode = (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const { email, code } = req.body;
        if (!email || !code) {
            return res.status(400).json({ message: "Email and code are required." });
        }
        const normalizedEmail = email.trim().toLowerCase();
        const hashed = crypto_1.default.createHash("sha256").update(code).digest("hex");
        const user = yield prisma_1.default.user.findFirst({
            where: {
                email: normalizedEmail,
                resetToken: hashed,
                resetTokenExpiry: { gt: new Date() },
            },
        });
        if (!user) {
            return res.status(400).json({ message: "Invalid or expired code." });
        }
        // Valid - don't consume it yet, resetPassword still needs it
        res.json({ message: "Code verified." });
    }
    catch (error) {
        res.status(500).json({ message: "Server error", error });
    }
});
exports.verifyResetCode = verifyResetCode;
