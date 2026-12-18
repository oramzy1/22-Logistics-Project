import crypto from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  prisma: {
    user: { findUnique: vi.fn(), update: vi.fn(async () => ({})) },
    adminAuditLog: { findFirst: vi.fn(), create: vi.fn(async () => ({})) },
  },
  challenge: vi.fn(async (): Promise<unknown> => null),
  forget: vi.fn(async () => {}),
  mail: vi.fn(async () => {}),
  compare: vi.fn(async (a: string, b: string) => `hash:${a}` === b),
}));
vi.mock('../../Backend/src/lib/prisma', () => ({ default: h.prisma }));
vi.mock('../../Backend/node_modules/bcryptjs', () => ({ default: { compare: h.compare }, compare: h.compare }));
vi.mock('../../Backend/src/lib/email.service', () => ({ sendVerificationEmail: h.mail, sendPromoEmail: vi.fn() }));
vi.mock('../../Backend/src/lib/socket', () => ({ getIO: vi.fn(), emitToAdmin: vi.fn() }));
vi.mock('../../Backend/src/lib/notifications', () => ({ createNotification: vi.fn(), notifyAdmins: vi.fn() }));
vi.mock('../../Backend/src/lib/twoFactor', () => ({
  twoFactorChallenge: h.challenge, forgetDevices: h.forget,
  sha256: (v: string) => crypto.createHash('sha256').update(v).digest('hex'),
}));

process.env.JWT_SECRET = 'unit-test-secret-unit-test-secret-123';

import { adminLogin } from '../../Backend/src/controllers/admin.controller';
import { confirmAdminEmailChange, markTourSeen, requestAdminEmailChange } from '../../Backend/src/controllers/adminAccount.controller';
import { wrongAppMessage } from '../../Backend/src/lib/session';

const admin = { id: 'a1', name: 'Ada', email: 'ada@mail.com', role: 'ADMIN', isActive: true, isDeleted: false, isVerified: true, password: 'hash:right' };
const call = async (fn: (req: any, res: any) => unknown, body: object) => {
  const out = { status: 200, body: undefined as any };
  const res = { status: (s: number) => { out.status = s; return res; }, json: (b: unknown) => { out.body = b; return res; } };
  await fn({ body, user: { id: 'a1', role: 'ADMIN' } }, res);
  return out;
};

beforeEach(() => {
  vi.clearAllMocks();
  h.prisma.user.findUnique.mockResolvedValue(admin);
  h.challenge.mockResolvedValue(null);
});

describe('admin sign-in', () => {
  it('gives an 8-hour session without leaking the password', async () => {
    const r = await call(adminLogin, { email: 'ADA@mail.com ', password: 'right' });
    expect(r.status).toBe(200);
    const p = JSON.parse(Buffer.from(r.body.token.split('.')[1], 'base64url').toString());
    expect(p.exp - p.iat).toBe(8 * 3600);
    expect(JSON.stringify(r.body)).not.toContain('hash:');
  });

  it('stops for the second step, with no session, when it is on', async () => {
    h.challenge.mockResolvedValue({ code: 'TWO_FACTOR_REQUIRED' });
    const r = await call(adminLogin, { email: 'ada@mail.com', password: 'right', trustToken: 't' });
    expect(r).toEqual({ status: 403, body: { code: 'TWO_FACTOR_REQUIRED' } });
    expect(h.challenge).toHaveBeenCalledWith(expect.objectContaining({ id: 'a1' }), 't');
  });

  it('checks the password before anything about the second step', async () => {
    const r = await call(adminLogin, { email: 'ada@mail.com', password: 'wrong' });
    expect(r.status).toBe(401);
    expect(h.challenge).not.toHaveBeenCalled();
  });

  it('refuses other accounts in the dashboard', () => {
    expect(wrongAppMessage('INDIVIDUAL', 'admin-dashboard')).toMatch(/not an admin/);
    expect(wrongAppMessage('ADMIN', 'admin-dashboard')).toBeNull();
  });
});

describe('changing an admin email', () => {
  it('needs the password, and changes nothing until the new address is confirmed', async () => {
    h.prisma.user.findUnique.mockImplementation(async ({ where }: any) => (where.id ? admin : null));
    expect((await call(requestAdminEmailChange, { newEmail: 'new@mail.com', password: 'wrong' })).status).toBe(400);
    expect(h.mail).not.toHaveBeenCalled();

    expect((await call(requestAdminEmailChange, { newEmail: ' New@Mail.com', password: 'right' })).status).toBe(200);
    const { data } = (h.prisma.user.update.mock.calls[0] as any)[0];
    expect(data.pendingEmail).toBe('new@mail.com');
    expect(data).not.toHaveProperty('email');

    const code = (h.mail.mock.calls[0] as any)[1];
    h.prisma.user.findUnique.mockResolvedValue({ id: 'a1', ...data });
    expect((await call(confirmAdminEmailChange, { code: code === '111111' ? '222222' : '111111' })).status).toBe(400);
    expect((await call(confirmAdminEmailChange, { code })).body.email).toBe('new@mail.com');
    expect(h.forget).toHaveBeenCalledWith('a1');
  });
});

it('records the tour only once', async () => {
  h.prisma.adminAuditLog.findFirst.mockResolvedValueOnce(null).mockResolvedValueOnce({ id: 'x' });
  await call(markTourSeen, {});
  await call(markTourSeen, {});
  expect(h.prisma.adminAuditLog.create).toHaveBeenCalledTimes(1);
});
