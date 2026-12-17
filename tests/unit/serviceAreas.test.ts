import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ rows: [] as { key: string; value: string }[] }));
vi.mock('../../Backend/src/lib/prisma', () => ({
  default: {
    appSettings: {
      findMany: vi.fn(async ({ where }: { where: { key: { startsWith: string } } }) =>
        h.rows.filter((r) => r.key.startsWith(where.key.startsWith))),
      upsert: vi.fn(async ({ create, update, where }: { create: { key: string; value: string }; update: { value: string }; where: { key: string } }) => {
        const row = h.rows.find((r) => r.key === where.key);
        if (row) row.value = update.value;
        else h.rows.push({ key: create.key, value: create.value });
      }),
      deleteMany: vi.fn(async ({ where }: { where: { key: string } }) => {
        h.rows = h.rows.filter((r) => r.key !== where.key);
      }),
    },
  },
}));
vi.mock('../../Backend/src/lib/redis', () => ({
  cacheGet: vi.fn(async () => null), cacheSet: vi.fn(), cacheDel: vi.fn(),
}));

import {
  areaKey, assertServiceable, DEFAULT_BLOCK_REASON, getBlockedAreas, getServiceAreas,
  isServiceAreaSettingKey, ServiceAreaError, setAreaBlocked,
} from '../../Backend/src/lib/serviceAreas';
import { lgasForState, NIGERIA_LGAS } from '../../Backend/src/lib/nigeriaLgas';
import { RIVERS_LGAS } from '../../Backend/src/lib/locationFees';

beforeEach(() => {
  h.rows = [];
});

describe('Nigeria LGA dataset', () => {
  const EXPECTED: Record<string, number> = {
    Abia: 17, Adamawa: 21, 'Akwa Ibom': 31, Anambra: 21, Bauchi: 20, Bayelsa: 8, Benue: 23, Borno: 27,
    'Cross River': 18, Delta: 25, Ebonyi: 13, Edo: 18, Ekiti: 16, Enugu: 17, 'FCT (Abuja)': 6, Gombe: 11,
    Imo: 27, Jigawa: 27, Kaduna: 23, Kano: 44, Katsina: 34, Kebbi: 21, Kogi: 21, Kwara: 16, Lagos: 20,
    Nasarawa: 13, Niger: 25, Ogun: 20, Ondo: 18, Osun: 30, Oyo: 33, Plateau: 17, Rivers: 23, Sokoto: 23,
    Taraba: 16, Yobe: 17, Zamfara: 14,
  };

  it('has all 36 states + FCT with the official LGA counts (774 total)', () => {
    expect(Object.keys(NIGERIA_LGAS).sort()).toEqual(Object.keys(EXPECTED).sort());
    for (const [state, n] of Object.entries(EXPECTED)) expect([state, NIGERIA_LGAS[state].length]).toEqual([state, n]);
    expect(Object.values(NIGERIA_LGAS).flat()).toHaveLength(774);
  });

  it('has no duplicate LGA within a state, and Rivers matches the pricing list', () => {
    for (const [state, lgas] of Object.entries(NIGERIA_LGAS)) expect([state, new Set(lgas).size]).toEqual([state, lgas.length]);
    expect(lgasForState('Rivers')).toEqual([...RIVERS_LGAS]);
    expect(lgasForState('Atlantis')).toEqual([]);
  });
});

describe('service areas: per-state and per-LGA blocking', () => {
  it('reads blocked states and LGAs with reasons; empty reason → default', async () => {
    h.rows = [
      { key: areaKey('Borno'), value: 'Security advisory' },
      { key: areaKey('Lagos', 'Ikorodu'), value: '' },
      { key: areaKey('Rivers', 'Bonny'), value: 'Route not plied yet' },
      { key: areaKey('Rivers', 'Port Harcourt'), value: 'x' }, // core area can't be blocked
      { key: areaKey('Rivers'), value: 'x' }, // home state can't be blocked whole
    ];
    const b = await getBlockedAreas();
    expect([...b.states]).toEqual([['Borno', 'Security advisory']]);
    expect([...b.lgas]).toEqual([
      ['Lagos|Ikorodu', DEFAULT_BLOCK_REASON],
      ['Rivers|Bonny', 'Route not plied yet'],
    ]);
  });

  it('identifies its settings keys (kept out of the generic settings API)', () => {
    expect(isServiceAreaSettingKey(areaKey('Kano', 'Dala'))).toBe(true);
    expect(isServiceAreaSettingKey('price_3_hours')).toBe(false);
  });

  it('refuses trips touching blocked places, quoting the admin reason', async () => {
    h.rows = [
      { key: areaKey('Borno'), value: 'Security advisory' },
      { key: areaKey('Rivers', 'Bonny'), value: 'Route not plied yet' },
      { key: areaKey('Lagos', 'Ikorodu'), value: 'Flooding' },
    ];
    const b = await getBlockedAreas();
    expect(() => assertServiceable(b, { pickupLGA: 'Port Harcourt', interstateState: 'Borno' }))
      .toThrow('Borno is not available: Security advisory');
    expect(() => assertServiceable(b, { pickupLGA: 'Bonny', dropoffLGA: 'Port Harcourt' })).toThrow(ServiceAreaError);
    expect(() => assertServiceable(b, { pickupLGA: 'Eleme', dropoffLGA: 'Bonny' })).toThrow(/Route not plied yet/);
    expect(() => assertServiceable(b, { pickupLGA: 'Eleme', interstateState: 'Lagos', interstateLGA: 'Ikorodu' }))
      .toThrow('Ikorodu, Lagos is not available: Flooding');
    // Other LGAs of a partly-blocked state are fine
    expect(() => assertServiceable(b, { pickupLGA: 'Eleme', interstateState: 'Lagos', interstateLGA: 'Ikeja' })).not.toThrow();
    // A state with nothing blocked doesn't need an LGA (older app builds keep working)
    expect(() => assertServiceable(b, { pickupLGA: 'Eleme', interstateState: 'Kano' })).not.toThrow();
  });

  it('asks old app builds (no destination LGA) to update when part of the state is closed', async () => {
    h.rows = [{ key: areaKey('Lagos', 'Ikorodu'), value: 'Flooding' }];
    const b = await getBlockedAreas();
    expect(() => assertServiceable(b, { pickupLGA: 'Eleme', interstateState: 'Lagos' })).toThrow(/update the app/);
  });

  it('rejects an LGA that does not belong to the destination state', async () => {
    const b = await getBlockedAreas();
    expect(() => assertServiceable(b, { interstateState: 'Lagos', interstateLGA: 'Bonny' })).toThrow(/Unknown destination area/);
  });

  it('admin block / unblock round-trip, with validation', async () => {
    await setAreaBlocked({ state: 'Kano', lga: 'Dala', blocked: true, reason: '  Not yet served ' }, ['Kano'], 'admin1');
    await setAreaBlocked({ state: 'Borno', blocked: true }, ['Borno'], 'admin1');
    let b = await getBlockedAreas();
    expect(b.lgas.get('Kano|Dala')).toBe('Not yet served');
    expect(b.states.get('Borno')).toBe(DEFAULT_BLOCK_REASON);

    await setAreaBlocked({ state: 'Kano', lga: 'Dala', blocked: false }, ['Kano'], 'admin1');
    b = await getBlockedAreas();
    expect(b.lgas.has('Kano|Dala')).toBe(false);

    await expect(setAreaBlocked({ state: 'Rivers', blocked: true }, [], 'a')).rejects.toThrow(/can't be blocked as a whole/);
    await expect(setAreaBlocked({ state: 'Rivers', lga: 'Obio/Akpor', blocked: true }, [], 'a')).rejects.toThrow(/core service area/);
    await expect(setAreaBlocked({ state: 'Kano', lga: 'Ikeja', blocked: true }, [], 'a')).rejects.toThrow(/Unknown LGA/);
    await expect(setAreaBlocked({ state: 'Atlantis', blocked: true }, [], 'a')).rejects.toThrow(/Unknown state/);
  });

  it('public payload: Rivers first, PH LGAs locked open, reasons per state and LGA', async () => {
    h.rows = [
      { key: areaKey('Borno'), value: 'Security advisory' },
      { key: areaKey('Rivers', 'Bonny'), value: 'Route not plied yet' },
    ];
    const { states } = await getServiceAreas(['Lagos', 'Borno', 'Rivers']);
    expect(states.map((s) => s.name)).toEqual(['Rivers', 'Lagos', 'Borno']);
    const rivers = states[0];
    expect(rivers.blockedReason).toBeNull();
    expect(rivers.lgas.find((l) => l.name === 'Port Harcourt')).toMatchObject({ locked: true, blockedReason: null });
    expect(rivers.lgas.find((l) => l.name === 'Bonny')?.blockedReason).toBe('Route not plied yet');
    expect(states[2].blockedReason).toBe('Security advisory');
    expect(states[1].lgas).toHaveLength(20);
  });
});
