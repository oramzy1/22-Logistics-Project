import { Router } from "express";
import {
  confirmTotp, disableBiometric, disableMethod, enableBiometric, enableEmail, getSecuritySettings,
  regenerateRecoveryCodes, removeDevice, sendSettingsCode, setSessionLength, setVerifyEvery, startTotp,
} from "../controllers/security.controller";
import { authenticate, authorize } from "../middlewares/auth.middleware";
import { securityCodeLimiter, securitySendLimiter } from "../middlewares/rateLimiter";

const router = Router();

// Fingerprint / face sign-in is for the phone apps only, not admins.
router.use(authenticate, authorize(["INDIVIDUAL", "BUSINESS", "DRIVER", "ADMIN"]));

router.get("/", getSecuritySettings);
router.post("/code", securitySendLimiter, sendSettingsCode);
router.post("/email/enable", securityCodeLimiter, enableEmail);
router.post("/totp/start", securityCodeLimiter, startTotp);
router.post("/totp/confirm", securityCodeLimiter, confirmTotp);
router.post("/disable", securityCodeLimiter, disableMethod);
router.post("/recovery-codes", securityCodeLimiter, regenerateRecoveryCodes);
router.patch("/verify-every", setVerifyEvery);
router.patch("/session", setSessionLength);
router.post("/biometric/enable", authorize(["INDIVIDUAL", "BUSINESS", "DRIVER"]), securityCodeLimiter, enableBiometric);
router.post("/biometric/disable", disableBiometric);
router.delete("/devices/:id", removeDevice);

export default router;
