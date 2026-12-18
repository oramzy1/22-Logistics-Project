import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  user: null as unknown,
  aggregateArgs: null as unknown,
  spend: 0 as number | null,
}));
vi.mock('../../Backend/src/lib/prisma', () => ({
  default: {
    user: { findUnique: vi.fn(async () => h.user) },
    booking: {
      aggregate: vi.fn(async (args: unknown) => {
        h.aggregateArgs = args;
        return { _sum: { totalAmount: h.spend } };
      }),
    },
  },
}));

import {
  bookingScope, BusinessContext, canManageTeam, canViewCompany, generateInviteCode, getBusinessContext,
  hashInviteCode, inviteExpiry, isBusinessProfileComplete, memberScope, memberSpendThisMonth, monthKey, monthRange, normalizeEmail,
  normalizeInviteCode, resolveTripProfile,
} from '../../Backend/src/lib/business';

const ctx = (over: Partial<BusinessContext>): BusinessContext => ({
  userId: 'u1', businessId: 'b1', ownerUserId: 'owner1', companyName: 'Acme', logoUrl: null, role: 'STAFF',
  memberId: 'm1', department: null, monthlyLimit: null, ...over,
});

beforeEach(() => {
  h.user = null;
  h.spend = 0;
});

describe('invitation codes', () => {
  it('are 8 characters without look-alike characters, and vary', () => {
    const codes = new Set(Array.from({ length: 200 }, generateInviteCode));
    expect(codes.size).toBeGreaterThan(195);
    for (const c of codes) expect(c).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$/);
  });

  it('hash ignores case, spaces and dashes the user may type; raw code is never the hash', () => {
    const code = 'K7M2QX9P';
    expect(hashInviteCode(' k7m2-qx9p ')).toBe(hashInviteCode(code));
    expect(hashInviteCode(code)).toMatch(/^[a-f0-9]{64}$/);
    expect(hashInviteCode(code)).not.toContain(code);
    expect(hashInviteCode('K7M2QX9Q')).not.toBe(hashInviteCode(code));
    expect(normalizeInviteCode(42)).toBe('');
  });

  it('expire after 7 days; emails compare case-insensitively', () => {
    const from = new Date('2026-03-01T10:00:00Z');
    expect(inviteExpiry(from).toISOString()).toBe('2026-03-08T10:00:00.000Z');
    expect(normalizeEmail('  Ada@Company.COM ')).toBe('ada@company.com');
    expect(normalizeEmail(undefined)).toBe('');
  });
});

describe('months in Nigerian time (WAT, UTC+1)', () => {
  it('11:30pm UTC on the last day already counts as next month in Lagos', () => {
    expect(monthKey(new Date('2026-01-31T23:30:00Z'))).toBe('2026-02');
    expect(monthKey(new Date('2026-01-31T22:30:00Z'))).toBe('2026-01');
  });

  it('range starts at Lagos midnight and handles December → January', () => {
    const r = monthRange('2026-12');
    expect(r.start.toISOString()).toBe('2026-11-30T23:00:00.000Z');
    expect(r.end.toISOString()).toBe('2026-12-31T23:00:00.000Z');
    expect(monthRange('2026-13').key).toBe(monthKey()); // invalid → current month
    expect(monthRange(undefined).key).toBe(monthKey());
  });
});

describe('roles and access', () => {
  it('only owner and administrators manage the team and see the whole company', () => {
    expect(['OWNER', 'ADMIN', 'MANAGER', 'STAFF'].map((r) => canManageTeam(r as never))).toEqual([true, true, false, false]);
    expect(['OWNER', 'ADMIN', 'MANAGER', 'STAFF'].map((r) => canViewCompany(r as never))).toEqual([true, true, false, false]);
  });

  it('booking visibility: company / department + own / own only — always inside the company', () => {
    // Company-wide = company bookings + the owner's earlier business-mode trips;
    // never the owner's Individual Mode (personal) trips.
    const company = {
      OR: [{ businessId: 'b1' }, { businessId: null, customerId: 'owner1', rideType: 'BUSINESS' }],
    };
    expect(bookingScope(ctx({ role: 'OWNER', memberId: null, userId: 'owner1' }))).toEqual(company);
    expect(bookingScope(ctx({ role: 'ADMIN' }))).toEqual(company);
    expect(bookingScope(ctx({ role: 'MANAGER', department: 'Finance' }))).toEqual({
      businessId: 'b1', OR: [{ department: 'Finance' }, { customerId: 'u1' }],
    });
    // A manager with no department falls back to their own trips
    expect(bookingScope(ctx({ role: 'MANAGER' }))).toEqual({ businessId: 'b1', customerId: 'u1' });
    expect(bookingScope(ctx({ role: 'STAFF', department: 'Finance' }))).toEqual({ businessId: 'b1', customerId: 'u1' });
  });

  it('member visibility follows the same rules', () => {
    expect(memberScope(ctx({ role: 'ADMIN' }))).toEqual({ businessId: 'b1' });
    expect(memberScope(ctx({ role: 'MANAGER', department: 'Ops' }))).toEqual({ businessId: 'b1', department: 'Ops' });
    expect(memberScope(ctx({ role: 'STAFF' }))).toEqual({ businessId: 'b1', userId: 'u1' });
  });
});

describe('getBusinessContext', () => {
  const company = { id: 'b1', companyName: 'Acme', logoUrl: null };

  it('a BUSINESS account with a profile is the owner', async () => {
    h.user = { role: 'BUSINESS', businessProfile: company, memberships: [] };
    expect(await getBusinessContext('u1')).toMatchObject({ role: 'OWNER', businessId: 'b1', memberId: null, ownerUserId: 'u1' });
  });

  it('an individual with an active membership schedules for the company', async () => {
    h.user = {
      role: 'INDIVIDUAL', businessProfile: null,
      memberships: [{
        id: 'm9', role: 'MANAGER', department: 'Finance', monthlyLimit: 50000,
        business: { ...company, userId: 'owner1', user: { isActive: true, isDeleted: false } },
      }],
    };
    expect(await getBusinessContext('u1')).toMatchObject({
      ownerUserId: 'owner1',
      role: 'MANAGER', memberId: 'm9', department: 'Finance', monthlyLimit: 50000, companyName: 'Acme',
    });
  });

  it('staff lose access when the company account is deactivated or deleted', async () => {
    for (const owner of [{ isActive: false, isDeleted: false }, { isActive: true, isDeleted: true }]) {
      h.user = {
        role: 'INDIVIDUAL', businessProfile: null,
        memberships: [{ id: 'm9', role: 'STAFF', department: null, monthlyLimit: null, business: { ...company, user: owner } }],
      };
      expect(await getBusinessContext('u1')).toBeNull();
    }
  });

  it('a plain individual (or unknown user) has no company', async () => {
    h.user = { role: 'INDIVIDUAL', businessProfile: null, memberships: [] };
    expect(await getBusinessContext('u1')).toBeNull();
    h.user = null;
    expect(await getBusinessContext('nobody')).toBeNull();
  });
});

describe('monthly limit spend', () => {
  it('sums only PAID bookings of that member in the Lagos month', async () => {
    h.spend = 42000;
    expect(await memberSpendThisMonth('m1', new Date('2026-05-15T12:00:00Z'))).toBe(42000);
    expect(h.aggregateArgs).toEqual({
      where: {
        memberId: 'm1', paymentStatus: 'PAID',
        createdAt: { gte: new Date('2026-04-30T23:00:00Z'), lt: new Date('2026-05-31T23:00:00Z') },
      },
      _sum: { totalAmount: true },
    });
    h.spend = null;
    expect(await memberSpendThisMonth('m1')).toBe(0);
  });
});

describe('switching to Business Mode', () => {
  const full = { companyName: 'Acme', companyEmail: 'ops@acme.ng', companyAddress: '1 Aba Rd', companyPhone: '+2348000000000' };

  it('needs company name, email, address and phone on file', () => {
    expect(isBusinessProfileComplete(full)).toBe(true);
    expect(isBusinessProfileComplete(null)).toBe(false);
    // Placeholder profile from the old one-tap switch: details still required
    expect(isBusinessProfileComplete({ ...full, companyAddress: '' })).toBe(false);
    expect(isBusinessProfileComplete({ ...full, companyPhone: '   ' })).toBe(false);
  });
});

describe('company or personal trip', () => {
  const staff = ctx({ role: 'STAFF' });
  const owner = ctx({ role: 'OWNER', memberId: null });

  it('keeps a staff personal trip off the company records', () => {
    expect(resolveTripProfile(staff, 'PERSONAL')).toEqual({ business: null });
    expect(resolveTripProfile(ctx({ role: 'MANAGER' }), 'PERSONAL')).toEqual({ business: null });
  });

  it('records company trips, including from older app builds that do not ask', () => {
    expect(resolveTripProfile(staff, 'COMPANY').business).toBe(staff);
    expect(resolveTripProfile(staff, undefined).business).toBe(staff);
  });

  it('leaves owners to their account mode', () => {
    expect(resolveTripProfile(owner, 'PERSONAL').business).toBe(owner);
  });

  it('refuses a company trip from someone who is no longer on the team', () => {
    expect(resolveTripProfile(null, 'COMPANY')).toMatchObject({ business: null, error: expect.any(String) });
    expect(resolveTripProfile(null, 'PERSONAL')).toEqual({ business: null });
  });
});
