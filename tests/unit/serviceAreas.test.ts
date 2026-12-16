import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ rows: [] as { key: string; value: string }[] }));
vi.mock('../../Backend/src/lib/prisma', () => ({
  default: {
    appSettings: {
      findMany: vi.fn(async ({ where }: { where: { key: { startsWith: string } } }) =>
        h.rows.filter((r) => r.key.startsWith(where.key.startsWith))),
    },
  },
}));

import { assertServiceable, blockedKey, getBlockedAreas, ServiceAreaError } from '../../Backend/src/lib/serviceAreas';

beforeEach(() => {
  h.rows = [];
});

describe('service areas (admin can switch destinations off)', () => {
  it('reads switched-off LGAs and states; "0" means available again', async () => {
    h.rows = [
      { key: blockedKey('state', 'Borno'), value: '1' },
      { key: blockedKey('state', 'Lagos'), value: '0' },
      { key: blockedKey('lga', 'Bonny'), value: '1' },
      { key: 'route_blocked:lga:Port Harcourt', value: '1' }, // core area can't be switched off
    ];
    const b = await getBlockedAreas();
    expect([...b.states]).toEqual(['Borno']);
    expect([...b.lgas]).toEqual(['Bonny']);
  });

  it('refuses bookings to or from switched-off places with a clear message', async () => {
    h.rows = [{ key: blockedKey('state', 'Borno'), value: '1' }, { key: blockedKey('lga', 'Bonny'), value: '1' }];
    const b = await getBlockedAreas();
    expect(() => assertServiceable(b, { pickupLGA: 'Port Harcourt', interstateState: 'Borno' }))
      .toThrow(/don't currently operate trips to Borno/);
    expect(() => assertServiceable(b, { pickupLGA: 'Bonny', dropoffLGA: 'Port Harcourt' })).toThrow(ServiceAreaError);
    expect(() => assertServiceable(b, { pickupLGA: 'Eleme', dropoffLGA: 'Bonny' })).toThrow(/Bonny LGA/);
    expect(() => assertServiceable(b, { pickupLGA: 'Eleme', interstateState: 'Lagos' })).not.toThrow();
  });
});
