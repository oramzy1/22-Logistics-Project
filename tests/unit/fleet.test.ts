import { describe, expect, it, vi } from 'vitest';

vi.mock('../../Backend/src/lib/prisma', () => ({ default: {} }));
vi.mock('../../Backend/src/lib/redis', () => ({ cacheGet: async () => null, cacheSet: async () => {}, cacheDel: async () => {} }));
vi.mock('../../Backend/src/lib/socket', () => ({ getIO: vi.fn(), emitToAdmin: vi.fn() }));
vi.mock('../../Backend/src/lib/notifications', () => ({ createNotification: vi.fn(), notifyAdmins: vi.fn(), sendPushNotification: vi.fn() }));
vi.mock('../../Backend/src/lib/email.service', () => ({}));

import {
  earliestSlot, freeFrom, isFree, pickVehicle, plannedEnd, Schedule, tripLengthFor, tripWindow, VehicleWithDrivers,
} from '../../Backend/src/lib/fleet';
import { dispatchPlans } from '../../Backend/src/lib/fleetDispatch';
import { withinOperatingHours, watMinutes } from '../../Backend/src/lib/operatingHours';

const H = 3600_000;
// 25 Dec 2030, times in Nigerian time (UTC+1)
const wat = (h: number, m = 0, day = 25) => Date.UTC(2030, 11, day, h - 1, m);
const car = (id: string, kind = 'Honda Accord Black', drivers: string[] = []): VehicleWithDrivers => {
  const [brand, model, color] = kind.split(' ');
  return {
    id, code: id, brand, model, color, type: 'SEDAN', year: null, seats: null, plateNumber: null, imageUrl: null,
    status: 'ACTIVE', notes: null, createdAt: new Date(), updatedAt: new Date(), drivers: drivers.map((driverId) => ({ driverId })),
  };
};
const schedule = (vehicles: VehicleWithDrivers[], busy: Record<string, [number, number, string?][]> = {}, bufferMin = 60): Schedule => ({
  vehicles,
  bufferMs: bufferMin * 60_000,
  busy: new Map(Object.entries(busy).map(([v, list]) => [v, list.map(([start, end, id], i) => ({ bookingId: id ?? `${v}-${i}`, start, end }))])),
});

describe('opening hours in Nigerian time', () => {
  it("doesn't depend on the server's timezone", () => {
    expect(watMinutes(new Date(wat(7)))).toBe(7 * 60);
    expect(withinOperatingHours(new Date(wat(6, 59)))).toBe(false);
    expect(withinOperatingHours(new Date(wat(22)))).toBe(true);
    expect(withinOperatingHours(new Date(wat(22, 1)))).toBe(false);
  });
});

describe('trip windows', () => {
  it('uses the package length, the stored end time, or closing time on the last day', () => {
    const at = new Date(wat(12));
    expect(plannedEnd({ scheduledAt: at, packageType: '6 Hours' }).getTime()).toBe(wat(18));
    expect(plannedEnd({ scheduledAt: at, packageType: 'Airport Schedule' }).getTime()).toBe(wat(15));
    expect(plannedEnd({ scheduledAt: at, packageType: 'Multi-day', duration: '3 Days · One-way' }).getTime()).toBe(wat(22, 0, 27));
    expect(tripWindow({ id: 'b', scheduledAt: at, packageType: '6 Hours', duration: null, expectedDropoffAt: null, status: 'AWAITING_DRIVER', plannedEndAt: new Date(wat(20)) }, wat(8)).end).toBe(wat(20));
  });

  it('keeps an overrunning trip busy until it is ended', () => {
    const w = tripWindow({ id: 'b', scheduledAt: new Date(wat(8)), packageType: '3 Hours', duration: null, expectedDropoffAt: null, status: 'IN_PROGRESS' }, wat(12));
    expect(w.end).toBe(wat(12, 30));
  });
});

describe('free cars, with the gap between trips', () => {
  // Car A is out 12:00-14:00
  const s = schedule([car('A')], { A: [[wat(12), wat(14)]] });

  it('blocks a trip within an hour either side', () => {
    expect(isFree(s, 'A', wat(15), wat(18))).toBe(true);
    expect(isFree(s, 'A', wat(14, 30), wat(17))).toBe(false); // starts 30 min after the last trip ends
    expect(isFree(s, 'A', wat(8), wat(11))).toBe(true);
    expect(isFree(s, 'A', wat(8), wat(11, 30))).toBe(false); // ends 30 min before the next starts
  });

  it('finds the earliest start, skipping trips in a row', () => {
    const busy = schedule([car('A')], { A: [[wat(12), wat(14)], [wat(15, 30), wat(17)]] });
    // 3 hours from 12:00: after 14:00+1h there's no room before 15:30, so after 17:00+1h
    expect(freeFrom(busy, 'A', wat(12), 3 * H)).toBe(wat(18));
  });

  it('suggests the earliest time any car frees up, inside opening hours', () => {
    const two = schedule([car('A'), car('B')], { A: [[wat(12), wat(14)]], B: [[wat(10), wat(16)]] });
    const sixHours = () => 6 * H;
    expect(earliestSlot(two, wat(12), sixHours)).toBe(wat(15)); // A: 14:00 + 1h
    // 10-hour trip after 15:00 would end past 22:00: next morning at opening
    expect(earliestSlot(two, wat(12), () => 10 * H)).toBe(wat(7, 0, 26));
  });

  it('rounds suggestions up to a quarter hour', () => {
    const s2 = schedule([car('A')], { A: [[wat(9), wat(13, 5)]] });
    expect(earliestSlot(s2, wat(12), () => 3 * H)).toBe(wat(14, 15));
  });

  it('works out multi-day trip lengths for a shifted start', () => {
    const len = tripLengthFor({ scheduledAt: new Date(wat(9)), packageType: 'Multi-day', duration: '2 Days' });
    expect(wat(10) + len(wat(10))).toBe(wat(22, 0, 26));
  });
});

describe('choosing a car', () => {
  it('prefers the chosen car, then cars with a free driver, then the least used', () => {
    const s = schedule([car('A'), car('B', 'Honda Accord Black', ['d1']), car('C', 'Toyota Prado White')], { A: [[wat(8), wat(9)]] });
    expect(pickVehicle(s, wat(12), wat(15), { preferId: 'C' })?.id).toBe('C');
    expect(pickVehicle(s, wat(12), wat(15), { driversFree: new Set(['d1']) })?.id).toBe('B');
    expect(pickVehicle(s, wat(12), wat(15), { spec: { brand: 'toyota' } })?.id).toBe('C');
    expect(pickVehicle(s, wat(12), wat(15), { spec: { model: 'Corolla' } })).toBeNull();
  });
});

describe('who sees a ride request', () => {
  const booking = (vehicleId: string | null, chosen = false) => ({
    id: 'bk', vehicleId, vehicleChosen: chosen, scheduledAt: new Date(wat(12)), packageType: '3 Hours',
    duration: null, expectedDropoffAt: null, status: 'AWAITING_DRIVER' as const, plannedEndAt: new Date(wat(15)),
  });
  const fleet = () => schedule(
    [car('A', 'Honda Accord Black', ['dA']), car('B', 'Honda Accord Black', ['dB']), car('C', 'Toyota Prado White', ['dC'])],
    { A: [[wat(12), wat(15), 'bk']] },
  );

  it('goes only to the drivers of the reserved car when one is free', async () => {
    const p = (await dispatchPlans([booking('A')], { schedule: fleet(), free: new Set(['dA', 'dB', 'dC']) })).get('bk')!;
    expect(p.tier).toBe(1);
    expect([...p.drivers.keys()]).toEqual(['dA']);
  });

  it('then to drivers of an identical free car, who would drive their own car', async () => {
    const p = (await dispatchPlans([booking('A', true)], { schedule: fleet(), free: new Set(['dB', 'dC']) })).get('bk')!;
    expect(p.tier).toBe(2);
    expect([...p.drivers.entries()]).toEqual([['dB', 'B']]);
  });

  it('never offers a different model when the customer chose one', async () => {
    const p = (await dispatchPlans([booking('A', true)], { schedule: fleet(), free: new Set(['dC']) })).get('bk')!;
    expect(p.tier).toBe(4); // any free driver, driving the reserved car
    expect(p.drivers.get('dC')).toBe('A');
  });

  it('can use any free car when the customer did not choose', async () => {
    const p = (await dispatchPlans([booking('A')], { schedule: fleet(), free: new Set(['dC']) })).get('bk')!;
    expect(p.tier).toBe(3);
    expect(p.drivers.get('dC')).toBe('C');
  });

  it('goes to everyone when there is no fleet car', async () => {
    const p = (await dispatchPlans([booking(null)], { schedule: fleet(), free: new Set() })).get('bk')!;
    expect(p.tier).toBe(0);
  });
});
