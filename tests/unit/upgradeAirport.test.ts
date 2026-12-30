// Airport upgrades: full airport fuel, the terminal and route, and the flight.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  airportFuel: { AIRPORT_PICKUP: 8000, AIRPORT_DROPOFF: 8000, AIRPORT_ROUND_TRIP: 15000 } as Record<string, number>,
  booking: null as any,
  created: null as any,
  upgradeRow: null as any,
  bookingUpdate: vi.fn(async ({ data }: any) => ({ id: 'bk-1', ...data })),
  flightFields: vi.fn(async () => ({ flightNumber: 'P47191', flightDate: '2026-12-30', flightState: 'SCHEDULED', flightVerified: true })),
}));

vi.mock('../../Backend/src/lib/getPrices', () => ({
  getPackagePrices: async () => ({ '3 Hours': 20000, '6 Hours': 35000, '10 Hours': 50000 }),
  getAirportPrices: async () => ({ AIRPORT_PICKUP: 30000, AIRPORT_DROPOFF: 30000, AIRPORT_ROUND_TRIP: 45000 }),
  getAirportFuelPrices: async () => h.airportFuel,
  getUpgradePrice: async () => 0,
  getFuelQuotes: async () => Object.fromEntries(Object.entries(h.airportFuel).map(([k, v]) => [k, { amount: v, litres: 10, pricePerLitre: v / 10 }])),
  getCustomExtraPrice: async () => 0,
}));
vi.mock('../../Backend/src/lib/prisma', () => ({
  default: {
    appSettings: { findUnique: async () => null },
    booking: { findFirst: vi.fn(async () => h.booking), update: h.bookingUpdate },
    tripUpgrade: {
      delete: vi.fn(),
      create: vi.fn(async ({ data }: any) => (h.created = { id: 'up-1', ...data })),
      update: vi.fn(async () => ({})),
      updateMany: vi.fn(async () => ({ count: 1 })),
      findUniqueOrThrow: vi.fn(async (args: any) => (args.include ? h.upgradeRow : { ...h.upgradeRow, booking: undefined, paymentStatus: 'PAID' })),
    },
    user: { findMany: async () => [] },
  },
}));
vi.mock('../../Backend/src/lib/paystack', () => ({
  initializeTransaction: vi.fn(async () => ({ access_code: 'AC', authorization_url: 'https://pay.test' })),
  verifyTransaction: vi.fn(),
}));
vi.mock('../../Backend/src/lib/socket', () => ({ getIO: () => ({ to: () => ({ emit: vi.fn() }) }), emitToAdmin: vi.fn() }));
vi.mock('../../Backend/src/lib/notifications', () => ({ createNotification: vi.fn(), notifyAdmins: vi.fn() }));
vi.mock('../../Backend/src/lib/email.service', () => ({ sendEmail: vi.fn() }));
vi.mock('../../Backend/src/controllers/flight.controller', () => ({ flightFieldsForNewBooking: h.flightFields }));

const { getUpgradeQuote } = await import('../../Backend/src/lib/pricing');
const { createUpgrade, finalizeUpgradePayment, upgradeRoute } = await import('../../Backend/src/controllers/upgrade.controller');

const ride = (over: Record<string, any> = {}) => ({
  id: 'bk-1', customerId: 'c1', status: 'IN_PROGRESS', packageType: '3 Hours', totalAmount: 20000,
  addOns: [] as string[], fuelAddOnAmount: null as number | null, upgrade: null,
  customer: { email: 'c@example.test', name: 'Chi' }, ...over,
});

async function upgrade(body: Record<string, unknown>) {
  const res: any = { statusCode: 200, body: null };
  res.status = (c: number) => ((res.statusCode = c), res);
  res.json = (b: unknown) => ((res.body = b), res);
  await createUpgrade({ user: { id: 'c1' }, body: { bookingId: 'bk-1', ...body } } as any, res);
  return res;
}

beforeEach(() => {
  h.booking = ride();
  h.created = null;
  h.bookingUpdate.mockClear();
  h.flightFields.mockClear();
});

describe('upgrade fuel', () => {
  it('a ride without prepaid fuel pays the full airport fuel', async () => {
    const q = await getUpgradeQuote(ride(), 'AIRPORT_DROPOFF');
    expect(q.fuelTopUpAmount).toBe(8000);
    expect(q.upgradeAmount).toBe(10000 + 8000);
  });

  it('a ride with prepaid fuel only pays the difference', async () => {
    const q = await getUpgradeQuote(ride({ addOns: ['Fueling (Pre-paid)'], fuelAddOnAmount: 5000 }), 'AIRPORT_ROUND_TRIP');
    expect(q.fuelTopUpAmount).toBe(10000);
  });

  it('never goes below zero when more fuel was already paid', async () => {
    const q = await getUpgradeQuote(ride({ addOns: ['Fueling (Pre-paid)'], fuelAddOnAmount: 12000 }), 'AIRPORT_PICKUP');
    expect(q.fuelTopUpAmount).toBe(0);
  });
});

describe('upgrade route', () => {
  it('drop-off ends at the airport; pickup and round trip go via it', () => {
    expect(upgradeRoute('AIRPORT_DROPOFF', 'PHC')).toEqual({ dropoffAddress: 'PHC' });
    expect(upgradeRoute('AIRPORT_PICKUP', 'PHC')).toEqual({ viaAddress: 'PHC' });
    expect(upgradeRoute('AIRPORT_ROUND_TRIP', 'PHC')).toEqual({ viaAddress: 'PHC' });
    expect(upgradeRoute('AIRPORT_PICKUP', null)).toEqual({});
  });
});

describe('createUpgrade', () => {
  it('stores the terminal and flight with the upgrade and explains the fuel', async () => {
    const res = await upgrade({ airportService: 'AIRPORT_PICKUP', airportTerminal: 'PHC_DOMESTIC', flightNumber: 'p4 7191', flightDate: '2026-12-30' });
    expect(res.statusCode).toBe(201);
    expect(h.created).toMatchObject({ airportTerminal: 'PHC_DOMESTIC', flightNumber: 'P47191', flightDate: '2026-12-30', fuelTopUpAmount: 8000 });
    expect(res.body.fuelDisclaimer).toContain('every airport trip');
  });

  it('rejects an unknown terminal, a bad flight number, or a flight without a date', async () => {
    expect((await upgrade({ airportService: 'AIRPORT_PICKUP', airportTerminal: 'LOS' })).statusCode).toBe(400);
    expect((await upgrade({ airportService: 'AIRPORT_PICKUP', airportTerminal: 'PHC_DOMESTIC', flightNumber: '!!' })).statusCode).toBe(400);
    expect((await upgrade({ airportService: 'AIRPORT_PICKUP', airportTerminal: 'PHC_DOMESTIC', flightNumber: 'P4 7191' })).statusCode).toBe(400);
  });

  it('still works for older app builds that send no airport details', async () => {
    const res = await upgrade({ airportService: 'AIRPORT_DROPOFF' });
    expect(res.statusCode).toBe(201);
    expect(h.created.airportTerminal).toBeNull();
  });
});

describe('finalizeUpgradePayment', () => {
  const paid = (over: Record<string, any> = {}, booking: Record<string, any> = {}) => ({
    id: 'up-1', bookingId: 'bk-1', fromPackage: '3 Hours', originalAmount: 20000, upgradeAmount: 18000, totalAmount: 38000,
    fuelTopUpAmount: 8000, airportService: 'AIRPORT_DROPOFF', airportTerminal: 'PHC_INTERNATIONAL', flightNumber: null, flightDate: null,
    booking: { ...ride(), trackingId: 'LOG-1', driverId: null, driver: null, ...booking },
    ...over,
  });

  it('adds the airport fuel to a ride that had none and ends a drop-off at the terminal', async () => {
    h.upgradeRow = paid();
    await finalizeUpgradePayment('up-1');
    const data = h.bookingUpdate.mock.calls[0][0].data;
    expect(data).toMatchObject({
      packageType: 'Airport Schedule', airportService: 'AIRPORT_DROPOFF', totalAmount: 38000,
      fuelAddOnAmount: 8000, fuelLitres: 10, addOns: ['Fueling (Included)'],
      airportTerminal: 'PHC_INTERNATIONAL',
    });
    expect(data.dropoffAddress).toContain('International terminal');
    expect(data.viaAddress).toBeUndefined();
  });

  it('tops up existing fuel, routes a pickup via the airport, and starts tracking the flight', async () => {
    h.upgradeRow = paid(
      { airportService: 'AIRPORT_PICKUP', airportTerminal: 'PHC_DOMESTIC', fuelTopUpAmount: 3000, flightNumber: 'P47191', flightDate: '2026-12-30' },
      { addOns: ['Fueling (Pre-paid)'], fuelAddOnAmount: 5000 },
    );
    await finalizeUpgradePayment('up-1');
    const data = h.bookingUpdate.mock.calls[0][0].data;
    expect(data.fuelAddOnAmount).toBe(8000);
    expect(data.addOns).toBeUndefined();
    expect(data.viaAddress).toContain('Domestic terminal');
    expect(data.dropoffAddress).toBeUndefined();
    expect(data).toMatchObject({ flightNumber: 'P47191', flightVerified: true });
    expect(h.flightFields).toHaveBeenCalledWith(
      expect.objectContaining({ flightNumber: 'P47191', airportService: 'AIRPORT_PICKUP', airportTerminal: 'PHC_DOMESTIC' }),
      'Airport Schedule',
    );
  });
});
