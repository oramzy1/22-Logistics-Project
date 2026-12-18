// What this phone keeps for signing in, in the system keychain. Several accounts
// can share a phone, so each has its own:
// - trust token: shows two-step verification was passed here
// - biometric token: signs in, readable only after a fingerprint or face check
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Device from "expo-device";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { DeviceInfo, SecurityService } from "@/api/security.service";
import { AccountUser, putFirst, SavedAccount, toSavedAccount, withToken } from "./savedAccounts";

const TRUST = "security.trustTokens";
const ACCOUNTS = "security.accounts";
const biometricKey = (userId: string) => `security.biometric.${userId}`;
const askedKey = (userId: string) => `biometricOffered:${userId}`;

async function readList<T>(key: string): Promise<T[]> {
  try {
    return JSON.parse((await SecureStore.getItemAsync(key)) ?? "[]");
  } catch {
    return [];
  }
}
const writeList = (key: string, list: unknown[]) => SecureStore.setItemAsync(key, JSON.stringify(list));

// ── Trusted phone ──
const trustTokens = () => readList<[string, string]>(TRUST);
/** For signing in, when the account is not known yet: the server picks its own. */
export const allTrustTokens = async () => (await trustTokens()).map(([, token]) => token);
export const getTrustToken = async (userId: string) => (await trustTokens()).find(([id]) => id === userId)?.[1];
export const saveTrustToken = async (userId: string, token?: string) => {
  if (token) await writeList(TRUST, withToken(await trustTokens(), userId, token)).catch(() => {});
};

/** Leave userId out while signing in. */
export const thisDevice = async (userId?: string): Promise<DeviceInfo> => ({
  trustToken: userId ? await getTrustToken(userId) : await allTrustTokens(),
  name: Device.deviceName ?? Device.modelName ?? "Mobile device",
  platform: Platform.OS,
});

// ── Fingerprint / face ──
/** The phone has a fingerprint or face set up that is strong enough to protect a key. */
export const canUseBiometrics = () => {
  try {
    return Platform.OS !== "web" && SecureStore.canUseBiometricAuthentication();
  } catch {
    return false;
  }
};

/** "Face ID", "Touch ID", or the Android wording. */
export async function biometricName(): Promise<string> {
  const types = await LocalAuthentication.supportedAuthenticationTypesAsync().catch((): LocalAuthentication.AuthenticationType[] => []);
  const face = types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION);
  const finger = types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT);
  if (Platform.OS === "ios") return face ? "Face ID" : "Touch ID";
  return face && finger ? "Fingerprint or Face" : face ? "Face Unlock" : "Fingerprint";
}

/** Accounts with fingerprint / face sign-in on this phone, last used first. */
export const savedAccounts = () => readList<SavedAccount>(ACCOUNTS);

/** After signing in: keeps a saved account's name and photo current, and puts it first. */
export async function refreshSavedAccount(user: AccountUser) {
  const list = await savedAccounts();
  if (list.some((a) => a.id === user.id)) await writeList(ACCOUNTS, putFirst(list, toSavedAccount(user))).catch(() => {});
}

/** Takes the account off this phone's sign-in screen. */
export async function forgetAccount(userId: string) {
  await SecureStore.deleteItemAsync(biometricKey(userId)).catch(() => {});
  await writeList(ACCOUNTS, (await savedAccounts()).filter((a) => a.id !== userId)).catch(() => {});
}

/** Returns false if the person cancels. Server errors are thrown, e.g. code CONFIRM_IDENTITY. */
export async function turnOnBiometrics(user: AccountUser, code?: string): Promise<boolean> {
  // Android checks the fingerprint when saving; iOS does not, so ask first.
  if (Platform.OS === "ios") {
    const check = await LocalAuthentication.authenticateAsync({ promptMessage: "Confirm it is you", disableDeviceFallback: true });
    if (!check.success) return false;
  }
  const { trustToken, biometricToken } = await SecurityService.enableBiometric(await thisDevice(user.id), code);
  await saveTrustToken(user.id, trustToken);
  try {
    await SecureStore.setItemAsync(biometricKey(user.id), biometricToken, {
      requireAuthentication: true,
      authenticationPrompt: "Confirm it is you",
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
    await writeList(ACCOUNTS, putFirst(await savedAccounts(), toSavedAccount(user)));
  } catch {
    await SecurityService.disableBiometric(trustToken).catch(() => {});
    await forgetAccount(user.id);
    return false;
  }
  return true;
}

export async function turnOffBiometrics(userId: string) {
  await SecurityService.disableBiometric(await getTrustToken(userId));
  await forgetAccount(userId);
}

/** Shows the fingerprint / face prompt. Throws if cancelled; null if the phone's biometrics changed. */
export const readBiometricToken = (account: SavedAccount) =>
  SecureStore.getItemAsync(biometricKey(account.id), {
    requireAuthentication: true,
    authenticationPrompt: `Sign in as ${account.name}`,
  });

export const wasAskedAboutBiometrics = async (userId: string) => !!(await AsyncStorage.getItem(askedKey(userId)));
export const setAskedAboutBiometrics = (userId: string) => AsyncStorage.setItem(askedKey(userId), "1");

// Right after signing out, the sign-in screen must not open the prompt by itself.
let signedOutJustNow = false;
export const markSignedOut = () => {
  signedOutJustNow = true;
};
export const takeSignedOutFlag = () => {
  const was = signedOutJustNow;
  signedOutJustNow = false;
  return was;
};
