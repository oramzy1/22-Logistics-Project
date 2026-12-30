// Sign-up and Settings → Require Email Verification.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  requireVerification: true,
  created: [] as Record<string, any>[],
  verifyMail: vi.fn(async () => {}),
}));

vi.mock('../../Backend/src/lib/prisma', () => ({
  default: {
    user: {
      findUnique: vi.fn(async () => null),
      create: vi.fn(async ({ data }: any) => {
        const { businessProfile, ...rest } = data;
        const u = {
          id: `u${h.created.length + 1}`, authProvider: 'email', avatarUrl: null, isActive: true, isVerified: false,
          sessionDays: 1, driverProfile: null, businessProfile: businessProfile ? { logoUrl: null, ...businessProfile.create } : null,
          ...rest,
        };
        h.created.push(u);
        return u;
      }),
    },
  },
}));
vi.mock('../../Backend/src/lib/appSwitches', () => ({
  getSwitch: vi.fn(async (k: string) => (k === 'require_email_verification' ? h.requireVerification : true)),
  BUSINESS_PAUSED_MESSAGE: 'paused',
  VERIFY_FIRST_MESSAGE: 'verify first',
}));
vi.mock('../../Backend/src/lib/email.service', () => ({
  sendVerificationEmail: h.verifyMail,
  sendPasswordResetEmail: vi.fn(async () => {}),
  sendWelcomeEmail: vi.fn(async () => {}),
}));
vi.mock('../../Backend/src/lib/promoMilestones', () => ({ grantNewUserPromo: vi.fn(async () => {}) }));

process.env.JWT_SECRET = 'unit-test-secret-unit-test-secret-123';
const { register } = await import('../../Backend/src/controllers/auth.controller');

async function signUp(body: Record<string, unknown>) {
  const res: any = { statusCode: 200, body: null };
  res.status = (c: number) => ((res.statusCode = c), res);
  res.json = (b: unknown) => ((res.body = b), res);
  await register({ body } as any, res);
  return res;
}

const person = (role: string) => ({ role, email: 'New@Example.com', password: 'Str0ng!Passw0rd', name: 'New Person', phone: '+2348000000000' });
const company = {
  role: 'BUSINESS', password: 'Str0ng!Passw0rd', companyName: 'Acme', companyEmail: 'ops@acme.test', companyAddress: 'PH',
  companyPhone: '+2348000000001', adminName: 'Ada', adminEmail: 'Ada@Acme.test', adminPhone: '+2348000000002',
};

beforeEach(() => {
  h.requireVerification = true;
  h.created = [];
  h.verifyMail.mockClear();
});

describe('sign-up with email verification required (default)', () => {
  it('sends a code and asks the app to show the code screen', async () => {
    const res = await signUp(person('INDIVIDUAL'));
    expect(res.statusCode).toBe(201);
    expect(res.body.verificationRequired).toBe(true);
    expect(res.body.token).toBeUndefined();
    expect(h.verifyMail).toHaveBeenCalledOnce();
  });
});

describe('sign-up with email verification switched off', () => {
  beforeEach(() => { h.requireVerification = false; });

  it('individuals are signed straight in, with no code sent', async () => {
    const res = await signUp(person('INDIVIDUAL'));
    expect(res.statusCode).toBe(201);
    expect(res.body.verificationRequired).toBe(false);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.user.email).toBe('new@example.com');
    expect(h.verifyMail).not.toHaveBeenCalled();
  });

  it('businesses are signed straight in too', async () => {
    const res = await signUp(company);
    expect(res.statusCode).toBe(201);
    expect(res.body.verificationRequired).toBe(false);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.user.role).toBe('BUSINESS');
    expect(h.verifyMail).not.toHaveBeenCalled();
  });

  it('drivers still confirm their email', async () => {
    const res = await signUp(person('DRIVER'));
    expect(res.statusCode).toBe(201);
    expect(res.body.verificationRequired).toBe(true);
    expect(res.body.token).toBeUndefined();
    expect(h.verifyMail).toHaveBeenCalledOnce();
  });
});
