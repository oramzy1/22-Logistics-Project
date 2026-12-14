"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const user_controller_1 = require("../controllers/user.controller");
const auth_middleware_1 = require("../middlewares/auth.middleware");
const upload_1 = require("../lib/upload");
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticate);
router.get('/me', user_controller_1.getMe);
router.patch('/profile', user_controller_1.updateProfile);
router.patch('/email', user_controller_1.updateEmail);
router.patch('/password', user_controller_1.changePassword);
router.post('/avatar', (req, res, next) => {
    upload_1.upload.single('avatar')(req, res, (err) => {
        if (err && !req.file) {
            console.error('Upload middleware error:', err);
            return res.status(400).json({ message: err.message, details: err.toString() });
        }
        if (err)
            console.warn('Non-fatal upload warning:', err.message);
        next();
    });
}, user_controller_1.uploadAvatar);
// router.post('/request-password-setup-otp', requestPasswordSetupOtp);
// router.post('/setup-password', setupPassword)
router.post('/request-email-change', user_controller_1.requestEmailChange);
router.patch("/switch-to-business", user_controller_1.switchToBusiness);
router.patch("/switch-to-individual", user_controller_1.switchToIndividual);
router.get('/:id/rating-stats', auth_middleware_1.authenticate, user_controller_1.getDriverRatingStats);
router.post('/confirm-email-change', user_controller_1.confirmEmailChange);
router.post('/request-action-otp', user_controller_1.requestActionOtp);
router.post('/verify-action-otp', user_controller_1.verifyActionOtp); // can be used for both email change and password setup verification
router.post('/push-token', user_controller_1.savePushToken);
router.patch('/deactivate', user_controller_1.deactivateAccount);
router.delete('/delete', user_controller_1.deleteAccount);
exports.default = router;
