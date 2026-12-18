import { beforeEach, describe, expect, it, vi } from 'vitest';

// A one-user stand-in for the two tables, honouring the conditional updates the limits rely on.
const h = vi.hoisted(() => ({
  row: null as Record<string, any> | null,
  devices: [] as Record<string, any>[],
  missing: false,
  mail: vi.fn(async () => {}),
}));

const matches = (row: Record<string, any>, where: Record<string, any>): boolean =>
  Object.entries(where).every(([k, c]) => {
    if (k === 'OR') return c.some((w: Record<string, any>) => matches(row, w));
    const v = row[k];
    if (c === null || typeof c !== 'object') return v === c;
    if ('has' in c) return v.includes(c.has);
    if ('in' in c) return c.in.includes(v);
    if (v === null || v === undefined) return false;
    if ('lt' in c) return v < c.lt;
    if ('lte' in c) return v <= c.lte;
    if ('gt' in c) return v > c.gt;
    throw new Error(`unhandled filter ${k}`);
  });
const apply = (row: Record<string, any>, data: Record<string, any>) => {
  for (const [k, v] of Object.entries(data)) row[k] = v && typeof v === 'object' && 'increment' in v ? row[k] + v.increment : v;
};
const blank = (userId: string) => ({
  userId, emailEnabled: false, totpEnabled: false, totpSecret: null, totpLastStep: null, recoveryCodes: [],
  verifyEveryDays: 30, emailCode: null, emailCodeExpiry: null, failedAttempts: 0, lockedUntil: null,
});

vi.mock('../../Backend/src/lib/prisma', () => {
  const guard = () => { if (h.missing) throw Object.assign(new Error('no table'), { code: 'P2021' }); };
  return {
    default: {
      userSecurity: {
        findUnique: async () => { guard(); return h.row ? { ...h.row } : null; },
        upsert: async ({ update, create }: any) => { guard(); if (h.row) apply(h.row, update); else h.row = { ...blank('u1'), ...create }; },
        update: async ({ data }: any) => { apply(h.row!, data); },
        updateMany: async ({ where, data }: any) => {
          if (!h.row || !matches(h.row, where)) return { count: 0 };
          apply(h.row, data);
          return { count: 1 };
        },
        deleteMany: async () => { guard(); h.row = null; },
      },
      trustedDevice: {
        findFirst: async ({ where }: any) => h.devices.find((d) => matches(d, where)) ?? null,
        findUnique: async ({ where }: any) => h.devices.find((d) => matches(d, where)) ?? null,
        create: async ({ data }: any) => { h.devices.push({ id: `d${h.devices.length}`, verifiedAt: null, biometricHash: null, ...data }); },
        update: async ({ where, data }: any) => { apply(h.devices.find((d) => d.id === where.id)!, data); },
        deleteMany: async () => { guard(); h.devices = []; },
      },
    },
  };
});
vi.mock('../../Backend/src/lib/email.service', () => ({ sendSecurityCodeEmail: h.mail }));

process.env.JWT_SECRET = 'unit-test-secret-unit-test-secret-123';

import { signAuthToken, signChallengeToken, verifyAuthToken, verifyChallengeToken } from '../../Backend/src/lib/jwt';
import { generateTotpSecret, matchTotp, totpCode, totpStep } from '../../Backend/src/lib/totp';
import {
  decryptSecret, deviceForBiometric, encryptSecret, forgetDevices, isStillVerified, maskEmail, newRecoveryCodes,
  rememberDevice, sendEmailCode, twoFactorChallenge, verifyCode,
} from '../../Backend/src/lib/twoFactor';

const DAY = 86_400_000;
const user = { id: 'u1', email: 'ada.okafor@mail.com' };
const emailedCode = () => (h.mail.mock.calls.at(-1) as unknown as string[])[1];
const wrong = (code: string) => (code === '111111' ? '222222' : '111111');

beforeEach(() => {
  h.row = null;
  h.devices = [];
  h.missing = false;
  h.mail.mockClear();
});

describe('authenticator codes', () => {
  // RFC 6238 appendix B, SHA-1, last six digits. Secret "12345678901234567890".
  const RFC = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  it.each([[59, '287082'], [1111111109, '081804'], [1111111111, '050471'], [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']])(
    'match the standard at %i seconds', (t, code) => expect(totpCode(RFC, totpStep(t * 1000))).toBe(code));

  it('allow 30 seconds of clock drift, and no more', () => {
    const now = 1_700_000_000_000;
    const at = (d: number) => matchTotp(RFC, totpCode(RFC, totpStep(now) + d), null, now);
    expect([at(-1), at(0), at(1)]).toEqual([-1, 0, 1].map((d) => totpStep(now) + d));
    expect(at(-2)).toBeNull();
    expect(at(2)).toBeNull();
  });

  it('are refused once used', () => {
    const step = totpStep();
    expect(matchTotp(RFC, totpCode(RFC, step), step)).toBeNull();
  });

  it('use secrets stored encrypted', () => {
    const secret = generateTotpSecret();
    const stored = encryptSecret(secret);
    expect(stored).not.toContain(secret);
    expect(decryptSecret(stored)).toBe(secret);
    const bad = Buffer.from(stored, 'base64');
    bad[bad.length - 1] ^= 1;
    expect(() => decryptSecret(bad.toString('base64'))).toThrow();
  });
});

describe('checking a code', () => {
  it('accepts an emailed code once', async () => {
    await sendEmailCode(user);
    const code = emailedCode();
    expect(h.row!.emailCode).not.toBe(code);
    await verifyCode('u1', code);
    await expect(verifyCode('u1', code)).rejects.toThrow('incorrect or has expired');
  });

  it('refuses an expired emailed code', async () => {
    await sendEmailCode(user);
    h.row!.emailCodeExpiry = new Date(Date.now() - 1);
    await expect(verifyCode('u1', emailedCode())).rejects.toThrow('incorrect or has expired');
  });

  it('limits how fast codes can be requested', async () => {
    await sendEmailCode(user);
    await expect(sendEmailCode(user)).rejects.toMatchObject({ status: 429 });
    expect(h.mail).toHaveBeenCalledTimes(1);
  });

  it('locks after five wrong codes, even for the right one, then opens again', async () => {
    await sendEmailCode(user);
    const code = emailedCode();
    for (let i = 0; i < 4; i++) await expect(verifyCode('u1', wrong(code))).rejects.toMatchObject({ status: 400 });
    await expect(verifyCode('u1', wrong(code))).rejects.toMatchObject({ status: 429 });
    await expect(verifyCode('u1', code)).rejects.toMatchObject({ status: 429 });
    h.row!.lockedUntil = new Date(Date.now() - 1);
    await verifyCode('u1', code);
    expect(h.row!.failedAttempts).toBe(0);
  });

  it('with only the authenticator on, takes its code once and will not email one', async () => {
    const secret = generateTotpSecret();
    h.row = { ...blank('u1'), totpEnabled: true, totpSecret: encryptSecret(secret) };
    await expect(sendEmailCode(user)).rejects.toThrow('authenticator app');
    const code = totpCode(secret, totpStep());
    await verifyCode('u1', code);
    await expect(verifyCode('u1', code)).rejects.toThrow();
  });

  it('accepts each recovery code once, however it is typed', async () => {
    const { codes, hashes } = newRecoveryCodes();
    h.row = { ...blank('u1'), emailEnabled: true, recoveryCodes: hashes };
    await verifyCode('u1', codes[0].toLowerCase().replace('-', ' '));
    expect(h.row!.recoveryCodes).toHaveLength(9);
    await expect(verifyCode('u1', codes[0])).rejects.toThrow();
  });
});

describe('when a code is asked for at sign-in', () => {
  it('not at all when two-step verification is off, or its tables do not exist yet', async () => {
    expect(await twoFactorChallenge(user, undefined)).toBeNull();
    h.missing = true;
    expect(await twoFactorChallenge(user, undefined)).toBeNull();
    await expect(forgetDevices('u1')).resolves.toBeUndefined();
  });

  it('on a new phone, then not again until the chosen number of days has passed', async () => {
    h.row = { ...blank('u1'), emailEnabled: true, verifyEveryDays: 7 };
    expect(await twoFactorChallenge(user, undefined)).toMatchObject({ code: 'TWO_FACTOR_REQUIRED', methods: ['email'], email: 'ad•••@mail.com' });
    const { trustToken } = await rememberDevice('u1', { name: 'Phone' }, { verified: true });
    expect(await twoFactorChallenge(user, trustToken)).toBeNull();
    h.devices[0].verifiedAt = new Date(Date.now() - 6 * DAY);
    expect(await twoFactorChallenge(user, trustToken)).toBeNull();
    h.devices[0].verifiedAt = new Date(Date.now() - 8 * DAY);
    expect(await twoFactorChallenge(user, trustToken)).not.toBeNull();
    h.row!.verifyEveryDays = 30; // a longer choice applies at once
    expect(await twoFactorChallenge(user, trustToken)).toBeNull();
  });

  it('every time when the choice is "every sign-in"', () => expect(isStillVerified(new Date(), 0)).toBe(false));

  it("ignores another account's phone", async () => {
    h.row = { ...blank('u1'), emailEnabled: true };
    const { trustToken } = await rememberDevice('someone-else', {}, { verified: true });
    expect(await twoFactorChallenge(user, trustToken)).not.toBeNull();
  });

  it('finds the right account on a phone shared by several', async () => {
    h.row = { ...blank('u1'), emailEnabled: true };
    const other = (await rememberDevice('u2', {}, { verified: true })).trustToken;
    const mine = (await rememberDevice('u1', { trustToken: [other] }, { verified: true })).trustToken;
    expect(mine).not.toBe(other);
    expect(await twoFactorChallenge(user, [other])).not.toBeNull();
    expect(await twoFactorChallenge(user, [other, mine])).toBeNull();
    // Verifying again keeps this account's own token and adds no second phone
    expect((await rememberDevice('u1', { trustToken: [mine, other] }, { verified: true })).trustToken).toBe(mine);
    expect(h.devices).toHaveLength(2);
    expect(await twoFactorChallenge(user, [null, {}, ''])).not.toBeNull();
  });

  it('turning on fingerprint sign-in does not count as passing it', async () => {
    h.row = { ...blank('u1'), emailEnabled: true };
    const { trustToken } = await rememberDevice('u1', {}, { biometric: true });
    expect(await twoFactorChallenge(user, trustToken)).not.toBeNull();
  });

  it('uses a token that is not a session, and the reverse', () => {
    expect(() => verifyAuthToken(signChallengeToken('u1'))).toThrow();
    expect(() => verifyChallengeToken(signAuthToken({ id: 'u1', role: 'INDIVIDUAL' }, '1h'))).toThrow();
    expect(verifyChallengeToken(signChallengeToken('u1'))).toBe('u1');
  });
});

describe('fingerprint and face sign-in', () => {
  it('works for its own phone until devices are forgotten or it goes unused for 90 days', async () => {
    const { trustToken, biometricToken } = await rememberDevice('u1', {}, { biometric: true });
    expect((await deviceForBiometric(biometricToken))?.userId).toBe('u1');
    expect(await deviceForBiometric(trustToken)).toBeNull();
    expect(await deviceForBiometric(undefined)).toBeNull();
    h.devices[0].lastUsedAt = new Date(Date.now() - 91 * DAY);
    expect(await deviceForBiometric(biometricToken)).toBeNull();
    h.devices[0].lastUsedAt = new Date();
    await forgetDevices('u1');
    expect(await deviceForBiometric(biometricToken)).toBeNull();
  });
});

it('masks short email names too', () => expect(maskEmail('a@b.co')).toBe('a•••@b.co'));
