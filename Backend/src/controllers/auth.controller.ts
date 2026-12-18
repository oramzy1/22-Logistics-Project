import { Role } from "@prisma/client";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import { generateCode } from "../lib/ids";
import { Request, Response } from "express";
import { signAuthToken, toSelfSignupRole } from "../lib/jwt";
import { verifyAppleIdentityToken } from "../lib/appleAuth";
import {
  sendPasswordResetEmail,
  sendVerificationEmail,
} from "../lib/email.service";
import prisma from "../lib/prisma";
import { isBusinessProfileComplete, staffCantOwnMessage, staffMembershipOf } from "../lib/business";
import { sendWelcomeEmail } from "../lib/email.service";
import { OAuth2Client } from "google-auth-library";
import { AuthRequest } from "../middlewares/auth.middleware";
import { validatePassword } from "../lib/password.validator";
import { grantNewUserPromo } from "../lib/promoMilestones";

const ALLOWED_GOOGLE_CLIENT_IDS = [
  process.env.GOOGLE_CLIENT_ID_USER_APP,
  process.env.GOOGLE_CLIENT_ID_DRIVER_APP,
].filter(Boolean) as string[];


export const register = async (
  req: Request & { file?: Express.Multer.File },
  res: Response,
) => {
  try {
    const { role } = req.body;
    // ADMIN can never be self-assigned at registration.
    const userRole: Role = toSelfSignupRole(role, "INDIVIDUAL");

    if (userRole === "BUSINESS") {
      const {
        password,
        // Company Info
        companyName,
        companyEmail,
        companyAddress,
        companyPhone,
        // Admin Details
        adminName,
        adminEmail,
        department,
        adminPhone,
        scheduleType,
        // Business Setup
        cacNumber,
      } = req.body;
      const adminEmailNormalized = adminEmail.trim().toLowerCase();
      const passwordCheck = validatePassword(password);
      if (!passwordCheck.valid) {
        return res.status(400).json({
          message: "Password does not meet requirements",
          errors: passwordCheck.errors,
        });
      }

      // adminEmail is the login identity for business accounts
      const existingUser = await prisma.user.findUnique({
        where: { email: adminEmailNormalized },
      });
      if (existingUser)
        return res
          .status(400)
          .json({ message: "An account with this admin email already exists" });

      const hashedPassword = await bcrypt.hash(password, 10);
      const { code, hashed, expiry } = generateCode();

      console.log("req.file:", req.file);
      console.log("req.body keys:", Object.keys(req.body));

      await prisma.user.create({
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
        await sendVerificationEmail(adminEmailNormalized, code);
      } catch (emailError) {
        console.error("Verification email failed to send:", emailError);
      }
      return res.status(201).json({
        message:
          "Business registered successfully. Check your admin email for the verification code.",
        email: adminEmail,
      });
    }

    const { email, password, name, phone } = req.body;

    const emailNormalized = email.trim().toLowerCase();

    const existingUser = await prisma.user.findUnique({
      where: { email: emailNormalized },
    });
    if (existingUser)
      return res.status(400).json({ message: "User already exists" });

    const hashedPassword = await bcrypt.hash(password, 10);
    const { code, hashed, expiry } = generateCode();

    const createdUser = await prisma.user.create({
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
      await sendVerificationEmail(emailNormalized, code);
    } catch (emailError) {
      console.error("Verification email failed to send:", emailError);
      // User is created, just warn - they can request resend
    }
    try {
      await sendWelcomeEmail(emailNormalized, name, "INDIVIDUAL");
      try {
        await grantNewUserPromo(createdUser.id, emailNormalized, name);
      } catch (e) {
        console.error("New user promo failed:", e);
      }
    } catch (e) {
      console.error("Welcome email failed:", e);
    }
    return res.status(201).json({
      message:
        "Registration successful. Check your email for the verification code.",
      email: emailNormalized,
    });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const login = async (req: Request, res: Response) => {
  try {
    const { email, password, appType } = req.body;
    const normalizedEmail = email.trim().toLowerCase();

    const user = await prisma.user.findUnique({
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
        message:
          "This account is not a driver account. Please use the correct app.",
      });
    }

    if (appType === "user-app" && user.role === "DRIVER") {
      return res.status(403).json({
        message: "Driver accounts must use the Driver app to sign in.",
      });
    }

    if (
      !user.password ||
      user.authProvider === "google" ||
      user.authProvider === "apple"
    ) {
      return res.status(403).json({
        message: `This account was created with ${user.authProvider === "google" ? "Google" : "Apple"} sign-in. Please use that method instead.`,
      });
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: "Invalid credentials" });
    }

    const token = signAuthToken({ id: user.id, role: user.role }, "1d");

    res.json({
      token,
      user: {
        id: user.id,
        email: user.email,
        phone: user.phone,
        name: user.name,
        role: user.role,
        avatarUrl: user.avatarUrl ?? null,
        isActive: user.isActive,
        isVerified: user.isVerified,
        businessProfile: user.businessProfile
          ? { logoUrl: user.businessProfile.logoUrl ?? null }
          : null,
        driverProfile: user.driverProfile ?? null,
      },
    });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const verifyEmail = async (req: Request, res: Response) => {
  try {
    const { email, code } = req.body;
    const normalizedEmail = email.trim().toLowerCase();

    const hashed = crypto.createHash("sha256").update(code).digest("hex");


    const user = await prisma.user.findFirst({
      where: {
        email: normalizedEmail,
        verificationToken: hashed,
        verificationExpiry: { gt: new Date() },
      },
    });

    if (!user)
      return res.status(400).json({ message: "Invalid or expired code." });

    await prisma.user.update({
      where: { id: user.id },
      data: {
        isVerified: true,
        verificationToken: null,
        verificationExpiry: null,
      },
    });

    res.json({ message: "Email verified successfully." });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const forgotPassword = async (req: Request, res: Response) => {
  try {
    const { email } = req.body;
    const user = await prisma.user.findUnique({ where: { email } });
    if (!user)
      return res.json({
        message: "If that email exists, a reset code was sent.",
      });

    const { code, hashed, expiry } = generateCode();
    await prisma.user.update({
      where: { id: user.id },
      data: { resetToken: hashed, resetTokenExpiry: expiry },
    });

    await sendPasswordResetEmail(email, code);
    res.json({ message: "If that email exists, a reset code was sent." });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const resetPassword = async (req: Request, res: Response) => {
  try {
    const { email, code, newPassword } = req.body;
    const hashed = crypto.createHash("sha256").update(code).digest("hex");
    const normalizedEmail = email.trim().toLowerCase();
    const passwordCheck = validatePassword(newPassword);
    if (!passwordCheck.valid) {
      return res.status(400).json({
        message: "Password does not meet requirements",
        errors: passwordCheck.errors,
      });
    }

    const user = await prisma.user.findFirst({
      where: {
        email: normalizedEmail,
        resetToken: hashed,
        resetTokenExpiry: { gt: new Date() },
      },
    });

    if (!user)
      return res.status(400).json({ message: "Invalid or expired code." });

    const hashedPassword = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({
      where: { id: user.id },
      data: {
        password: hashedPassword,
        resetToken: null,
        resetTokenExpiry: null,
      },
    });

    res.json({ message: "Password reset successfully." });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const resendVerification = async (req: Request, res: Response) => {
  try {
    const { email } = req.body;
    const normalizedEmail = email.trim().toLowerCase();

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    // Silent success to prevent email enumeration
    if (!user || user.isVerified) {
      return res.json({
        message: "If that email exists and is unverified, a code was sent.",
      });
    }

    const { code, hashed, expiry } = generateCode();
    await prisma.user.update({
      where: { id: user.id },
      data: { verificationToken: hashed, verificationExpiry: expiry },
    });

    await sendVerificationEmail(normalizedEmail, code);
    res.json({ message: "Verification code resent." });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

async function verifyGoogleToken(idToken: string) {
  for (const clientId of ALLOWED_GOOGLE_CLIENT_IDS) {
    try {
      const client = new OAuth2Client(clientId);
      const ticket = await client.verifyIdToken({
        idToken,
        audience: clientId,
      });
      return ticket.getPayload();
    } catch {
      continue;
    }
  }
  return null;
}

export const googleAuth = async (req: Request, res: Response) => {
  try {
    const { idToken, role: explicitRole, appType, mode = "signin" } = req.body;

    const payload = await verifyGoogleToken(idToken);
    if (!payload?.email)
      return res.status(400).json({ message: "Invalid Google token" });

    const { email, name } = payload;

    let user = await prisma.user.findUnique({
      where: { email },
      include: { driverProfile: true, businessProfile: true },
    });

    if (user) {
      if (user.authProvider === "email" || user.authProvider === "hybrid") {
        return res.status(403).json({
          message:
            "This account uses email and password sign-in. Please sign in with your email instead.",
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
          message:
            "Your account is not verified. Please check your email for the verification code.",
        });
      }
    } else {
      if (mode === "signin") {
        // Sign-in page: reject unknown users entirely
        return res.status(404).json({
          message:
            "No account found with this Google account. Please register first.",
        });
      }

      // Register mode: create with explicit role
      const role: Role =
        toSelfSignupRole(
          explicitRole,
          appType === "driver-app" ? "DRIVER" : "INDIVIDUAL",
        );

      user = await prisma.user.create({
        data: {
          email,
          name: name ?? email,
          password: null,
          authProvider: "google",
          role,
          isVerified: true,
          avatarUrl: null,
          ...(role === "DRIVER" && {
            driverProfile: { create: { licenseStatus: "PENDING" } },
          }),
        },
        include: { driverProfile: true, businessProfile: true },
      });
      try {
        await sendWelcomeEmail(email, user.name, role);
      } catch {}
    }

    const token = signAuthToken({ id: user.id, role: user.role }, "1d");

    // Flags the frontend on what additional steps are needed
    const needsLicenseUpload =
      user.role === "DRIVER" && !user.driverProfile?.licenseImageUrl;
    const needsBusinessProfile =
      user.role === "BUSINESS" && !user.businessProfile;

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
        driverProfile: user.driverProfile ?? null,
      },
    });
  } catch (error) {
    console.error("Google auth error:", error);
    res.status(500).json({ message: "Google authentication failed", error });
  }
};

export const appleAuth = async (req: Request, res: Response) => {
  try {
    const {
      identityToken,
      fullName,
      appType,
      role: explicitRole,
      mode = "signin",
    } = req.body;

    if (!identityToken)
      return res.status(400).json({ message: "Missing identity token" });

    // Verify signature, issuer, audience and expiry against Apple's public keys.
    let decoded: { sub: string; email?: string };
    try {
      decoded = await verifyAppleIdentityToken(identityToken);
    } catch {
      return res.status(401).json({ message: "Invalid Apple token" });
    }

    // Apple may hide real email after first sign-in - fall back to sub-based placeholder
    const email: string =
      decoded.email ?? `apple_${decoded.sub}@privaterelay.appleid.com`;
    const givenName = fullName?.givenName ?? "";
    const familyName = fullName?.familyName ?? "";
    const resolvedName =
      [givenName, familyName].filter(Boolean).join(" ") || email.split("@")[0];

    let user = await prisma.user.findUnique({
      where: { email },
      include: { driverProfile: true, businessProfile: true },
    });

    if (user) {
      if (user.authProvider === "email" || user.authProvider === "hybrid") {
        return res.status(403).json({
          message:
            "This account uses email and password sign-in. Please sign in with your email instead.",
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
          message:
            "Your account is not verified. Please check your email for the verification code.",
        });
      }
    } else {
      if (mode === "signin") {
        return res.status(404).json({
          message:
            "No account found with this Apple account. Please register first.",
        });
      }

      const role: Role =
        toSelfSignupRole(
          explicitRole,
          appType === "driver-app" ? "DRIVER" : "INDIVIDUAL",
        );

      user = await prisma.user.create({
        data: {
          email,
          name: resolvedName,
          password: null,
          authProvider: "apple",
          role,
          isVerified: true,
          ...(role === "DRIVER" && {
            driverProfile: { create: { licenseStatus: "PENDING" } },
          }),
        },
        include: { driverProfile: true, businessProfile: true },
      });
      try {
        await sendWelcomeEmail(email, resolvedName, role);
      } catch {}
    }

    const token = signAuthToken({ id: user.id, role: user.role }, "1d");

    const needsLicenseUpload =
      user.role === "DRIVER" && !user.driverProfile?.licenseImageUrl;
    const needsBusinessProfile =
      user.role === "BUSINESS" && !user.businessProfile;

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
        driverProfile: user.driverProfile ?? null,
      },
    });
  } catch (error) {
    console.error("Apple auth error:", error);
    res.status(500).json({ message: "Apple authentication failed", error });
  }
};

// Business details. Used at business sign-up and when an Individual switches
// to Business Mode for the first time; the details are kept afterwards.
export const completeBusiness = async (req: AuthRequest, res: Response) => {
  try {
    const text = (v: unknown, max = 200) => (typeof v === "string" ? v.trim().slice(0, max) : "");
    const companyName = text(req.body?.companyName, 120);
    const companyEmail = text(req.body?.companyEmail, 160).toLowerCase();
    const companyAddress = text(req.body?.companyAddress, 300);
    const companyPhone = text(req.body?.companyPhone, 30);
    const department = text(req.body?.department, 60);
    const adminPhone = text(req.body?.adminPhone, 30);
    const scheduleType = req.body?.scheduleType === "self" ? "self" : "others";
    const cacNumber = text(req.body?.cacNumber, 40);

    if (!companyName || !companyEmail || !companyAddress || !companyPhone)
      return res.status(400).json({ message: "Company name, email, address and phone are required." });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(companyEmail))
      return res.status(400).json({ message: "Enter a valid company email." });

    const authUser = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { name: true, email: true, role: true, phone: true, businessProfile: true },
    });
    if (!authUser) return res.status(404).json({ message: "User not found" });
    if (authUser.role !== "INDIVIDUAL" && authUser.role !== "BUSINESS")
      return res.status(403).json({ message: "Only customer accounts can have a business profile." });

    const membership = await staffMembershipOf(req.user!.id);
    if (membership) return res.status(409).json({ message: staffCantOwnMessage(membership.business.companyName) });

    const existing = authUser.businessProfile;
    if (isBusinessProfileComplete(existing))
      return res.status(409).json({ message: "Business details are already on file. Switch to Business Mode from your account." });

    const details = {
      companyName,
      companyEmail,
      companyAddress,
      companyPhone,
      adminName: authUser.name,
      adminEmail: authUser.email,
      department,
      adminPhone: adminPhone || authUser.phone || "",
      scheduleType,
      cacNumber: cacNumber || null,
      ...(req.file?.path ? { logoUrl: req.file.path } : {}),
    };

    await prisma.user.update({
      where: { id: req.user!.id },
      data: {
        role: "BUSINESS",
        ...(adminPhone ? { phone: adminPhone } : {}),
        // Older quick-switch accounts have a placeholder profile: complete it.
        businessProfile: existing
          ? { update: details }
          : { create: { ...details, logoUrl: req.file?.path ?? null } },
      },
    });

    res.json({ message: "Business profile completed" });
  } catch (error) {
    console.error("completeBusiness error:", error instanceof Error ? error.message : error);
    res.status(500).json({ message: "Server error" });
  }
};

export const completeDriverProfile = async (
  req: AuthRequest,
  res: Response,
) => {
  try {
    const { licenseNumber } = req.body;
    const licenseImageUrl = req.file?.path ?? null;

    if (!licenseImageUrl) {
      return res.status(400).json({ message: "License image is required" });
    }

    await prisma.driverProfile.upsert({
      where: { userId: req.user!.id },
      update: {
        licenseNumber: licenseNumber ?? null,
        licenseImageUrl,
        licenseStatus: "PENDING",
      },
      create: {
        userId: req.user!.id,
        licenseNumber: licenseNumber ?? null,
        licenseImageUrl,
        licenseStatus: "PENDING",
      },
    });

    // Ensure role is DRIVER
    await prisma.user.update({
      where: { id: req.user!.id },
      data: { role: "DRIVER" },
    });

    res.json({
      message: "Driver profile submitted. Pending admin verification.",
    });
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};

export const verifyResetCode = async (req: Request, res: Response) => {
  try {
    const { email, code } = req.body;
    if (!email || !code) {
      return res.status(400).json({ message: "Email and code are required." });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const hashed = crypto.createHash("sha256").update(code).digest("hex");

    const user = await prisma.user.findFirst({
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
  } catch (error) {
    res.status(500).json({ message: "Server error", error });
  }
};
