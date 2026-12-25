import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  prisma: {
    user: { findUnique: vi.fn(), findUniqueOrThrow: vi.fn(), findFirst: vi.fn(), findMany: vi.fn(), update: vi.fn(async () => ({})), create: vi.fn() },
    adminProfile: { upsert: vi.fn(async () => ({})) },
    adminInvite: { findFirst: vi.fn(), updateMany: vi.fn(async () => ({ count: 1 })), create: vi.fn(async () => ({ id: 'inv1' })) },
    adminAuditLog: { create: vi.fn(async () => ({})) },
    booking: { findUnique: vi.fn(), updateMany: vi.fn(async () => ({ count: 1 })) },
    appSettings: { findMany: vi.fn(async () => []) },
    $transaction: vi.fn(),
  },
  security: vi.fn(async (): Promise<unknown> => null),
  challenge: vi.fn(async (): Promise<unknown> => null),
  inviteMail: vi.fn(async () => {}),
  refund: vi.fn(),
  notify: vi.fn(async () => {}),
  compare: vi.fn(async (a: string, b: string) => `hash:${a}` === b),
}));
vi.mock('../../Backend/src/lib/prisma', () => ({ default: h.prisma }));
vi.mock('../../Backend/node_modules/bcryptjs', () => ({
  default: { compare: h.compare, hash: async (v: string) => `hash:${v}` }, compare: h.compare, hash: async (v: string) => `hash:${v}`,
}));
vi.mock('../../Backend/src/lib/email.service', () => ({ sendAdminInviteEmail: h.inviteMail, sendPromoEmail: vi.fn(), sendSecurityCodeEmail: vi.fn() }));
vi.mock('../../Backend/src/lib/socket', () => ({ getIO: () => ({ to: () => ({ emit: vi.fn() }) }), emitToAdmin: vi.fn() }));
vi.mock('../../Backend/src/lib/notifications', () => ({ createNotification: h.notify, notifyAdmins: vi.fn() }));
vi.mock('../../Backend/src/lib/redis', () => ({ cacheGet: async () => null, cacheSet: async () => {}, cacheDel: async () => {} }));
vi.mock('../../Backend/src/lib/paystack', () => ({ refundTransaction: h.refund }));
vi.mock('../../Backend/src/lib/twoFactor', async (orig) => ({
  ...(await orig<object>()),
  getSecurity: h.security,
  twoFactorChallenge: h.challenge,
}));

process.env.JWT_SECRET = 'unit-test-secret-unit-test-secret-123';

import { cleanPermissions, forgetAdminAccess, permissionsFor, ROLE_PERMISSIONS } from '../../Backend/src/lib/adminAccess';
import { requirePermission } from '../../Backend/src/middlewares/auth.middleware';
import { adminLogin, resolveRefund } from '../../Backend/src/controllers/admin.controller';
import { acceptAdminInvite, inviteAdmin, setAdminActive, updateAdminAccess } from '../../Backend/src/controllers/adminTeam.controller';
import { hashInviteCode } from '../../Backend/src/lib/business';
import { getSwitches } from '../../Backend/src/lib/appSwitches';

const me = { id: 'a1', name: 'Ada', email: 'ada@mail.com', role: 'ADMIN', isActive: true, isDeleted: false, isVerified: true, password: 'hash:right' };
type Out = { status: number; body: any; next: boolean };
const call = async (fn: (req: any, res: any, next?: any) => unknown, body: object = {}, params: object = {}): Promise<Out> => {
  const out: Out = { status: 200, body: undefined, next: false };
  const res = { status: (s: number) => { out.status = s; return res; }, json: (b: unknown) => { out.body = b; return res; } };
  await fn({ body, params, user: { id: 'a1', role: 'ADMIN' } }, res, () => { out.next = true; });
  return out;
};
const asAdmin = (profile: object | null, extra: object = {}) =>
  h.prisma.user.findUnique.mockImplementation(async ({ select }: any) =>
    select?.adminProfile !== undefined || select?.role ? { ...me, ...extra, adminProfile: profile } : { ...me, ...extra });

beforeEach(() => {
  vi.clearAllMocks();
  forgetAdminAccess();
  h.security.mockResolvedValue(null);
  h.challenge.mockResolvedValue(null);
  h.prisma.adminInvite.updateMany.mockResolvedValue({ count: 1 });
  h.prisma.booking.updateMany.mockResolvedValue({ count: 1 });
});

describe('roles', () => {
  it('maps fixed roles to their areas, and custom roles to the chosen ones only', () => {
    expect(permissionsFor('SUPER_ADMIN', [])).toContain('admins');
    expect(permissionsFor('FINANCE', ['admins'])).toEqual([...ROLE_PERMISSIONS.FINANCE]);
    expect(permissionsFor('CUSTOM', ['support', 'nope', 'support'])).toEqual(['support']);
    expect(cleanPermissions('admins')).toEqual([]);
  });

  it('only Super Admin manages admins', () => {
    for (const r of ['OPERATIONS', 'FINANCE', 'SUPPORT'] as const) expect(ROLE_PERMISSIONS[r]).not.toContain('admins');
  });
});

describe('permission check on each request', () => {
  it('lets an admin without a role row do everything (accounts from before roles)', async () => {
    asAdmin(null);
    expect((await call(requirePermission('settings'))).next).toBe(true);
  });

  it('refuses an area the role does not include', async () => {
    asAdmin({ adminRole: 'SUPPORT', permissions: [], require2fa: false });
    const r = await call(requirePermission('payments'));
    expect(r).toMatchObject({ status: 403, next: false, body: { code: 'NO_PERMISSION' } });
    forgetAdminAccess();
    expect((await call(requirePermission('payments', 'support'))).next).toBe(true);
  });

  it('signs out a deactivated admin straight away', async () => {
    asAdmin(null, { isActive: false });
    expect((await call(requirePermission('dashboard'))).status).toBe(401);
  });
});

describe('required two-step at sign-in', () => {
  it('sends a setup token, not a session, until two-step is on', async () => {
    asAdmin({ adminRole: 'OPERATIONS', permissions: [], require2fa: true });
    const r = await call(adminLogin, { email: 'ada@mail.com', password: 'right' });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe('TWO_FACTOR_SETUP_REQUIRED');
    expect(r.body.setupToken).toBeTruthy();
    expect(r.body.token).toBeUndefined();
  });

  it('signs in normally once a method is on', async () => {
    asAdmin({ adminRole: 'OPERATIONS', permissions: [], require2fa: true });
    h.security.mockResolvedValue({ totpEnabled: true, emailEnabled: false });
    const r = await call(adminLogin, { email: 'ada@mail.com', password: 'right' });
    expect(r.status).toBe(200);
    expect(r.body.token).toBeTruthy();
  });
});

describe('invitations', () => {
  it("won't turn a customer's email into an admin", async () => {
    h.prisma.user.findUnique.mockResolvedValue({ role: 'INDIVIDUAL' });
    const r = await call(inviteAdmin, { email: 'cust@mail.com', name: 'C', adminRole: 'SUPPORT' });
    expect(r.status).toBe(409);
    expect(h.inviteMail).not.toHaveBeenCalled();
  });

  it('needs at least one area for a custom role', async () => {
    h.prisma.user.findUnique.mockResolvedValue(null);
    expect((await call(inviteAdmin, { email: 'n@mail.com', name: 'N', adminRole: 'CUSTOM', permissions: [] })).status).toBe(400);
  });

  it('emails a code and stores only its hash', async () => {
    h.prisma.user.findUnique.mockImplementation(async ({ where }: any) => (where.email ? null : me));
    const r = await call(inviteAdmin, { email: ' New@Mail.com', name: 'Nia', adminRole: 'FINANCE' });
    expect(r.status).toBe(201);
    const data = (h.prisma.adminInvite.create.mock.calls[0] as any)[0].data;
    expect(data).toMatchObject({ email: 'new@mail.com', adminRole: 'FINANCE', require2fa: true, codeHash: hashInviteCode(r.body.code) });
    expect(JSON.stringify(data)).not.toContain(r.body.code);
  });

  it('rejects a wrong code, and asks for two-step setup after a good one', async () => {
    h.prisma.adminInvite.findFirst.mockResolvedValue(null);
    expect((await call(acceptAdminInvite, { email: 'n@mail.com', code: 'ABCD2345', password: 'Strong@Pass1' })).body.code).toBe('INVITE_INVALID');

    const invite = { id: 'inv1', email: 'n@mail.com', name: 'Nia', adminRole: 'FINANCE', permissions: [], require2fa: true, invitedById: 'a1', expiresAt: new Date(Date.now() + 1e6) };
    h.prisma.adminInvite.findFirst.mockResolvedValue(invite);
    h.prisma.user.findUnique.mockImplementation(async ({ where, select }: any) =>
      where.email ? null : { id: 'n1', email: 'n@mail.com', role: 'ADMIN', isActive: true, isDeleted: false, adminProfile: select?.adminProfile !== undefined ? { adminRole: 'FINANCE', permissions: [], require2fa: true } : undefined });
    h.prisma.user.findUniqueOrThrow.mockResolvedValue({ id: 'n1', email: 'n@mail.com', role: 'ADMIN' });
    const created: any[] = [];
    h.prisma.$transaction.mockImplementation(async (fn: any) => fn({
      adminInvite: h.prisma.adminInvite,
      user: { create: async (a: any) => { created.push(a.data); return { id: 'n1' }; } },
    }));
    const r = await call(acceptAdminInvite, { email: 'n@mail.com', code: 'abcd-2345', password: 'Strong@Pass1' });
    expect(r.body.code).toBe('TWO_FACTOR_SETUP_REQUIRED');
    expect(created[0]).toMatchObject({ role: 'ADMIN', isVerified: true, adminProfile: { create: { adminRole: 'FINANCE', require2fa: true } } });
  });
});

describe('changing access', () => {
  it("can't change your own access", async () => {
    expect((await call(updateAdminAccess, { adminRole: 'SUPPORT' }, { userId: 'a1' })).status).toBe(403);
  });

  it('keeps at least one admin who can manage admins', async () => {
    h.prisma.user.findFirst.mockResolvedValue({ id: 'b2', name: 'Bo', isActive: true });
    h.prisma.user.findMany.mockResolvedValue([{ adminProfile: { adminRole: 'SUPPORT', permissions: [] } }]);
    expect((await call(updateAdminAccess, { adminRole: 'SUPPORT' }, { userId: 'b2' })).status).toBe(409);
    expect(h.prisma.adminProfile.upsert).not.toHaveBeenCalled();
  });

  it('removes access when another manager remains', async () => {
    h.prisma.user.findFirst.mockResolvedValue({ id: 'b2', name: 'Bo', isActive: true });
    h.prisma.user.findUnique.mockResolvedValue({ ...me, id: 'b2', adminProfile: null });
    h.prisma.user.findMany.mockResolvedValue([{ adminProfile: null }]);
    expect((await call(setAdminActive, { isActive: false }, { userId: 'b2' })).status).toBe(200);
    expect(h.prisma.user.update).toHaveBeenCalledWith({ where: { id: 'b2' }, data: { isActive: false } });
  });
});

describe('refunds', () => {
  const paid = { id: 'bk1', customerId: 'c1', status: 'CANCELLED', paymentStatus: 'PAID', paymentRef: 'ref1', totalAmount: 50000, trackingId: 'TRK1' };

  it('needs a reason to decline', async () => {
    h.prisma.booking.findUnique.mockResolvedValue(paid);
    expect((await call(resolveRefund, { action: 'decline' }, { id: 'bk1' })).status).toBe(400);
  });

  it('changes nothing when Paystack refuses', async () => {
    h.prisma.booking.findUnique.mockResolvedValue(paid);
    h.refund.mockRejectedValue({ response: { data: { message: 'Insufficient balance' } } });
    const r = await call(resolveRefund, { action: 'paystack' }, { id: 'bk1' });
    expect(r.status).toBe(502);
    expect(r.body.message).toMatch(/Insufficient balance/);
    expect(h.prisma.booking.updateMany).not.toHaveBeenCalled();
  });

  it('marks it refunded and tells the customer', async () => {
    h.prisma.booking.findUnique.mockResolvedValue(paid);
    h.refund.mockResolvedValue({ status: 'pending', amount: 5000000 });
    const r = await call(resolveRefund, { action: 'paystack' }, { id: 'bk1' });
    expect(r.status).toBe(200);
    expect(h.refund).toHaveBeenCalledWith('ref1', undefined);
    expect(h.prisma.booking.updateMany).toHaveBeenCalledWith({ where: { id: 'bk1', paymentStatus: 'PAID' }, data: { paymentStatus: 'REFUNDED', refundRequested: false } });
    expect(h.notify).toHaveBeenCalledWith('c1', 'Refund Processed', expect.any(String), 'REFUND', 'bk1');
  });

  it("won't refund twice", async () => {
    h.prisma.booking.findUnique.mockResolvedValue({ ...paid, paymentStatus: 'REFUNDED' });
    expect((await call(resolveRefund, { action: 'manual' }, { id: 'bk1' })).status).toBe(400);
  });
});

describe('Settings switches', () => {
  it('keep their defaults until an admin changes them', async () => {
    h.prisma.appSettings.findMany.mockResolvedValue([]);
    expect(await getSwitches()).toEqual({ allow_business_registration: true, require_email_verification: true, fleet_enforce: false, fleet_selection: false });
    h.prisma.appSettings.findMany.mockResolvedValue([{ key: 'require_email_verification', value: 'false' }]);
    expect((await getSwitches()).require_email_verification).toBe(false);
  });
});
