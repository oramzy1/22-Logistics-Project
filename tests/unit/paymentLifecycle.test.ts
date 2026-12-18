import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// ── Mocks for every I/O boundary the controllers touch ─────────────────────
const h = vi.hoisted(() => {
  const emit = vi.fn();
  const to = vi.fn(() => ({ emit }));
  const prisma = {
    booking: { updateMany: vi.fn(), findUniqueOrThrow: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    tripUpgrade: { updateMany: vi.fn(), findUniqueOrThrow: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn() },
    tripExtension: { findFirst: vi.fn(), update: vi.fn() },
    user: { findMany: vi.fn() },
  };
  return {
    prisma,
    emit,
    to,
    emitToAdmin: vi.fn(),
    createNotification: vi.fn(),
    notifyAdmins: vi.fn(),
    sendEmail: vi.fn(),
    sendAdminNewBookingEmail: vi.fn(),
    recordPromoUsage: vi.fn(),
  };
});

vi.mock('../../Backend/src/lib/prisma', () => ({ default: h.prisma }));
vi.mock('../../Backend/src/lib/socket', () => ({ getIO: () => ({ to: h.to, emit: h.emit }), emitToAdmin: h.emitToAdmin }));
vi.mock('../../Backend/src/lib/notifications', () => ({ createNotification: h.createNotification, notifyAdmins: h.notifyAdmins }));
vi.mock('../../Backend/src/lib/email.service', () => ({ sendEmail: h.sendEmail, sendAdminNewBookingEmail: h.sendAdminNewBookingEmail }));
vi.mock('../../Backend/src/lib/paystack', () => ({ initializeTransaction: vi.fn(), verifyTransaction: vi.fn() }));
vi.mock('../../Backend/src/controllers/admin.controller', () => ({ recordPromoUsage: h.recordPromoUsage }));
vi.mock('../../Backend/src/lib/promoMilestones', () => ({ checkAndGrantMilestonePromo: vi.fn() }));

import { finalizeBookingPayment } from '../../Backend/src/controllers/booking.controller';
import { finalizeUpgradePayment } from '../../Backend/src/controllers/upgrade.controller';
import { paystackWebhook } from '../../Backend/src/controllers/payment.controller';

const airportBooking = {
  id: 'bk-1',
  customerId: 'cust-1',
  driverId: null,
  trackingId: 'LOG-123456',
  packageType: 'Airport Schedule',
  airportService: 'AIRPORT_ROUND_TRIP',
  multiDayTripType: null,
  duration: '09:00 AM - 12:00 PM',
  pickupAddress: 'GRA Phase 2',
  dropoffAddress: 'Port Harcourt Intl Airport',
  scheduledAt: new Date('2026-12-01T09:00:00Z'),
  totalAmount: 45000,
  rideType: 'INDIVIDUAL',
  addOns: ['Fueling (Included)'],
  fuelAddOnAmount: 5000,
  promoCode: null,
  discountAmount: 0,
  outsidePH: false,
  notes: null,
  customer: { name: 'Ada', email: 'ada@example.test' },
};

const upgradeRow = {
  id: 'up-1',
  bookingId: 'bk-2',
  airportService: 'AIRPORT_DROPOFF',
  fromPackage: '3 Hours',
  originalAmount: 20000,
  upgradeAmount: 15000,
  totalAmount: 35000,
  paymentRef: 'UPG-REF',
  booking: {
    id: 'bk-2',
    customerId: 'cust-2',
    driverId: 'drv-user-1',
    trackingId: 'LOG-654321',
    customer: { name: 'Bayo', email: 'bayo@example.test' },
    driver: { id: 'drv-user-1', name: 'Driver D', email: 'd@example.test' },
  },
};

function mockRes() {
  const res: any = {};
  res.status = vi.fn(() => res);
  res.json = vi.fn(() => res);
  res.sendStatus = vi.fn(() => res);
  return res;
}

beforeEach(() => {
  vi.clearAllMocks();
  h.prisma.user.findMany.mockResolvedValue([{ email: 'admin@example.test' }]);
});

describe('finalizeBookingPayment', () => {
  it('dispatches the full booking (incl. airportService) to the driver pool', async () => {
    h.prisma.booking.updateMany.mockResolvedValue({ count: 1 });
    h.prisma.booking.findUniqueOrThrow.mockResolvedValue(airportBooking);

    const result = await finalizeBookingPayment('bk-1');

    expect(result).toBe(airportBooking);
    expect(h.prisma.booking.updateMany).toHaveBeenCalledWith({
      where: { id: 'bk-1', paymentStatus: 'UNPAID' },
      data: { paymentStatus: 'PAID', status: 'AWAITING_DRIVER' },
    });
    expect(h.to).toHaveBeenCalledWith('drivers:available');
    expect(h.emit).toHaveBeenCalledWith('ride:new_request', {
      booking: expect.objectContaining({ airportService: 'AIRPORT_ROUND_TRIP', duration: '09:00 AM - 12:00 PM' }),
    });
  });

  it('tells admins and the customer exactly which airport service was booked', async () => {
    h.prisma.booking.updateMany.mockResolvedValue({ count: 1 });
    h.prisma.booking.findUniqueOrThrow.mockResolvedValue(airportBooking);

    await finalizeBookingPayment('bk-1');

    expect(h.emitToAdmin).toHaveBeenCalledWith(
      'admin:new_booking',
      expect.objectContaining({ airportService: 'AIRPORT_ROUND_TRIP', service: 'Airport Round Trip' }),
    );
    expect(h.notifyAdmins.mock.calls[0][1]).toContain('Airport Round Trip');
    expect(h.createNotification.mock.calls[0][2]).toContain('Airport Round Trip');
    const emailDetails = h.sendAdminNewBookingEmail.mock.calls[0][9];
    expect(emailDetails).toMatchObject({ airportService: 'AIRPORT_ROUND_TRIP' });
  });

  it('is idempotent: a second call (webhook after verify) has no side effects', async () => {
    h.prisma.booking.updateMany.mockResolvedValue({ count: 0 });

    const result = await finalizeBookingPayment('bk-1');

    expect(result).toBeNull();
    expect(h.emit).not.toHaveBeenCalled();
    expect(h.createNotification).not.toHaveBeenCalled();
    expect(h.sendAdminNewBookingEmail).not.toHaveBeenCalled();
  });

  it('records promo usage when a promo was applied', async () => {
    h.prisma.booking.updateMany.mockResolvedValue({ count: 1 });
    h.prisma.booking.findUniqueOrThrow.mockResolvedValue({ ...airportBooking, promoCode: 'SAVE10', discountAmount: 4500 });

    await finalizeBookingPayment('bk-1');

    expect(h.recordPromoUsage).toHaveBeenCalledWith('SAVE10', 'cust-1', 'bk-1', 4500);
  });
});

describe('finalizeUpgradePayment', () => {
  beforeEach(() => {
    h.prisma.tripUpgrade.updateMany.mockResolvedValue({ count: 1 });
    h.prisma.tripUpgrade.findUniqueOrThrow.mockImplementation(async (args: any) =>
      args.include ? upgradeRow : { ...upgradeRow, booking: undefined, paymentStatus: 'PAID' },
    );
    h.prisma.booking.update.mockImplementation(async ({ data }: any) => ({ id: 'bk-2', ...data }));
  });

  it('writes airportService onto the booking', async () => {
    await finalizeUpgradePayment('up-1');

    expect(h.prisma.booking.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'bk-2' },
        data: { packageType: 'Airport Schedule', airportService: 'AIRPORT_DROPOFF', totalAmount: 35000 },
      }),
    );
  });

  it('notifies the assigned driver with the specific service and pushes the updated booking', async () => {
    await finalizeUpgradePayment('up-1');

    const driverNotif = h.createNotification.mock.calls.find((c) => c[0] === 'drv-user-1');
    expect(driverNotif?.[2]).toContain('Airport Drop-off');
    expect(h.to).toHaveBeenCalledWith('user:drv-user-1');
    expect(h.emit).toHaveBeenCalledWith(
      'booking:updated',
      expect.objectContaining({ airportService: 'AIRPORT_DROPOFF', packageType: 'Airport Schedule' }),
    );
  });

  it('is idempotent', async () => {
    h.prisma.tripUpgrade.updateMany.mockResolvedValue({ count: 0 });
    expect(await finalizeUpgradePayment('up-1')).toBeNull();
    expect(h.prisma.booking.update).not.toHaveBeenCalled();
    expect(h.createNotification).not.toHaveBeenCalled();
  });
});

describe('paystackWebhook', () => {
  const SECRET = 'unit-test-secret';
  const sign = (raw: Buffer) => crypto.createHmac('sha512', SECRET).update(raw).digest('hex');
  const req = (body: object, sig?: string) => {
    const raw = Buffer.from(JSON.stringify(body));
    return { body: raw, headers: { 'x-paystack-signature': sig ?? sign(raw) } } as any;
  };

  beforeEach(() => {
    process.env.PAYSTACK_SECRET_KEY = SECRET;
    h.prisma.booking.findFirst.mockResolvedValue(null);
    h.prisma.tripUpgrade.findFirst.mockResolvedValue(null);
    h.prisma.tripExtension.findFirst.mockResolvedValue(null);
  });

  it('rejects a bad signature with 401', async () => {
    const res = mockRes();
    await paystackWebhook(req({ event: 'charge.success', data: { reference: 'X' } }, 'bad'), res);
    expect(res.status).toHaveBeenCalledWith(401);
  });

  it('booking paid via webhook goes through the same dispatch lifecycle as in-app verify', async () => {
    h.prisma.booking.findFirst.mockResolvedValue({ id: 'bk-1', totalAmount: 45000 });
    h.prisma.booking.updateMany.mockResolvedValue({ count: 1 });
    h.prisma.booking.findUniqueOrThrow.mockResolvedValue(airportBooking);
    const res = mockRes();

    await paystackWebhook(
      req({ event: 'charge.success', data: { reference: '22LOG-REF', status: 'success', amount: 4500000, currency: 'NGN' } }),
      res,
    );

    expect(h.emit).toHaveBeenCalledWith('ride:new_request', expect.anything());
    expect(h.emitToAdmin).toHaveBeenCalledWith('admin:new_booking', expect.anything());
    expect(res.sendStatus).toHaveBeenCalledWith(200);
  });

  it('upgrade paid via webhook stores airportService (previously dropped)', async () => {
    h.prisma.tripUpgrade.findFirst.mockResolvedValue({ id: 'up-1', upgradeAmount: 15000 });
    h.prisma.tripUpgrade.updateMany.mockResolvedValue({ count: 1 });
    h.prisma.tripUpgrade.findUniqueOrThrow.mockImplementation(async (args: any) =>
      args.include ? upgradeRow : { ...upgradeRow, booking: undefined, paymentStatus: 'PAID' },
    );
    h.prisma.booking.update.mockImplementation(async ({ data }: any) => ({ id: 'bk-2', ...data }));
    const res = mockRes();

    await paystackWebhook(
      req({ event: 'charge.success', data: { reference: 'UPG-REF', status: 'success', amount: 1500000, currency: 'NGN' } }),
      res,
    );

    expect(h.prisma.booking.update.mock.calls[0][0].data.airportService).toBe('AIRPORT_DROPOFF');
    expect(res.sendStatus).toHaveBeenCalledWith(200);
  });

  it('does NOT mark a booking paid when Paystack collected less than the total', async () => {
    h.prisma.booking.findFirst.mockResolvedValue({ id: 'bk-1', totalAmount: 45000 });
    const res = mockRes();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    await paystackWebhook(
      req({ event: 'charge.success', data: { reference: '22LOG-REF', status: 'success', amount: 100, currency: 'NGN' } }),
      res,
    );

    expect(h.prisma.booking.updateMany).not.toHaveBeenCalled();
    expect(h.emit).not.toHaveBeenCalledWith('ride:new_request', expect.anything());
    expect(h.notifyAdmins).toHaveBeenCalledWith(
      'Payment Amount Mismatch', expect.stringContaining('bk-1'), 'PAYMENT_MISMATCH', 'bk-1',
    );
    expect(res.sendStatus).toHaveBeenCalledWith(200); // a retry can't fix the amount
    spy.mockRestore();
  });

  it('rejects a payment in the wrong currency', async () => {
    h.prisma.booking.findFirst.mockResolvedValue({ id: 'bk-1', totalAmount: 45000 });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    await paystackWebhook(
      req({ event: 'charge.success', data: { reference: 'R', status: 'success', amount: 4500000, currency: 'USD' } }),
      mockRes(),
    );

    expect(h.prisma.booking.updateMany).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('does not apply an underpaid upgrade, and does not link a non-booking id as bookingId', async () => {
    h.prisma.tripUpgrade.findFirst.mockResolvedValue({ id: 'up-1', upgradeAmount: 15000 });
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    await paystackWebhook(
      req({ event: 'charge.success', data: { reference: 'UPG-REF', status: 'success', amount: 500, currency: 'NGN' } }),
      mockRes(),
    );

    expect(h.prisma.tripUpgrade.updateMany).not.toHaveBeenCalled();
    expect(h.notifyAdmins.mock.calls[0][3]).toBeUndefined();
    spy.mockRestore();
  });

  it('returns 500 so Paystack retries when processing fails', async () => {
    h.prisma.booking.findFirst.mockRejectedValue(new Error('db down'));
    const res = mockRes();
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});

    await paystackWebhook(req({ event: 'charge.success', data: { reference: 'R' } }), res);

    expect(res.sendStatus).toHaveBeenCalledWith(500);
    spy.mockRestore();
  });
});
