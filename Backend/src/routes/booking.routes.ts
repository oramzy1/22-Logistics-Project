import { Router } from 'express';
import { createBooking, getBookings, getBookingById, cancelBooking, rateDriver, cancelBookingWithReason } from '../controllers/booking.controller';
import {verifyPayment, reinitializePayment, endTrip, getAvailablePromos  } from '../controllers/booking.controller';
import { authenticate, authorize } from '../middlewares/auth.middleware';
import { validatePromoCode } from '../controllers/admin.controller';
import { bookFromWaitlist } from '../controllers/booking.controller';
import { cancelWaitlist, checkAvailability, getFleetPublicConfig, listWaitlist, saveWaitlist } from '../controllers/fleet.controller';
import { getAirports, lookupFlightForBooking, updateBookingFlight } from '../controllers/flight.controller';
import { flightLookupLimiter } from '../middlewares/rateLimiter';

const router = Router();

router.use(authenticate);
router.post('/promo/validate', authorize(['INDIVIDUAL', 'BUSINESS']), validatePromoCode);
router.post('/', authorize(['INDIVIDUAL', 'BUSINESS']), createBooking);

// Fleet: which cars are free, and trips saved while none was (before '/:id').
const customer = authorize(['INDIVIDUAL', 'BUSINESS']);
router.get('/fleet/config', getFleetPublicConfig);
router.post('/fleet/availability', customer, checkAvailability);
router.get('/fleet/waitlist', customer, listWaitlist);
router.post('/fleet/waitlist', customer, saveWaitlist);
router.delete('/fleet/waitlist/:id', customer, cancelWaitlist);
router.post('/fleet/waitlist/:id/book', customer, bookFromWaitlist);
// Airport schedules: airports to choose from, and flight lookups.
router.get('/airports', getAirports);
router.post('/flights/lookup', customer, flightLookupLimiter, lookupFlightForBooking);
router.patch('/:id/flight', customer, updateBookingFlight);
router.get('/', getBookings);
router.get('/promos/available', authenticate, getAvailablePromos);
router.get('/:id', getBookingById);
router.get('/verify/:reference', verifyPayment);
router.post('/:id/reinitialize', authorize(['INDIVIDUAL', 'BUSINESS']), reinitializePayment);
router.patch('/:id/end', authenticate, endTrip);
router.post('/:id/rate-driver', authenticate, rateDriver);
router.post('/:id/cancel', authenticate, cancelBookingWithReason);

export default router;