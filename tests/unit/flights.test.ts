import { beforeEach, describe, expect, it, vi } from 'vitest';

// ── Mocks for the monitor's dependencies ───────────────────────
const db = vi.hoisted(() => ({
  booking: { findUnique: vi.fn(), update: vi.fn(), findMany: vi.fn() },
  user: { findUnique: vi.fn(), findMany: vi.fn() },
  vehicleDriver: { findMany: vi.fn() },
}));
const sent = vi.hoisted(() => ({
  notify: vi.fn(async () => {}),
  admins: vi.fn(async () => {}),
  adminEvent: vi.fn(),
  email: vi.fn(async () => {}),
  emit: vi.fn(),
  fetchFlights: vi.fn(),
}));

vi.mock('../../Backend/src/lib/prisma', () => ({ default: db }));
vi.mock('../../Backend/src/lib/redis', () => ({ cacheGet: async () => null, cacheSet: async () => {}, cacheDel: async () => {} }));
vi.mock('../../Backend/src/lib/socket', () => ({ getIO: () => ({ to: () => ({ emit: sent.emit }) }), emitToAdmin: sent.adminEvent }));
vi.mock('../../Backend/src/lib/notifications', () => ({ createNotification: sent.notify, notifyAdmins: sent.admins, sendPushNotification: vi.fn() }));
vi.mock('../../Backend/src/lib/email.service', () => ({ sendFlightAlertEmail: sent.email }));
vi.mock('../../Backend/src/lib/fleet', async (orig) => ({
  ...(await orig<typeof import('../../Backend/src/lib/fleet')>()),
  getFleetConfig: async () => ({ enforce: false, selection: false, bufferMinutes: 60 }),
}));
vi.mock('../../Backend/src/lib/flights/aerodatabox', async (orig) => ({
  ...(await orig<typeof import('../../Backend/src/lib/flights/aerodatabox')>()),
  fetchFlights: sent.fetchFlights,
}));

import {
  delayMinutes, deriveState, describeChange, displayFlightNumber, nextCheckAt, normalizeFlightNumber, parseTime,
  suggestedPickup, toSnapshot,
} from '../../Backend/src/lib/flights/flightStatus';
import { checkBookingFlight, neededPickup, pickupIsAtAirport, shiftProblem } from '../../Backend/src/lib/flights/flightMonitor';
import { PH_AIRPORTS } from '../../Backend/src/lib/airports';
import { PH_AIRPORTS as APP_AIRPORTS } from '../../Business-User/src/utils/airports';
import { sessionLifetime, SESSION_DAY_OPTIONS } from '../../Backend/src/lib/session';

const MIN = 60_000;
const H = 60 * MIN;
// 25 Dec 2030, Nigerian time (UTC+1)
const wat = (h: number, m = 0) => new Date(Date.UTC(2030, 11, 25, h - 1, m));
const utcStr = (d: Date) => d.toISOString().slice(0, 16).replace('T', ' ') + 'Z';

/** An AeroDataBox flight record (current format). */
const leg = (o: {
  from?: string; to?: string; fromCountry?: string; toCountry?: string; status?: string;
  dep?: Date; arr?: Date; arrRevised?: Date; depRevised?: Date; codeshare?: string; number?: string;
}) => ({
  number: o.number ?? 'P4 7191',
  status: o.status ?? 'Expected',
  codeshareStatus: o.codeshare ?? 'IsOperator',
  airline: { name: 'Air Peace', iata: 'P4' },
  departure: {
    airport: { iata: o.from ?? 'ABV', municipalityName: o.from === 'PHC' ? 'Port Harcourt' : 'Abuja', countryCode: o.fromCountry ?? 'NG' },
    scheduledTime: { utc: utcStr(o.dep ?? wat(12)) },
    ...(o.depRevised ? { revisedTime: { utc: utcStr(o.depRevised) } } : {}),
  },
  arrival: {
    airport: { iata: o.to ?? 'PHC', municipalityName: o.to === 'PHC' || !o.to ? 'Port Harcourt' : 'Lagos', countryCode: o.toCountry ?? 'NG' },
    scheduledTime: { utc: utcStr(o.arr ?? wat(13, 10)) },
    ...(o.arrRevised ? { revisedTime: { utc: utcStr(o.arrRevised) } } : {}),
    terminal: 'D',
  },
});

describe('flight numbers', () => {
  it('accepts common spellings and rejects junk', () => {
    expect(normalizeFlightNumber('p4 7191')).toBe('P47191');
    expect(normalizeFlightNumber('P4-7191')).toBe('P47191');
    expect(normalizeFlightNumber('APK7191')).toBe('APK7191');
    expect(normalizeFlightNumber('et 913')).toBe('ET913');
    expect(normalizeFlightNumber('hello')).toBeNull();
    expect(normalizeFlightNumber('12345')).toBeNull();
    expect(normalizeFlightNumber('')).toBeNull();
    expect(normalizeFlightNumber(42)).toBeNull();
  });
  it('formats for display', () => {
    expect(displayFlightNumber('P47191')).toBe('P4 7191');
    expect(displayFlightNumber('APK7191')).toBe('APK 7191');
  });
});

describe('reading AeroDataBox answers', () => {
  it('parses both time formats', () => {
    expect(parseTime('2030-12-25 12:10Z')?.toISOString()).toBe('2030-12-25T12:10:00.000Z');
    expect(parseTime({ utc: '2030-12-25 12:10Z', local: '2030-12-25 13:10+01:00' })?.toISOString()).toBe('2030-12-25T12:10:00.000Z');
    expect(parseTime('2030-12-25 13:10+01:00')?.toISOString()).toBe('2030-12-25T12:10:00.000Z');
    expect(parseTime('nonsense')).toBeNull();
    expect(parseTime(undefined)).toBeNull();
  });

  it('summarises an arriving flight', () => {
    const s = toSnapshot([leg({})])!;
    expect(s.direction).toBe('ARRIVAL');
    expect(s.number).toBe('P47191');
    expect(s.airline).toBe('Air Peace');
    expect(s.route).toBe('Abuja (ABV) → Port Harcourt (PHC)');
    expect(s.scheduledAt?.getTime()).toBe(wat(13, 10).getTime());
    expect(s.state).toBe('SCHEDULED');
    expect(s.terminal).toBe('D');
    expect(s.international).toBe(false);
  });

  it('reads the older flat time fields', () => {
    const s = toSnapshot([{
      number: 'P4 7191', status: 'Delayed',
      departure: { airport: { iata: 'ABV' }, scheduledTimeUtc: '2030-12-25 11:00Z' },
      arrival: { airport: { iata: 'PHC' }, scheduledTimeUtc: '2030-12-25 12:10Z', actualTimeUtc: '2030-12-25 13:00Z' },
    }])!;
    expect(s.scheduledAt?.toISOString()).toBe('2030-12-25T12:10:00.000Z');
    expect(s.estimatedAt?.toISOString()).toBe('2030-12-25T13:00:00.000Z');
    expect(delayMinutes(s)).toBe(50);
  });

  it('picks the Port Harcourt leg of a multi-leg flight, preferring the direction asked for', () => {
    const legs = [leg({ from: 'ABV', to: 'PHC' }), leg({ from: 'PHC', to: 'LOS', dep: wat(14), arr: wat(15) })];
    expect(toSnapshot(legs, { prefer: 'DEPARTURE' })!.direction).toBe('DEPARTURE');
    expect(toSnapshot(legs, { prefer: 'ARRIVAL' })!.direction).toBe('ARRIVAL');
  });

  it('prefers the operating carrier over a codeshare', () => {
    const s = toSnapshot([
      { ...leg({ codeshare: 'IsCodeshared' }), airline: { name: 'Partner' } },
      leg({ codeshare: 'IsOperator' }),
    ])!;
    expect(s.airline).toBe('Air Peace');
  });

  it('returns null when no leg touches Port Harcourt', () => {
    expect(toSnapshot([leg({ from: 'ABV', to: 'LOS' })])).toBeNull();
    expect(toSnapshot([])).toBeNull();
  });

  it('marks foreign routes and the international terminal as international', () => {
    expect(toSnapshot([leg({ from: 'ADD', fromCountry: 'ET' })])!.international).toBe(true);
    expect(toSnapshot([leg({})], { internationalTerminal: true })!.international).toBe(true);
  });

  it('maps provider statuses to our states', () => {
    expect(deriveState('Canceled', null, null, 'ARRIVAL')).toBe('CANCELLED');
    expect(deriveState('CanceledUncertain', null, null, 'ARRIVAL')).toBe('CANCELLED');
    expect(deriveState('Diverted', null, null, 'ARRIVAL')).toBe('DIVERTED');
    expect(deriveState('Arrived', null, null, 'ARRIVAL')).toBe('LANDED');
    expect(deriveState('EnRoute', null, null, 'ARRIVAL')).toBe('DEPARTED');
    expect(deriveState('Boarding', wat(12), wat(12), 'DEPARTURE')).toBe('SCHEDULED');
    // Late estimate with a calm status still counts as delayed
    expect(deriveState('Expected', wat(12), wat(12, 40), 'ARRIVAL')).toBe('DELAYED');
    expect(deriveState('Expected', wat(12), wat(12, 10), 'ARRIVAL')).toBe('SCHEDULED');
    // Timetable-only flights
    expect(deriveState('Unknown', wat(12), null, 'ARRIVAL')).toBe('SCHEDULED');
    expect(deriveState('Unknown', null, null, 'ARRIVAL')).toBe('UNKNOWN');
  });
});

describe('suggested pick-up times', () => {
  it('arrivals: landing + 30 min (domestic) or 60 min (international), rounded up to 5 min', () => {
    expect(suggestedPickup(toSnapshot([leg({ arr: wat(13, 12) })])!)?.getTime()).toBe(wat(13, 45).getTime());
    expect(suggestedPickup(toSnapshot([leg({ arr: wat(13, 12), from: 'ADD', fromCountry: 'ET' })])!)?.getTime()).toBe(wat(14, 15).getTime());
  });
  it('arrivals follow the latest estimate', () => {
    expect(suggestedPickup(toSnapshot([leg({ arr: wat(13), arrRevised: wat(14) })])!)?.getTime()).toBe(wat(14, 30).getTime());
  });
  it('departures: 3 h before a domestic take-off, 4 h before an international one', () => {
    expect(suggestedPickup(toSnapshot([leg({ from: 'PHC', to: 'LOS', dep: wat(15, 7) })])!)?.getTime()).toBe(wat(12, 5).getTime());
    expect(suggestedPickup(toSnapshot([leg({ from: 'PHC', to: 'ADD', toCountry: 'ET', dep: wat(15) })])!)?.getTime()).toBe(wat(11).getTime());
  });
});

describe('when to check again', () => {
  const s = (state: any, t: Date, direction: any = 'ARRIVAL') => ({ state, direction, scheduledAt: t, estimatedAt: null });
  const now = wat(8).getTime();
  it('checks rarely far ahead and often near the time', () => {
    expect(nextCheckAt(s('SCHEDULED', new Date(now + 48 * H)), now)?.getTime()).toBe(now + 24 * H); // 24 h before
    expect(nextCheckAt(s('SCHEDULED', new Date(now + 12 * H)), now)?.getTime()).toBe(now + 3 * H);
    expect(nextCheckAt(s('SCHEDULED', new Date(now + 5 * H)), now)?.getTime()).toBe(now + H);
    expect(nextCheckAt(s('SCHEDULED', new Date(now + 2 * H)), now)?.getTime()).toBe(now + 15 * MIN);
    expect(nextCheckAt(s('DEPARTED', new Date(now + 2 * H)), now)?.getTime()).toBe(now + 15 * MIN);
  });
  it('stops after the flight is over, cancelled or long past', () => {
    expect(nextCheckAt(s('LANDED', new Date(now)), now)).toBeNull();
    expect(nextCheckAt(s('CANCELLED', new Date(now + 5 * H)), now)).toBeNull();
    expect(nextCheckAt(s('DEPARTED', new Date(now), 'DEPARTURE'), now)).toBeNull();
    expect(nextCheckAt(s('SCHEDULED', new Date(now - 7 * H)), now)).toBeNull();
  });
});

describe('which changes are worth telling', () => {
  const snap = (state: any, est: Date | null, sched = wat(13)) => ({ state, estimatedAt: est, scheduledAt: sched });
  it('first check: only bad news', () => {
    expect(describeChange(null, snap('SCHEDULED', wat(13)))).toBeNull();
    expect(describeChange(null, snap('CANCELLED', null))).toBe('CANCELLED');
    expect(describeChange(null, snap('DELAYED', wat(14)))).toBe('DELAYED');
  });
  it('state changes', () => {
    expect(describeChange({ state: 'SCHEDULED', estimatedAt: wat(13) }, snap('DELAYED', wat(14)))).toBe('DELAYED');
    expect(describeChange({ state: 'DELAYED', estimatedAt: wat(14) }, snap('SCHEDULED', wat(13)))).toBe('BACK_ON_TIME');
    expect(describeChange({ state: 'DELAYED', estimatedAt: wat(14) }, snap('CANCELLED', null))).toBe('CANCELLED');
    expect(describeChange({ state: 'SCHEDULED', estimatedAt: wat(13) }, snap('LANDED', wat(13)))).toBe('LANDED');
    expect(describeChange({ state: 'UNKNOWN', estimatedAt: null }, snap('SCHEDULED', wat(13)))).toBeNull();
  });
  it('a delay growing by 15 minutes or more is a time change; small drift is not', () => {
    expect(describeChange({ state: 'DELAYED', estimatedAt: wat(14) }, snap('DELAYED', wat(14, 30)))).toBe('TIME_CHANGED');
    expect(describeChange({ state: 'DELAYED', estimatedAt: wat(14) }, snap('DELAYED', wat(14, 10)))).toBeNull();
  });
});

describe('moving the pick-up for a late arrival', () => {
  const booking = (o: Partial<any> = {}) => ({
    scheduledAt: wat(13, 45), airportService: 'AIRPORT_PICKUP', airportTerminal: 'PHC_DOMESTIC',
    pickupAddress: PH_AIRPORTS[0].name, status: 'ACCEPTED', ...o,
  });
  it('knows where the pick-up is', () => {
    expect(pickupIsAtAirport(booking())).toBe(true);
    expect(pickupIsAtAirport(booking({ airportService: 'AIRPORT_DROPOFF' }))).toBe(false);
    expect(pickupIsAtAirport(booking({ airportService: 'AIRPORT_ROUND_TRIP' }))).toBe(true);
    expect(pickupIsAtAirport(booking({ airportService: 'AIRPORT_ROUND_TRIP', pickupAddress: '5 Aba Rd' }))).toBe(false);
  });
  it('moves an airport pick-up to landing + buffer only when the current time no longer works', () => {
    const late = toSnapshot([leg({ arr: wat(13), arrRevised: wat(14, 20) })])!;
    expect(neededPickup(booking(), wat(13), late)?.getTime()).toBe(wat(14, 50).getTime());
    const onTime = toSnapshot([leg({ arr: wat(13), arrRevised: wat(13, 10) })])!;
    expect(neededPickup(booking(), wat(13), onTime)).toBeNull();
  });
  it('trips from the customer\'s address move by the same amount as the flight', () => {
    const b = booking({ airportService: 'AIRPORT_ROUND_TRIP', pickupAddress: '5 Aba Rd', scheduledAt: wat(12) });
    const late = toSnapshot([leg({ arr: wat(13), arrRevised: wat(14) })])!;
    expect(neededPickup(b, wat(13), late)?.getTime()).toBe(wat(13).getTime());
  });
  it('never moves an upgraded ride (the driver is already heading to the original pick-up)', () => {
    const late = toSnapshot([leg({ arr: wat(13), arrRevised: wat(15) })])!;
    const b = { ...booking({ status: 'ACCEPTED' }), upgrade: { paymentStatus: 'PAID' } };
    expect(neededPickup(b, wat(13), late)).toBeNull();
    expect(neededPickup({ ...b, upgrade: { paymentStatus: 'UNPAID' } }, wat(13), late)).not.toBeNull();
  });
  it('never moves departures, started trips or cancelled flights', () => {
    const late = toSnapshot([leg({ arr: wat(13), arrRevised: wat(15) })])!;
    expect(neededPickup(booking({ status: 'IN_PROGRESS' }), wat(13), late)).toBeNull();
    const dep = toSnapshot([leg({ from: 'PHC', to: 'LOS', dep: wat(15), depRevised: wat(17) })])!;
    expect(neededPickup(booking({ airportService: 'AIRPORT_DROPOFF' }), wat(15), dep)).toBeNull();
    const cancelled = toSnapshot([leg({ status: 'Canceled' })])!;
    expect(neededPickup(booking(), wat(13), cancelled)).toBeNull();
  });
  it('limits automatic moves to 3 hours and opening hours', () => {
    expect(shiftProblem(wat(13), wat(15))).toBeNull();
    expect(shiftProblem(wat(13), wat(16, 30))).toMatch(/more than 3 hours/);
    expect(shiftProblem(wat(20), wat(22, 30))).toMatch(/opening hours/);
  });
});

describe('the status check tells the right people', () => {
  const base = {
    id: 'b1', trackingId: 'LOG-1', customerId: 'cust', driverId: 'drv', vehicleId: null, vehicleChosen: false,
    status: 'ACCEPTED', paymentStatus: 'PAID', packageType: 'Airport Schedule', airportService: 'AIRPORT_PICKUP',
    airportTerminal: 'PHC_DOMESTIC', pickupAddress: PH_AIRPORTS[0].name, scheduledAt: wat(13, 45), plannedEndAt: wat(16, 45),
    expectedDropoffAt: null, duration: null, flightNumber: 'P47191', flightDate: '2030-12-25', flightDirection: 'ARRIVAL',
    flightVerified: true, flightState: 'SCHEDULED', flightEstimatedAt: wat(13, 10), flightNote: null,
  };
  let current: any = base;
  const setBooking = (b: any) => { current = b; db.booking.findUnique.mockResolvedValue(b); };
  beforeEach(() => {
    vi.clearAllMocks();
    db.booking.update.mockImplementation(async ({ data }: any) => ({ ...current, ...data }));
    db.user.findUnique.mockResolvedValue({ email: 'customer@example.com' });
    db.user.findMany.mockResolvedValue([{ email: 'admin1@example.com' }, { email: 'admin2@example.com' }]);
    db.vehicleDriver.findMany.mockResolvedValue([]);
  });

  it('cancelled flight: customer, driver and admins (in-app, push, email, dashboard)', async () => {
    setBooking({ ...base });
    sent.fetchFlights.mockResolvedValue([leg({ status: 'Canceled' })]);
    const r = await checkBookingFlight('b1');
    expect(r.change).toBe('CANCELLED');
    const to = sent.notify.mock.calls.map((c: any[]) => c[0]);
    expect(to).toContain('cust');
    expect(to).toContain('drv');
    expect(sent.admins).toHaveBeenCalledWith(expect.stringContaining('cancelled'), expect.stringContaining('LOG-1'), 'FLIGHT_CANCELLED', 'b1');
    expect(sent.adminEvent).toHaveBeenCalledWith('admin:flight_alert', expect.objectContaining({ bookingId: 'b1', change: 'CANCELLED' }));
    const emails = sent.email.mock.calls.map((c: any[]) => c[0]);
    expect(emails).toEqual(expect.arrayContaining(['customer@example.com', 'admin1@example.com', 'admin2@example.com']));
    // Checking stops
    expect(db.booking.update.mock.calls.at(-1)![0].data.flightNextCheckAt).toBeNull();
  });

  it('late arrival: the pick-up moves and customer and driver are told', async () => {
    setBooking({ ...base });
    sent.fetchFlights.mockResolvedValue([leg({ arr: wat(13, 10), arrRevised: wat(14, 20), status: 'Delayed' })]);
    const r = await checkBookingFlight('b1');
    expect(r.change).toBe('DELAYED');
    expect(r.moved?.getTime()).toBe(wat(14, 50).getTime());
    const moveCall = db.booking.update.mock.calls.find((c: any[]) => c[0].data.scheduledAt);
    expect(moveCall![0].data.scheduledAt.getTime()).toBe(wat(14, 50).getTime());
    expect(moveCall![0].data.plannedEndAt.getTime()).toBe(wat(17, 50).getTime());
    const driverMsg = sent.notify.mock.calls.find((c: any[]) => c[0] === 'drv')!;
    expect(driverMsg[2]).toMatch(/moved/);
    // 70 min late: admins hear about it too
    expect(sent.admins).toHaveBeenCalled();
    // Customer gets an email because the time moved
    expect(sent.email.mock.calls.map((c: any[]) => c[0])).toContain('customer@example.com');
  });

  it('a move that would break opening hours is left to admins, who are emailed', async () => {
    setBooking({ ...base, scheduledAt: wat(19, 45), flightEstimatedAt: wat(19, 10) });
    sent.fetchFlights.mockResolvedValue([leg({ arr: wat(19, 10), arrRevised: wat(21, 50), status: 'Delayed' })]);
    const r = await checkBookingFlight('b1');
    expect(r.moved).toBeNull();
    expect(r.blocked).toMatch(/opening hours/);
    expect(db.booking.update.mock.calls.some((c: any[]) => c[0].data.scheduledAt)).toBe(false);
    expect(sent.admins).toHaveBeenCalledWith(expect.any(String), expect.stringContaining("couldn't be moved"), 'FLIGHT_DELAYED', 'b1');
    expect(sent.email.mock.calls.map((c: any[]) => c[0])).toContain('admin1@example.com');
  });

  it('before a driver accepts, the drivers of the reserved car are told', async () => {
    setBooking({ ...base, driverId: null, status: 'AWAITING_DRIVER', vehicleId: 'car1' });
    db.vehicleDriver.findMany.mockResolvedValue([{ driverId: 'd1' }, { driverId: 'd2' }]);
    sent.fetchFlights.mockResolvedValue([leg({ status: 'Canceled' })]);
    await checkBookingFlight('b1');
    const to = sent.notify.mock.calls.map((c: any[]) => c[0]);
    expect(to).toEqual(expect.arrayContaining(['cust', 'd1', 'd2']));
  });

  it('nothing new: nobody is disturbed', async () => {
    setBooking({ ...base });
    sent.fetchFlights.mockResolvedValue([leg({ arr: wat(13, 10) })]);
    const r = await checkBookingFlight('b1');
    expect(r.change).toBeNull();
    expect(sent.notify).not.toHaveBeenCalled();
    expect(sent.admins).not.toHaveBeenCalled();
  });

  it('landed: only the driver is told to head to the meeting point', async () => {
    setBooking({ ...base, flightState: 'DEPARTED' });
    sent.fetchFlights.mockResolvedValue([leg({ arr: wat(13, 10), status: 'Arrived' })]);
    const r = await checkBookingFlight('b1');
    expect(r.change).toBe('LANDED');
    expect(sent.notify.mock.calls.map((c: any[]) => c[0])).toEqual(['drv']);
  });
});

describe('airports and sign-in length', () => {
  it('the app and server list the same airports', () => {
    expect(APP_AIRPORTS.map((a) => [a.id, a.name, a.lga])).toEqual(PH_AIRPORTS.map((a) => [a.id, a.name, a.lga]));
  });
  it('sign-in lasts as long as the user chose; admins always 8 hours', () => {
    expect(SESSION_DAY_OPTIONS).toEqual([0, 1, 7, 14, 30, 90]);
    expect(sessionLifetime('INDIVIDUAL', 7)).toBe('7d');
    expect(sessionLifetime('DRIVER', 30)).toBe('30d');
    expect(sessionLifetime('BUSINESS', 0)).toBe('12h');
    expect(sessionLifetime('INDIVIDUAL', 5)).toBe('1d'); // not an option: default
    expect(sessionLifetime('ADMIN', 90)).toBe('8h');
  });
});
