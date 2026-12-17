import { Router } from "express";
import { authenticate } from "../middlewares/auth.middleware";
import { verifyCodeLimiter } from "../middlewares/rateLimiter";
import {
  acceptInvitation,
  declineInvitation,
  getInvoices,
  getMyBusiness,
  getMyInvitations,
  getReports,
  getScheduleReport,
  getUsage,
  inviteMember,
  joinBusiness,
  leaveBusiness,
  listMembers,
  listSchedules,
  removeMember,
  resendInvite,
  updateMember,
} from "../controllers/business.controller";

const router = Router();
router.use(authenticate);

router.get("/me", getMyBusiness);
router.get("/invitations", getMyInvitations);
router.post("/invitations/:id/accept", acceptInvitation);
router.post("/invitations/:id/decline", declineInvitation);
router.post("/join", verifyCodeLimiter, joinBusiness); // rate-limited against code guessing
router.post("/leave", leaveBusiness);

router.get("/members", listMembers);
router.post("/members", inviteMember);
router.patch("/members/:id", updateMember);
router.delete("/members/:id", removeMember);
router.post("/members/:id/resend", resendInvite);

router.get("/schedules", listSchedules);
router.get("/schedules/:id", getScheduleReport);
router.get("/reports", getReports);
router.get("/usage", getUsage);
router.get("/invoices", getInvoices);

export default router;
