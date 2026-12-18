import { Router } from "express";
import {
  confirmTotp, disableBiometric, disableMethod, enableBiometric, enableEmail, getSecuritySettings,
  regenerateRecoveryCodes, removeDevice, sendSettingsCode, setVerifyEvery, startTotp,
} from "../controllers/security.controller";
import { authenticate, authorize } from "../middlewares/auth.middleware";
import { securityCodeLimiter, securitySendLimiter } from "../middlewares/rateLimiter";

const router = Router();

// App accounts only: the admin dashboard has its own sign-in, without 2FA.
router.use(authenticate, authorize(["INDIVIDUAL", "BUSINESS", "DRIVER"]));

router.get("/", getSecuritySettings);
router.post("/code", securitySendLimiter, sendSettingsCode);
router.post("/email/enable", securityCodeLimiter, enableEmail);
router.post("/totp/start", securityCodeLimiter, startTotp);
router.post("/totp/confirm", securityCodeLimiter, confirmTotp);
router.post("/disable", securityCodeLimiter, disableMethod);
router.post("/recovery-codes", securityCodeLimiter, regenerateRecoveryCodes);
router.patch("/verify-every", setVerifyEvery);
router.post("/biometric/enable", securityCodeLimiter, enableBiometric);
router.post("/biometric/disable", disableBiometric);
router.delete("/devices/:id", removeDevice);

export default router;
