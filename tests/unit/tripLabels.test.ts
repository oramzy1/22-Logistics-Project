import { describe, expect, it } from 'vitest';
import * as backend from '../../Backend/src/lib/tripLabels';
import * as driver from '../../Driver/src/utils/tripLabels';
import * as customer from '../../Business-User/src/utils/tripLabels';
import * as admin from '../../ADMIN/src/lib/tripLabels';

const airportPickup = { packageType: 'Airport Schedule', airportService: 'AIRPORT_PICKUP' };
const airportDrop = { packageType: 'Airport Schedule', airportService: 'AIRPORT_DROPOFF' };
const airportRound = { packageType: 'Airport Schedule', airportService: 'AIRPORT_ROUND_TRIP' };
const airportLegacy = { packageType: 'Airport Schedule', airportService: null };
const multiInter = { packageType: 'Multi-day', multiDayTripType: 'INTER_STATE', duration: '3 Days' };
const multiIntra = { packageType: 'Multi-day', multiDayTripType: 'INTRA_STATE', duration: '1 Day' };
const hourly = { packageType: '6 Hours', duration: '09:00 AM - 03:00 PM' };

describe('tripLabels: every app shows the same service text', () => {
  const copies = { backend, driver, customer, admin };

  it.each(Object.entries(copies))('%s copy has identical label maps', (_name, mod) => {
    expect(mod.AIRPORT_SERVICE_LABEL).toEqual(backend.AIRPORT_SERVICE_LABEL);
    expect(mod.MULTI_DAY_LABEL).toEqual(backend.MULTI_DAY_LABEL);
  });

  it.each(Object.entries(copies))('%s copy produces identical serviceSummary', (_name, mod) => {
    for (const b of [airportPickup, airportDrop, airportRound, airportLegacy, multiInter, multiIntra, hourly]) {
      expect(mod.serviceSummary(b)).toBe(backend.serviceSummary(b));
    }
  });

  it('client copies produce identical tripFooter', () => {
    for (const b of [airportPickup, airportDrop, airportRound, airportLegacy, multiInter, hourly]) {
      expect(customer.tripFooter(b)).toEqual(driver.tripFooter(b));
      expect(admin.tripFooter(b)).toEqual(driver.tripFooter(b));
    }
  });
});

describe('serviceSummary', () => {
  it('names the exact airport service', () => {
    expect(backend.serviceSummary(airportPickup)).toBe('Airport Pickup');
    expect(backend.serviceSummary(airportDrop)).toBe('Airport Drop-off');
    expect(backend.serviceSummary(airportRound)).toBe('Airport Round Trip');
  });

  it('falls back for legacy airport bookings with no service stored', () => {
    expect(backend.serviceSummary(airportLegacy)).toBe('Airport Schedule');
  });

  it('includes multi-day trip type and day count', () => {
    expect(backend.serviceSummary(multiInter)).toBe('Multi-day · Inter-State · 3 Days');
    expect(backend.serviceSummary(multiIntra)).toBe('Multi-day · Intra-State · 1 Day');
  });

  it('passes hourly packages through', () => {
    expect(backend.serviceSummary(hourly)).toBe('6 Hours');
  });

  it('treats an upgraded booking (airportService set) as airport', () => {
    expect(backend.serviceSummary({ packageType: '3 Hours', airportService: 'AIRPORT_DROPOFF' })).toBe('Airport Drop-off');
  });
});

describe('driver tripFooter (replaces the hard-coded "Round Trip" sub-label)', () => {
  it('shows pickup / drop-off / round trip for airport rides', () => {
    expect(driver.tripFooter(airportPickup)).toEqual({ label: 'AIRPORT SERVICE', value: 'Pickup', sub: 'Airport Schedule' });
    expect(driver.tripFooter(airportDrop).value).toBe('Drop-off');
    expect(driver.tripFooter(airportRound).value).toBe('Round Trip');
    expect(driver.tripFooter(airportLegacy).value).toBe('Not specified');
  });

  it('shows days and state scope for multi-day rides', () => {
    expect(driver.tripFooter(multiInter)).toEqual({ label: 'MULTI-DAY TRIP', value: '3 Days', sub: 'Inter-State' });
  });

  it('never labels an hourly ride as "Round Trip"', () => {
    const f = driver.tripFooter(hourly);
    expect(f).toEqual({ label: 'SCHEDULED DURATION', value: '6 Hours', sub: '09:00 AM - 03:00 PM' });
    expect(driver.tripFooter({ packageType: '3 Hours' }).sub).toBe('Hourly');
  });
});
