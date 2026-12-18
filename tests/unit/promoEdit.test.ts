import { describe, expect, it, vi } from 'vitest';

vi.mock('../../Backend/src/lib/prisma', () => ({ default: {} }));
import { parsePromoInput } from '../../Backend/src/lib/promo';

const saved = {
  description: 'Festive offer', discountType: 'PERCENTAGE' as const, discountValue: 10, minBookingAmount: 20000,
  maxDiscount: 5000, usageLimit: 50, usedCount: 7, expiresAt: new Date('2020-01-01T00:00:00Z'),
  targetType: 'USER_SPECIFIC' as const, targetUserIds: ['u1', 'u2'],
};

describe('editing a promo', () => {
  it('changes only what was sent, keeping a past expiry and the chosen users', () => {
    const { usedCount, ...rest } = saved;
    expect(parsePromoInput({ discountValue: 15 }, saved)).toEqual({ ...rest, discountValue: 15 });
  });

  it('clears optional fields sent as null', () => {
    expect(parsePromoInput({ minBookingAmount: null, maxDiscount: null, usageLimit: null, expiresAt: null, description: null }, saved))
      .toMatchObject({ minBookingAmount: null, maxDiscount: null, usageLimit: null, expiresAt: null, description: null });
  });

  it('makes the chosen expiry day valid until midnight in Nigeria', () => {
    expect(parsePromoInput({ expiresAt: '2099-12-31' }, saved).expiresAt?.toISOString()).toBe('2099-12-31T22:59:59.000Z');
  });

  it('drops the cap on fixed discounts and the users on open promos', () => {
    expect(parsePromoInput({ discountType: 'FIXED', discountValue: 5000, targetType: 'ALL' }, saved))
      .toMatchObject({ maxDiscount: null, targetUserIds: [] });
  });

  it.each([
    [{ discountValue: 0 }, /more than 0/],
    [{ discountValue: 120 }, /100%/],
    [{ discountType: 'FREE' }, /discount type/],
    [{ usageLimit: 3 }, /already been used 7/],
    [{ usageLimit: 10.5 }, /whole number/],
    [{ minBookingAmount: -1 }, /Minimum booking amount/],
    [{ expiresAt: '2020-01-01' }, /in the future/],
    [{ expiresAt: 'soon' }, /valid expiry/],
    [{ targetType: 'DRIVERS' }, /who the promo is for/],
    [{ targetUserIds: [] }, /at least one user/],
  ])('rejects %j', (body, message) => {
    expect(() => parsePromoInput(body, saved)).toThrow(message);
  });

  it('needs a discount value on a new promo', () => {
    expect(() => parsePromoInput({})).toThrow(/Discount value/);
    expect(parsePromoInput({ discountValue: 10 })).toMatchObject({ targetType: 'ALL', usageLimit: null });
  });
});
