"use strict";
// import { Router } from 'express';
// import { authenticate } from '../middlewares/auth.middleware';
// import { upload } from '../lib/upload';
// import { submitSupportRequest } from '../controllers/support.controller';
Object.defineProperty(exports, "__esModule", { value: true });
// const router = Router();
// router.use(authenticate); 
// router.post('/request', upload.single('screenshot'), submitSupportRequest);
// export default router;
const express_1 = require("express");
const auth_middleware_1 = require("../middlewares/auth.middleware");
const upload_1 = require("../lib/upload");
const support_controller_1 = require("../controllers/support.controller");
const router = (0, express_1.Router)();
router.use(auth_middleware_1.authenticate);
// User routes
router.post('/tickets', upload_1.upload.single('screenshot'), support_controller_1.createTicket);
router.get('/tickets', support_controller_1.getTickets);
router.get('/tickets/:ticketId', support_controller_1.getTicketById);
router.post('/tickets/:ticketId/messages', auth_middleware_1.authenticate, support_controller_1.sendMessage);
// Admin only
router.get('/stats', auth_middleware_1.authenticate, auth_middleware_1.requireAdmin, support_controller_1.getTicketStats);
router.patch('/tickets/:ticketId', auth_middleware_1.authenticate, auth_middleware_1.requireAdmin, support_controller_1.updateTicket);
exports.default = router;
