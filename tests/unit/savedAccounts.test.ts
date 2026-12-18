import { beforeEach, describe, expect, it, vi } from 'vitest';

// The phone's keychain, and a server that hands out tokens.
const { h, secure } = vi.hoisted(() => {
  const h = { keychain: new Map<string, string>(), failNext: false, n: 0, disabled: [] as unknown[] };
  const secure = {
    getItemAsync: async (k: string) => h.keychain.get(k) ?? null,
    setItemAsync: async (k: string, v: string, o?: { requireAuthentication?: boolean }) => {
      if (!/^[\w.-]+$/.test(k)) throw new Error(`invalid key ${k}`);
      if (o?.requireAuthentication && h.failNext) { h.failNext = false; throw new Error('cancelled'); }
      h.keychain.set(k, v);
    },
    deleteItemAsync: async (k: string) => void h.keychain.delete(k),
    canUseBiometricAuthentication: () => true,
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  };
  return { h, secure };
});
vi.mock('../../Business-User/node_modules/expo-secure-store', () => secure);
vi.mock('../../Business-User/node_modules/expo-local-authentication', () => ({ AuthenticationType: {} }));
vi.mock('../../Business-User/node_modules/expo-device', () => ({ deviceName: 'Phone' }));
vi.mock('../../Business-User/node_modules/react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('../../Business-User/node_modules/@react-native-async-storage/async-storage', () => ({ default: {} }));
vi.mock('@/api/security.service', () => ({
  SecurityService: {
    enableBiometric: async (d: { trustToken?: string }) => ({ trustToken: d.trustToken ?? `trust${++h.n}`, biometricToken: `bio${++h.n}` }),
    disableBiometric: async (t: unknown) => void h.disabled.push(t),
  },
}));

import * as phone from '../../Business-User/src/utils/deviceAuth';
import { maskEmail, toSavedAccount, withToken } from '../../Business-User/src/utils/savedAccounts';

const ada = { id: 'u-1', name: 'Ada Okafor', email: 'ada@mail.com', role: 'INDIVIDUAL' };
const john = { id: 'u-2', name: 'John Bello', email: 'john@work.com', role: 'BUSINESS', businessProfile: { logoUrl: 'logo.png' } };
const names = async () => (await phone.savedAccounts()).map((a) => a.name);

beforeEach(() => { h.keychain.clear(); h.failNext = false; h.n = 0; h.disabled = []; });

describe('several accounts on one phone', () => {
  it('each keeps its own fingerprint sign-in', async () => {
    await phone.turnOnBiometrics(ada);
    await phone.turnOnBiometrics(john);
    const [j, a] = await phone.savedAccounts();
    expect([j.name, a.name]).toEqual(['John Bello', 'Ada Okafor']);
    expect(await phone.readBiometricToken(a)).not.toBe(await phone.readBiometricToken(j));
    expect(await phone.getTrustToken('u-1')).not.toBe(await phone.getTrustToken('u-2'));
    expect(await phone.allTrustTokens()).toHaveLength(2);
  });

  it('turning one off leaves the other working', async () => {
    await phone.turnOnBiometrics(ada);
    await phone.turnOnBiometrics(john);
    const adasToken = await phone.getTrustToken('u-1');
    await phone.turnOffBiometrics('u-1');
    expect(h.disabled).toEqual([adasToken]);
    expect(await names()).toEqual(['John Bello']);
    expect(await phone.readBiometricToken(toSavedAccount(ada))).toBeNull();
    expect(await phone.readBiometricToken(toSavedAccount(john))).toBeTruthy();
  });

  it('cancelling the fingerprint check saves nothing', async () => {
    h.failNext = true;
    expect(await phone.turnOnBiometrics(ada)).toBe(false);
    expect(await names()).toEqual([]);
    expect(h.disabled).toHaveLength(1);
  });

  it('signing in updates a listed account and moves it up, but never adds one', async () => {
    await phone.turnOnBiometrics(ada);
    await phone.turnOnBiometrics(john);
    await phone.refreshSavedAccount({ ...ada, name: 'Ada Eze' });
    await phone.refreshSavedAccount({ ...ada, id: 'u-3', name: 'Stranger' });
    expect(await names()).toEqual(['Ada Eze', 'John Bello']);
  });

  it('survives damaged data', async () => {
    h.keychain.set('security.accounts', '{oops');
    expect(await phone.savedAccounts()).toEqual([]);
  });
});

it('shows only part of the email, and the company logo for businesses', () => {
  expect(maskEmail('ada.okafor@mail.com')).toBe('ad\u2022\u2022\u2022@mail.com');
  expect(toSavedAccount(john)).toMatchObject({ photo: 'logo.png', business: true });
});

it('keeps the 20 most recently used trusted-phone tokens', () => {
  let t: [string, string][] = [];
  for (let i = 0; i < 25; i++) t = withToken(t, `u${i}`, `t${i}`);
  expect(t).toHaveLength(20);
  expect(withToken(t, 'u5', 'new').at(-1)).toEqual(['u5', 'new']);
});
