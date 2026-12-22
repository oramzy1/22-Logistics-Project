import { Router } from 'express';
import { authenticate, authorize, requirePermission } from '../middlewares/auth.middleware';
import { upload } from '../lib/upload';
import {
  registerDriver,
  uploadLicense,
  getDriverProfile,
  setOnlineStatus,
  setAvailability,
  getMyRideRequests,
  respondToRideRequest,
  getDriverTripHistory,
  getActiveTrip,
  startTrip,
  verifyDriverLicense,
  assignDriverToBooking,
  getAvailableDrivers,
  updateDriverProfile,
  endTrip,
  arriveAtPickup,
} from '../controllers/driver.controller';
import { addStop, getTripStops } from '../controllers/stops.controller';
 
const router = Router();

// Public
router.post('/register', upload.single('logo'), registerDriver);

// Driver only
router.use(authenticate);
router.post('/license', authorize(['DRIVER']), upload.single('license'), uploadLicense);
router.get('/profile', authorize(['DRIVER']), getDriverProfile);
router.patch('/profile', authorize(['DRIVER']), updateDriverProfile);
router.patch('/status', authorize(['DRIVER']), setOnlineStatus);
router.patch('/availability', authorize(['DRIVER']), setAvailability);
router.get('/requests', authorize(['DRIVER']), getMyRideRequests);
router.patch('/requests/:requestId/respond', authorize(['DRIVER']), respondToRideRequest);
router.get('/trips/history', authorize(['DRIVER']), getDriverTripHistory);
router.get('/trips/active', authorize(['DRIVER']), getActiveTrip);
router.patch('/trips/:bookingId/arrive', authorize(['DRIVER']), arriveAtPickup);
router.patch('/trips/:bookingId/start', authorize(['DRIVER']), startTrip);
router.patch('/trips/:bookingId/end', authorize(['DRIVER']), endTrip);
router.post('/trips/stops', authorize(['DRIVER']),  addStop);
router.get('/trips/:bookingId/stops', authorize(['DRIVER']), getTripStops);

// Admin only
router.post('/admin/verify-license', authorize(['ADMIN']), requirePermission('drivers'), verifyDriverLicense);
router.post('/admin/assign', authorize(['ADMIN']), requirePermission('drivers', 'bookings'), assignDriverToBooking);
router.get('/admin/available', authorize(['ADMIN']), requirePermission('drivers', 'bookings'), getAvailableDrivers);

export default router;