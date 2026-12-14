import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  prisma: {
    booking: { findUnique: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn(), findUniqueOrThrow: vi.fn() },
    driverProfile: { findUnique: vi.fn(), update: vi.fn() },
  },
  createNotification: vi.fn(),
  emit: vi.fn(),
}));
vi.mock('../../Backend/src/lib/prisma', () => ({ default: h.prisma }));
vi.mock('../../Backend/src/lib/notifications', () => ({ createNotification: h.createNotification, notifyAdmins: vi.fn() }));
vi.mock('../../Backend/src/lib/socket', () => ({
  getIO: () => ({ to: () => ({ emit: h.emit }), emit: h.emit }),
  emitToAdmin: vi.fn(),
}));
vi.mock('../../Backend/src/lib/email.service', () => ({
  sendVerificationEmail: vi.fn(), sendWelcomeEmail: vi.fn(), sendTripCompletionEmail: vi.fn(),
}));
vi.mock('../../Backend/src/lib/promoMilestones', () => ({ checkAndGrantMilestonePromo: vi.fn() }));

import { signAuthToken, toSelfSignupRole, verifyAuthToken } from '../../Backend/src/lib/jwt';
import { verifyAppleIdentityToken } from '../../Backend/src/lib/appleAuth';
import { generateCode, generateOtp, generateTrackingId, isUniqueViolation, randomTrackingId } from '../../Backend/src/lib/ids';
import {
  computeLocationFees,
  OUT_OF_LGA_FEE,
  parseLegacyLocationNotes,
  PH_LGAS,
  RIVERS_LGAS,
} from '../../Backend/src/lib/locationFees';
import * as appLocations from '../../Business-User/src/utils/nigeriaLocations';
import { DEFAULT_INTERSTATE_RATES } from '../../Backend/src/lib/interstateRates';

const RATES = DEFAULT_INTERSTATE_RATES;
const fees = (input: Parameters<typeof computeLocationFees>[0], days = 1) => computeLocationFees(input, RATES, days);
import { isPaidInFull, toKobo } from '../../Backend/src/lib/paymentAmount';
import { assignDriverToBooking } from '../../Backend/src/controllers/driver.controller';

beforeEach(() => vi.clearAllMocks());

describe('JWT helper', () => {
  const prev = process.env.JWT_SECRET;
  afterEach(() => { process.env.JWT_SECRET = prev; });

  it('round-trips a token', () => {
    process.env.JWT_SECRET = 'x'.repeat(48);
    const t = signAuthToken({ id: 'u1', role: 'DRIVER' }, '1h');
    expect(verifyAuthToken(t)).toEqual({ id: 'u1', role: 'DRIVER' });
  });

  it('never falls back to a default secret', () => {
    delete process.env.JWT_SECRET;
    const forged = jwt.sign({ id: 'u1', role: 'ADMIN' }, 'secret');
    expect(() => verifyAuthToken(forged)).toThrow(/JWT_SECRET is not set/);
  });

  it('rejects tokens signed with another key', () => {
    process.env.JWT_SECRET = 'x'.repeat(48);
    expect(() => verifyAuthToken(jwt.sign({ id: 'u1', role: 'ADMIN' }, 'secret'))).toThrow();
  });
});

describe('self sign-up roles', () => {
  it('never allows ADMIN', () => {
    expect(toSelfSignupRole('ADMIN', 'INDIVIDUAL')).toBe('INDIVIDUAL');
    expect(toSelfSignupRole('admin', 'DRIVER')).toBe('DRIVER');
  });
  it('allows the customer and driver roles', () => {
    for (const r of ['INDIVIDUAL', 'BUSINESS', 'DRIVER'] as const) expect(toSelfSignupRole(r, 'INDIVIDUAL')).toBe(r);
  });
});

describe('Sign in with Apple verification', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-kid', alg: 'RS256', use: 'sig' };
  const claims = { iss: 'https://appleid.apple.com', aud: 'com.vendoramarketplace.logistics', sub: 'apple-sub-1', email: 'a@b.test' };

  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({ keys: [jwk] }) })));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('accepts a token signed by Apple’s key for our app', async () => {
    const token = jwt.sign(claims, privateKey, { algorithm: 'RS256', keyid: 'test-kid', expiresIn: '5m' });
    await expect(verifyAppleIdentityToken(token)).resolves.toEqual({ sub: 'apple-sub-1', email: 'a@b.test' });
  });

  it('rejects an unsigned / forged token (the old jwt.decode accepted these)', async () => {
    const forged = jwt.sign(claims, 'not-apple', { keyid: 'test-kid' }); // HS256
    await expect(verifyAppleIdentityToken(forged)).rejects.toThrow();
    const none = `${Buffer.from(JSON.stringify({ alg: 'none', kid: 'test-kid' })).toString('base64url')}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.`;
    await expect(verifyAppleIdentityToken(none)).rejects.toThrow();
  });

  it('rejects a token issued for another app', async () => {
    const token = jwt.sign({ ...claims, aud: 'com.someone.else' }, privateKey, { algorithm: 'RS256', keyid: 'test-kid' });
    await expect(verifyAppleIdentityToken(token)).rejects.toThrow(/audience/);
  });

  it('rejects an expired token', async () => {
    const token = jwt.sign({ ...claims, exp: Math.floor(Date.now() / 1000) - 60 }, privateKey, { algorithm: 'RS256', keyid: 'test-kid' });
    await expect(verifyAppleIdentityToken(token)).rejects.toThrow(/expired/);
  });
});

describe('codes and tracking ids', () => {
  it('OTPs are 6 digits', () => {
    for (let i = 0; i < 500; i++) expect(generateOtp()).toMatch(/^\d{6}$/);
    const { code, hashed } = generateCode();
    expect(hashed).toBe(crypto.createHash('sha256').update(code).digest('hex'));
  });

  it('tracking ids are LOG- plus 8 digits', () => {
    for (let i = 0; i < 200; i++) expect(randomTrackingId()).toMatch(/^LOG-\d{8}$/);
  });

  it('skips tracking ids that are already taken', async () => {
    h.prisma.booking.findUnique.mockResolvedValueOnce({ id: 'existing' }).mockResolvedValueOnce(null);
    await expect(generateTrackingId()).resolves.toMatch(/^LOG-\d{8}$/);
    expect(h.prisma.booking.findUnique).toHaveBeenCalledTimes(2);
  });

  it('gives up after repeated collisions instead of looping forever', async () => {
    h.prisma.booking.findUnique.mockResolvedValue({ id: 'existing' });
    await expect(generateTrackingId(3)).rejects.toThrow(/unique tracking id/);
  });

  it('recognises a trackingId unique-constraint error', () => {
    expect(isUniqueViolation({ code: 'P2002', meta: { target: ['trackingId'] } }, 'trackingId')).toBe(true);
    expect(isUniqueViolation({ code: 'P2002', meta: { target: ['paymentRef'] } }, 'trackingId')).toBe(false);
  });
});

describe('server-side location fees', () => {
  it('matches the table the customer app displays', () => {
    expect(PH_LGAS).toEqual(appLocations.PH_LGAS);
    expect(RIVERS_LGAS).toEqual(appLocations.RIVERS_LGAS);
    expect(OUT_OF_LGA_FEE).toBe(appLocations.OUT_OF_LGA_FEE);
    // The app's offline fallback list matches the server's seed rates.
    expect(DEFAULT_INTERSTATE_RATES).toEqual(Object.fromEntries(appLocations.INTERSTATE_STATES.map((s) => [s.label, s.price])));
  });

  it('charges nothing inside Port Harcourt', () => {
    expect(fees({ pickupLGA: 'Port Harcourt', dropoffLGA: 'Obio/Akpor' })).toMatchObject({ total: 0, outsidePH: false });
  });

  it('charges the out-of-LGA fee per end outside PH', () => {
    expect(fees({ pickupLGA: 'Eleme', dropoffLGA: 'Bonny' }).outOfLGAFee).toBe(2 * OUT_OF_LGA_FEE);
    expect(fees({ pickupLGA: 'Eleme', dropoffLGA: 'Port Harcourt' }).outOfLGAFee).toBe(OUT_OF_LGA_FEE);
  });

  it('prices interstate trips from the table and skips the drop-off LGA fee', () => {
    const f = fees({ pickupLGA: 'Port Harcourt', dropoffLGA: 'Bonny', interstateState: 'Lagos' });
    expect(f).toMatchObject({ interstateFee: 85000, outOfLGAFee: 0, total: 85000, outsidePH: true });
  });

  it('charges the interstate rate per day of a multi-day schedule', () => {
    const f = fees({ pickupLGA: 'Eleme', interstateState: 'Lagos' }, 3);
    expect(f).toMatchObject({
      interstateRatePerDay: 85000, interstateDays: 3, interstateFee: 255000,
      outOfLGAFee: OUT_OF_LGA_FEE, total: 255000 + OUT_OF_LGA_FEE, pickupOutside: 'Eleme',
    });
  });

  it('uses the admin-managed table, including added and removed states', () => {
    const rates = { Lagos: 90000, Ghana: 150000 };
    expect(computeLocationFees({ interstateState: 'Ghana' }, rates, 2).interstateFee).toBe(300000);
    expect(() => computeLocationFees({ interstateState: 'Kano' }, rates)).toThrow(/Unsupported/);
    // Inherited object keys are not states
    expect(() => computeLocationFees({ interstateState: 'toString' }, rates)).toThrow(/Unsupported/);
  });

  it('rejects unknown places rather than guessing a price', () => {
    expect(() => fees({ interstateState: 'Atlantis' })).toThrow(/Unsupported/);
    expect(() => fees({ pickupLGA: 'Nowhere' })).toThrow(/Unknown LGA/);
  });

  it('prices older app builds from their fixed note format', () => {
    const legacy = parseLegacyLocationNotes('Interstate: Lagos | Pickup outside PH (Eleme LGA)');
    expect(legacy).toEqual({ interstateState: 'Lagos', pickupLGA: 'Eleme', dropoffLGA: undefined });
    expect(fees(legacy).total).toBe(85000 + OUT_OF_LGA_FEE);
    expect(parseLegacyLocationNotes('Dropoff outside PH (Bonny LGA)')).toMatchObject({ dropoffLGA: 'Bonny' });
    expect(parseLegacyLocationNotes(undefined)).toEqual({});
  });
});

describe('payment amount checks', () => {
  it('converts naira to integer kobo', () => {
    expect(toKobo(45000)).toBe(4500000);
    expect(toKobo(1234.565)).toBe(123457);
  });
  it('requires success, NGN and the full amount', () => {
    expect(isPaidInFull({ status: 'success', amount: 4500000, currency: 'NGN' }, 45000)).toBe(true);
    expect(isPaidInFull({ status: 'success', amount: 4499999, currency: 'NGN' }, 45000)).toBe(false);
    expect(isPaidInFull({ status: 'success', amount: 4500000, currency: 'USD' }, 45000)).toBe(false);
    expect(isPaidInFull({ status: 'failed', amount: 4500000, currency: 'NGN' }, 45000)).toBe(false);
    expect(isPaidInFull(null, 45000)).toBe(false);
  });
});

describe('admin driver assignment is atomic', () => {
  const res = () => {
    const r: any = {};
    r.status = vi.fn(() => r);
    r.json = vi.fn(() => r);
    return r;
  };
  const req = { body: { bookingId: 'bk-1', driverProfileId: 'dp-1' }, user: { id: 'admin', role: 'ADMIN' } } as any;

  beforeEach(() => {
    h.prisma.driverProfile.findUnique.mockResolvedValue({
      id: 'dp-1', userId: 'drv-1', isOnline: true, licenseStatus: 'APPROVED', user: { id: 'drv-1', name: 'D' },
    });
    h.prisma.booking.findUnique.mockResolvedValue({ id: 'bk-1', status: 'AWAITING_DRIVER', customerId: 'c-1' });
    h.prisma.booking.findFirst.mockResolvedValue(null);
  });

  it('returns 409 when the booking was claimed by someone else in the meantime', async () => {
    h.prisma.booking.updateMany.mockResolvedValue({ count: 0 });
    const r = res();
    await assignDriverToBooking(req, r);
    expect(h.prisma.booking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'bk-1', status: 'AWAITING_DRIVER', driverId: null } }),
    );
    expect(r.status).toHaveBeenCalledWith(409);
    expect(h.prisma.driverProfile.update).not.toHaveBeenCalled();
  });

  it('refuses a driver who is already on an active trip', async () => {
    h.prisma.booking.findFirst.mockResolvedValue({ id: 'other-trip' });
    const r = res();
    await assignDriverToBooking(req, r);
    expect(r.status).toHaveBeenCalledWith(409);
    expect(h.prisma.booking.updateMany).not.toHaveBeenCalled();
  });

  it('assigns and notifies the driver with the service details when the claim wins', async () => {
    h.prisma.booking.updateMany.mockResolvedValue({ count: 1 });
    h.prisma.booking.findUniqueOrThrow.mockResolvedValue({
      id: 'bk-1', customerId: 'c-1', packageType: 'Airport Schedule', airportService: 'AIRPORT_PICKUP',
      scheduledAt: new Date('2026-12-01T09:00:00Z'), pickupAddress: 'PH Airport',
    });
    const r = res();
    await assignDriverToBooking(req, r);
    expect(r.json).toHaveBeenCalledWith(expect.objectContaining({ message: 'Driver assigned successfully' }));
    const toDriver = h.createNotification.mock.calls.find((c) => c[0] === 'drv-1');
    expect(toDriver?.[2]).toContain('Airport Pickup');
  });
});
