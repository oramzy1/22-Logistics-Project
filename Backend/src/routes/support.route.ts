// import { Router } from 'express';
// import { authenticate } from '../middlewares/auth.middleware';
// import { upload } from '../lib/upload';
// import { submitSupportRequest } from '../controllers/support.controller';

// const router = Router();

// router.use(authenticate); 
// router.post('/request', upload.single('screenshot'), submitSupportRequest);

// export default router;




import { Router } from 'express';
import { authenticate, requireAdmin, requirePermission, requirePermissionIfAdmin } from '../middlewares/auth.middleware';
import { upload } from '../lib/upload';
import {
  createTicket, sendMessage, getTickets,
  getTicketById, updateTicket, getTicketStats,
} from '../controllers/support.controller';

const router = Router();

router.use(authenticate);
// Admins need the Support area; customers and drivers are unaffected.
router.use(requirePermissionIfAdmin('support'));

// User routes
router.post('/tickets', upload.single('screenshot'), createTicket);
router.get('/tickets', getTickets);
router.get('/tickets/:ticketId', getTicketById);
router.post('/tickets/:ticketId/messages', authenticate, sendMessage);

// Admin only
router.get('/stats', authenticate, requireAdmin, requirePermission('support'), getTicketStats);
router.patch('/tickets/:ticketId', authenticate, requireAdmin, requirePermission('support'), updateTicket);

export default router;