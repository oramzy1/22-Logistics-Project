// "Stay signed in": PATCH /security/session and the token lifetimes it hands out.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import jwt from 'jsonwebtoken';

const h = vi.hoisted(() => ({ user: null as Record<string, any> | null }));

vi.mock('../../Backend/src/lib/prisma', () => ({
  default: {
    user: {
      update: vi.fn(async ({ data }: any) => Object.assign(h.user!, data)),
      findUnique: vi.fn(async () => h.user),
    },
  },
}));
vi.mock('../../Backend/src/lib/email.service', () => ({ sendSecurityCodeEmail: vi.fn(async () => {}) }));

process.env.JWT_SECRET = 'unit-test-secret-unit-test-secret-123';

const { setSessionLength } = await import('../../Backend/src/controllers/security.controller');
const { buildSession, sessionLifetime } = await import('../../Backend/src/lib/session');

function call(role: string, body: unknown) {
  const res: any = { statusCode: 200, body: null };
  res.status = (c: number) => ((res.statusCode = c), res);
  res.json = (b: unknown) => ((res.body = b), res);
  return Promise.resolve(setSessionLength({ user: { id: 'u1', role }, body } as any, res, () => {})).then(() => res);
}

const lifetimeHours = (token: string) => {
  const d = jwt.decode(token) as { iat: number; exp: number };
  return (d.exp - d.iat) / 3600;
};

beforeEach(() => {
  h.user = { id: 'u1', role: 'INDIVIDUAL', sessionDays: 1 };
});

describe('setSessionLength', () => {
  it('saves the choice and returns a token that lasts that long', async () => {
    const res = await call('INDIVIDUAL', { days: 30 });
    expect(res.statusCode).toBe(200);
    expect(res.body.sessionDays).toBe(30);
    expect(h.user!.sessionDays).toBe(30);
    expect(lifetimeHours(res.body.token)).toBe(30 * 24);
  });

  it('"every time" (0) gives a short 12-hour token', async () => {
    const res = await call('DRIVER', { days: 0 });
    expect(res.statusCode).toBe(200);
    expect(lifetimeHours(res.body.token)).toBe(12);
  });

  it('rejects values that are not offered', async () => {
    for (const days of [2, -1, '7', null, 365]) {
      const res = await call('INDIVIDUAL', { days });
      expect(res.statusCode).toBe(400);
    }
    expect(h.user!.sessionDays).toBe(1);
  });

  it('refuses admins (always 8 hours)', async () => {
    const res = await call('ADMIN', { days: 30 });
    expect(res.statusCode).toBe(400);
    expect(h.user!.sessionDays).toBe(1);
  });
});

describe('session tokens at sign-in', () => {
  const base = { id: 'u1', email: 'a@b.c', phone: '', name: 'A', authProvider: 'email', avatarUrl: null, isActive: true, isVerified: true, driverProfile: null, businessProfile: null };

  it('use the saved choice and report it to the app', () => {
    const s = buildSession({ ...base, role: 'INDIVIDUAL', sessionDays: 7 } as any);
    expect(lifetimeHours(s.token)).toBe(7 * 24);
    expect(s.user.sessionDays).toBe(7);
  });

  it('fall back to 1 day for unknown values, and admins stay at 8 hours', () => {
    expect(sessionLifetime('INDIVIDUAL', 5)).toBe('1d');
    expect(sessionLifetime('INDIVIDUAL', null)).toBe('1d');
    const admin = buildSession({ ...base, role: 'ADMIN', sessionDays: 90 } as any);
    expect(lifetimeHours(admin.token)).toBe(8);
  });
});
