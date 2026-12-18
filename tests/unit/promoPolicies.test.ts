import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  settings: {} as Record<string, string>,
  completed: 0,
  create: vi.fn(),
  notify: vi.fn(),
  email: vi.fn(),
}));
vi.mock('../../Backend/src/lib/prisma', () => ({
  default: {
    appSettings: { findMany: vi.fn(async () => Object.entries(h.settings).map(([key, value]) => ({ key, value }))) },
    booking: { count: vi.fn(async () => h.completed) },
    user: { findUnique: vi.fn(async () => ({ email: 'ada@example.com', name: 'Ada' })) },
    promoCode: { findUnique: vi.fn(async () => null), create: h.create },
  },
}));
vi.mock('../../Backend/src/lib/notifications', () => ({ createNotification: h.notify }));
vi.mock('../../Backend/src/lib/email.service', () => ({ sendPromoEmail: h.email }));

import { checkAndGrantMilestonePromo, grantNewUserPromo } from '../../Backend/src/lib/promoMilestones';

const NOW = new Date('2026-12-18T12:00:00Z');
const ada = { id: 'abcdef12-0000', email: 'ada@example.com', name: 'Ada', role: 'INDIVIDUAL' };
const issued = () => {
  const { code, discountValue, expiresAt } = h.create.mock.calls[0][0].data;
  return { code, discountValue, days: (expiresAt.getTime() - NOW.getTime()) / 86_400_000 };
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  vi.clearAllMocks();
  h.create.mockReset();
  h.settings = {};
});

describe('welcome promo', () => {
  it('gives 10% for 14 days until an admin changes it', async () => {
    await grantNewUserPromo(ada);
    expect(issued()).toEqual({ code: 'NEW10-ABCDEF', discountValue: 10, days: 14 });
    expect(h.notify).toHaveBeenCalledTimes(1);
    expect(h.email).toHaveBeenCalledTimes(1);
  });

  it('follows the admin policy', async () => {
    h.settings = { policy_welcome_discount: '20', policy_welcome_days: '7' };
    await grantNewUserPromo(ada);
    expect(issued()).toEqual({ code: 'NEW20-ABCDEF', discountValue: 20, days: 7 });
  });

  it('is not issued when switched off, or to drivers and businesses', async () => {
    await grantNewUserPromo({ ...ada, role: 'DRIVER' });
    await grantNewUserPromo({ ...ada, role: 'BUSINESS' });
    h.settings = { policy_welcome_enabled: 'false' };
    await grantNewUserPromo(ada);
    expect(h.create).not.toHaveBeenCalled();
  });

  it('never fails the sign-up', async () => {
    h.create.mockRejectedValueOnce(new Error('db down'));
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(grantNewUserPromo(ada)).resolves.toBeUndefined();
    log.mockRestore();
  });
});

describe('milestone promos', () => {
  it.each([[1, 10, 14], [5, 15, 30], [10, 20, 30], [20, 25, 30]])(
    'after %i trips gives the %i%% for %i days shown on the admin page', async (trips, discountValue, days) => {
      h.completed = trips;
      await checkAndGrantMilestonePromo(ada.id);
      expect(issued()).toMatchObject({ discountValue, days });
    });

  it('follows saved policies, and ignores blank ones', async () => {
    h.completed = 5;
    h.settings = { milestone_5_discount: '18', milestone_5_days: '' };
    await checkAndGrantMilestonePromo(ada.id);
    expect(issued()).toMatchObject({ discountValue: 18, days: 30 });
  });

  it('gives nothing between milestones or when switched off', async () => {
    h.completed = 6;
    await checkAndGrantMilestonePromo(ada.id);
    h.completed = 5;
    h.settings = { milestone_5_enabled: 'false' };
    await checkAndGrantMilestonePromo(ada.id);
    expect(h.create).not.toHaveBeenCalled();
  });
});
