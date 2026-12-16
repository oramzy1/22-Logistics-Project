import { beforeEach, describe, expect, it, vi } from 'vitest';

// In-memory AppSettings + AddOn tables and a no-op cache.
const h = vi.hoisted(() => {
  const rows = new Map<string, { key: string; value: string; label?: string | null }>();
  const settings = {
    rows,
    findUnique: vi.fn(async ({ where }: { where: { key: string } }) => rows.get(where.key) ?? null),
    findMany: vi.fn(async ({ where }: { where?: { key?: { startsWith?: string; in?: string[] } } } = {}) =>
      [...rows.values()].filter((r) =>
        where?.key?.startsWith ? r.key.startsWith(where.key.startsWith)
          : where?.key?.in ? where.key.in.includes(r.key) : true)),
    createMany: vi.fn(async ({ data }: { data: { key: string; value: string }[] }) => {
      for (const d of data) if (!rows.has(d.key)) rows.set(d.key, d);
      return { count: data.length };
    }),
    upsert: vi.fn(async ({ where, update, create }: any) => {
      const row = rows.has(where.key) ? { ...rows.get(where.key)!, ...update } : create;
      rows.set(where.key, row);
      return row;
    }),
    deleteMany: vi.fn(async ({ where }: { where: { key: string } }) => ({ count: rows.delete(where.key) ? 1 : 0 })),
  };
  return {
    prisma: { appSettings: settings, addOn: { findMany: vi.fn(async () => [] as any[]) } },
  };
});
vi.mock('../../Backend/src/lib/prisma', () => ({ default: h.prisma }));
vi.mock('../../Backend/src/lib/redis', () => ({
  cacheGet: vi.fn(async () => null), cacheSet: vi.fn(), cacheDel: vi.fn(),
}));

import {
  DEFAULT_INTERSTATE_RATES,
  deleteInterstateRate,
  getInterstateRateMap,
  getInterstateRates,
  InterstateRateError,
  upsertInterstateRate,
} from '../../Backend/src/lib/interstateRates';
import { combineLocationPricing, computeBookingPrice } from '../../Backend/src/lib/pricing';
import { computeLocationFees, OUT_OF_LGA_FEE } from '../../Backend/src/lib/locationFees';
import { FUEL_TRIP_SLUGS, resolveFuelQuote, resolveMultiDayFuel } from '../../Backend/src/lib/getPrices';
import { resolveFuelQuote as appResolveFuelQuote, resolveMultiDayFuel as appResolveMultiDayFuel } from '../../Business-User/src/utils/fuel';

const seedPrices = (o: Record<string, number>) =>
  Object.entries(o).forEach(([key, v]) => h.prisma.appSettings.rows.set(key, { key, value: String(v) }));

beforeEach(() => {
  h.prisma.appSettings.rows.clear();
  vi.clearAllMocks();
});

describe('admin-managed interstate rates', () => {
  it('seeds all 36 states + FCT on first read', async () => {
    const rates = await getInterstateRates();
    expect(rates).toHaveLength(Object.keys(DEFAULT_INTERSTATE_RATES).length);
    expect(rates.find((r) => r.state === 'Lagos')).toEqual({ state: 'Lagos', pricePerDay: 85000 });
    expect(rates.map((r) => r.state)).toEqual([...rates.map((r) => r.state)].sort((a, b) => a.localeCompare(b)));
  });

  it('lets admins edit, add and remove states; removed states stay removed', async () => {
    await getInterstateRates();
    await upsertInterstateRate('Lagos', 90000, 'admin1');
    await upsertInterstateRate('  Lome   Togo ', '120000', 'admin1');
    expect(await deleteInterstateRate('Kano')).toBe(true);
    expect(await deleteInterstateRate('Kano')).toBe(false);

    const map = await getInterstateRateMap();
    expect(map.Lagos).toBe(90000);
    expect(map['Lome Togo']).toBe(120000);
    expect(map).not.toHaveProperty('Kano'); // not re-seeded
  });

  it('rejects bad input', async () => {
    await expect(upsertInterstateRate('', 1000, 'a')).rejects.toBeInstanceOf(InterstateRateError);
    await expect(upsertInterstateRate('Rivers', 1000, 'a')).rejects.toThrow(/intra-state/);
    await expect(upsertInterstateRate('Lagos', -5, 'a')).rejects.toThrow(/per-day/);
    await expect(upsertInterstateRate('Lagos', 'abc', 'a')).rejects.toThrow(/per-day/);
  });
});

describe('itemised booking price', () => {
  it('shows the multi-day base as per day × days', async () => {
    seedPrices({ price_multiday: 80000 });
    const p = await computeBookingPrice({ packageType: 'Multi-day', multiDayCount: 3 });
    expect(p.items).toEqual([
      { key: 'base', label: 'Multi-day rate', amount: 240000, detail: expect.stringMatching(/80,000\/day × 3 days/) },
    ]);
    expect(p.subtotal).toBe(240000);
  });

  it('lists every add-on, fuel and the custom extra, summing to the subtotal', async () => {
    seedPrices({ price_6_hours: 34000, price_fuel_6_hours: 12000, price_custom_extra: 2000 });
    h.prisma.addOn.findMany.mockResolvedValueOnce([
      { key: 'baby_seat', label: 'Baby Seat', price: 3000 },
      { key: 'wifi', label: 'Wi-Fi', price: 1500 },
    ]);
    const p = await computeBookingPrice({
      packageType: '6 Hours', addOnKeys: ['baby_seat', 'wifi'], fueling: true, customExtra: 'Umbrella',
    });
    expect(p.items.map((i) => [i.label, i.amount])).toEqual([
      ['6 Hours rate', 34000],
      ['Baby Seat', 3000],
      ['Wi-Fi', 1500],
      ['Fueling (Pre-paid)', 12000],
      ['Other: Umbrella', 2000],
    ]);
    expect(p.items.reduce((s, i) => s + i.amount, 0)).toBe(p.subtotal);
  });

  it('includes fuel on airport schedules', async () => {
    seedPrices({ price_airport_roundtrip: 90000, price_fuel_airport_roundtrip: 15000 });
    const p = await computeBookingPrice({ packageType: 'Airport Schedule', airportService: 'AIRPORT_ROUND_TRIP' });
    expect(p.items.map((i) => [i.label, i.amount])).toEqual([
      ['Airport Round Trip rate', 90000],
      ['Fueling (Included)', 15000],
    ]);
  });
});

describe('multi-day intra-state vs inter-state', () => {
  const rates = { Lagos: 85000 };

  it('INTRA-STATE charges the multi-day daily rate', async () => {
    seedPrices({ price_multiday: 80000 });
    const price = await computeBookingPrice({ packageType: 'Multi-day', multiDayCount: 3 });
    const loc = computeLocationFees({ pickupLGA: 'Port Harcourt', dropoffLGA: 'Obio/Akpor' }, rates, 3);
    const r = combineLocationPricing(price, loc, 'Multi-day');
    expect(r.total).toBe(240000);
    expect(r.items.map((i) => i.key)).toEqual(['base']);
  });

  it('INTER-STATE charges only the state daily rate, not the Rivers multi-day rate', async () => {
    seedPrices({ price_multiday: 80000 });
    h.prisma.addOn.findMany.mockResolvedValueOnce([{ key: 'wifi', label: 'Wi-Fi', price: 1500 }]);
    const price = await computeBookingPrice({ packageType: 'Multi-day', multiDayCount: 3, addOnKeys: ['wifi'] });
    const loc = computeLocationFees({ pickupLGA: 'Eleme', interstateState: 'Lagos' }, rates, 3);
    const r = combineLocationPricing(price, loc, 'Multi-day');
    expect(r.total).toBe(85000 * 3 + 1500 + OUT_OF_LGA_FEE);
    expect(r.items.map((i) => [i.label, i.amount])).toEqual([
      ['Multi-day rate: Lagos', 255000],
      ['Wi-Fi', 1500],
      ['Pick-up outside PH (Eleme)', OUT_OF_LGA_FEE],
    ]);
    expect(r.items.reduce((s, i) => s + i.amount, 0)).toBe(r.total);
  });

  it('a state priced at 0 still replaces the multi-day rate', async () => {
    seedPrices({ price_multiday: 80000 });
    const price = await computeBookingPrice({ packageType: 'Multi-day', multiDayCount: 2 });
    const loc = computeLocationFees({ interstateState: 'Promo' }, { Promo: 0 }, 2);
    expect(combineLocationPricing(price, loc, 'Multi-day').total).toBe(0);
  });
});

describe('fuel = litres × prevailing price per litre', () => {
  it('charges the litre allocation at the current pump price and shows it on the line item', async () => {
    seedPrices({ price_6_hours: 34000, fuel_price_per_litre: 1050, fuel_litres_6_hours: 20, price_fuel_6_hours: 9999 });
    const p = await computeBookingPrice({ packageType: '6 Hours', fueling: true });
    expect(p.items.find((i) => i.key === 'fuel')).toEqual({
      key: 'fuel', label: 'Fueling (Pre-paid)', amount: 21000, detail: expect.stringMatching(/20 L × ₦1,050\/L/),
    });
    expect(p.fuelAddOnAmount).toBe(21000);
  });

  it('only the value moves when the pump price changes', async () => {
    seedPrices({ price_airport_roundtrip: 90000, fuel_price_per_litre: 1000, fuel_litres_airport_roundtrip: 30 });
    expect((await computeBookingPrice({ packageType: 'Airport Schedule', airportService: 'AIRPORT_ROUND_TRIP' })).fuel).toBe(30000);
    seedPrices({ fuel_price_per_litre: 1200 });
    expect((await computeBookingPrice({ packageType: 'Airport Schedule', airportService: 'AIRPORT_ROUND_TRIP' })).fuel).toBe(36000);
  });

  it('falls back to the fixed amount until litres are set', () => {
    expect(resolveFuelQuote({ fuel_price_per_litre: 1000, price_fuel_3_hours: 8000 }, '3_hours'))
      .toEqual({ litres: null, pricePerLitre: null, amount: 8000 });
    expect(resolveFuelQuote({ fuel_litres_3_hours: 10, price_fuel_3_hours: 8000 }, '3_hours').amount).toBe(8000); // no pump price
    expect(resolveFuelQuote({ price_fuel_airport: 15000 }, 'airport_pickup').amount).toBe(15000);
  });

  it('the customer app computes the same fuel figures as the server', () => {
    const cases = [
      {}, { fuel_price_per_litre: 1050 }, { fuel_price_per_litre: 1050, fuel_litres_3_hours: 12.5, fuel_litres_airport_dropoff: 25 },
      { price_fuel_6_hours: 7000, price_fuel_airport: 15000, price_fuel_airport_roundtrip: 20000 },
    ];
    for (const byKey of cases)
      for (const slug of Object.values(FUEL_TRIP_SLUGS))
        expect(appResolveFuelQuote(byKey, slug)).toEqual(resolveFuelQuote(byKey, slug));
  });
});

describe('multi-day fuel (fair, distance-based)', () => {
  const byKey = {
    fuel_price_per_litre: 1000,
    'fuel_litres_lga:Port Harcourt': 3,
    'fuel_litres_lga:Obio/Akpor': 4,
    'fuel_litres_lga:Eleme': 6,
    'fuel_litres_lga:Bonny': 25,
    'fuel_litres_state:Lagos': 60,
  };

  it('charges by distance: there and back to the farther LGA', () => {
    expect(resolveMultiDayFuel(byKey, { pickupLGA: 'Port Harcourt', dropoffLGA: 'Obio/Akpor' }))
      .toEqual({ litres: 8, pricePerLitre: 1000, amount: 8000 });
    expect(resolveMultiDayFuel(byKey, { pickupLGA: 'Eleme', dropoffLGA: 'Bonny' }).amount).toBe(50000);
    // A short trip costs less than a long one
    expect(resolveMultiDayFuel(byKey, { pickupLGA: 'Port Harcourt', dropoffLGA: 'Eleme' }).amount)
      .toBeLessThan(resolveMultiDayFuel(byKey, { pickupLGA: 'Port Harcourt', dropoffLGA: 'Bonny' }).amount);
  });

  it('uses the state allocation for inter-state trips', () => {
    expect(resolveMultiDayFuel(byKey, { pickupLGA: 'Eleme', interstateState: 'Lagos' }).amount).toBe(60000);
  });

  it('is unavailable until the admin sets litres and a pump price', () => {
    expect(resolveMultiDayFuel(byKey, { interstateState: 'Kano' }).litres).toBeNull();
    expect(resolveMultiDayFuel(byKey, { pickupLGA: 'Tai', dropoffLGA: 'Khana' }).litres).toBeNull();
    expect(resolveMultiDayFuel({ ...byKey, fuel_price_per_litre: 0 }, { pickupLGA: 'Eleme', dropoffLGA: 'Bonny' }).litres).toBeNull();
    expect(resolveMultiDayFuel(byKey, { pickupLGA: 'Eleme' }).litres).toBeNull(); // incomplete route
  });

  it('the customer app computes the same multi-day fuel as the server', () => {
    const inputs = [
      { pickupLGA: 'Port Harcourt', dropoffLGA: 'Obio/Akpor' }, { pickupLGA: 'Eleme', dropoffLGA: 'Bonny' },
      { pickupLGA: 'Tai', dropoffLGA: 'Bonny' }, { pickupLGA: 'Eleme', interstateState: 'Lagos' },
      { interstateState: 'Kano' }, { pickupLGA: 'Eleme' }, {},
    ];
    for (const k of [byKey, { ...byKey, 'fuel_litres_lga:Eleme': 6.25 }, {}])
      for (const i of inputs) expect(appResolveMultiDayFuel(k, i)).toEqual(resolveMultiDayFuel(k, i));
  });
});
