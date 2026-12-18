import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  bookings: [] as any[],
  markers: new Set<string>(),
  createNotification: vi.fn(),
  notifyAdmins: vi.fn(),
  sendEmail: vi.fn(),
}));
vi.mock('../../Backend/src/lib/prisma', () => ({
  default: {
    booking: { findMany: vi.fn(async () => h.bookings) },
    user: { findMany: vi.fn(async () => [{ email: 'admin@example.com' }]) },
    appSettings: {
      findUnique: vi.fn(async ({ where }: any) => (h.markers.has(where.key) ? { key: where.key } : null)),
      upsert: vi.fn(async ({ where }: any) => void h.markers.add(where.key)),
    },
  },
}));
vi.mock('../../Backend/src/lib/notifications', () => ({
  createNotification: h.createNotification, notifyAdmins: h.notifyAdmins,
}));
vi.mock('../../Backend/src/lib/email.service', () => ({ sendEmail: h.sendEmail }));

import { runReminderCheck } from '../../Backend/src/lib/reminderSchedule';

const SLOT = new Date('2026-12-20T16:40:00Z'); // 5:40 PM in Lagos
const booking = (over: object = {}) => ({
  id: 'b1', trackingId: '22L-1', packageType: '3 Hours', duration: '5:40 PM - 8:40 PM',
  status: 'ACCEPTED', scheduledAt: SLOT, startedAt: null, updatedAt: SLOT, customerId: 'c1', driverId: 'd1',
  customer: { id: 'c1', name: 'Ada', email: 'ada@example.com' },
  driver: { id: 'd1', name: 'Ben', email: 'ben@example.com' },
  extensions: [], ...over,
});
const runAt = (minutesFromSlot: number, seconds = 0) => {
  vi.setSystemTime(SLOT.getTime() + minutesFromSlot * 60_000 + seconds * 1000);
  return runReminderCheck();
};
const titlesFor = (userId: string) => h.createNotification.mock.calls.filter((c) => c[0] === userId).map((c) => c[1]);

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  h.createNotification.mockReset();
  h.markers.clear();
  h.bookings = [booking()];
});

describe('ride reminders', () => {
  it('reminds customer and driver 30 and 5 minutes before a booking stored as a time range', async () => {
    await runAt(-31);
    expect(h.createNotification).not.toHaveBeenCalled();
    await runAt(-30);
    await runAt(-5);
    expect(titlesFor('c1')).toEqual(['Your Ride Starts in 30 Minutes', 'Your Ride Starts in 5 Minutes']);
    expect(titlesFor('d1')).toEqual(['Ride Starts in 30 Minutes', 'Ride Starts in 5 Minutes']);
    expect(h.createNotification.mock.calls[0][2]).toContain('5:40 PM - 8:40 PM');
  });

  it('sends once, and still sends if a check runs late', async () => {
    await runAt(-30, 75);
    await runAt(-28, 30);
    expect(titlesFor('c1')).toHaveLength(1);
  });

  it('alerts and emails admins when no driver is assigned', async () => {
    h.bookings = [booking({ status: 'AWAITING_DRIVER', driver: null, driverId: null })];
    await runAt(-60);
    await vi.waitFor(() => expect(h.sendEmail).toHaveBeenCalledWith('admin@example.com', expect.stringContaining('22L-1'), expect.any(String)));
    expect(h.notifyAdmins).toHaveBeenCalledTimes(1);
    expect(h.createNotification).not.toHaveBeenCalled(); // never for a blank user
  });

  it('counts the trip from when the driver actually started it', async () => {
    const started = new Date(SLOT.getTime() + 20 * 60_000);
    h.bookings = [booking({ status: 'IN_PROGRESS', startedAt: started, updatedAt: SLOT })];
    for (const m of [30, 110, 170, 180, 190]) await runAt(m);
    expect(titlesFor('c1')).toEqual([
      'Your Ride Is Underway', 'Halfway Through Your Ride',
      '30 Minutes Left on Your Ride', '20 Minutes Left on Your Ride', '10 Minutes Left on Your Ride',
    ]);
  });

  it('reminds again for the new end time after an extension', async () => {
    h.bookings = [booking({ status: 'IN_PROGRESS', startedAt: SLOT })];
    await runAt(150);
    h.bookings = [booking({ status: 'IN_PROGRESS', startedAt: SLOT, extensions: [{ hours: 1 }] })];
    await runAt(170); // old "10 minutes left" point: no longer the end
    await runAt(210);
    expect(titlesFor('c1')).toEqual(['30 Minutes Left on Your Ride', '30 Minutes Left on Your Ride']);
  });

  it('carries on with other bookings when one fails', async () => {
    h.bookings = [booking(), booking({ id: 'b2', customer: { id: 'c2', name: 'Chi', email: 'chi@example.com' }, driver: null, driverId: null })];
    h.createNotification.mockRejectedValueOnce(new Error('db down'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await runAt(-30);
    expect(titlesFor('c2')).toEqual(['Your Ride Starts in 30 Minutes']);
    log.mockRestore();
  });
});
