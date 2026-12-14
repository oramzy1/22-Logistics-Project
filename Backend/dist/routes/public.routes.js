"use strict";
// routes/public.routes.ts
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const public_controller_1 = require("../controllers/public.controller");
const router = (0, express_1.Router)();
router.post("/contact", public_controller_1.submitPublicContact);
exports.default = router;
