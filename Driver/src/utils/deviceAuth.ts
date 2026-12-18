// What this phone keeps for signing in, in the system keychain:
// - trust token: shows two-step verification was passed here
// - biometric token: signs in, readable only after a fingerprint or face check
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Device from "expo-device";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { DeviceInfo, SecurityService } from "@/api/security.service";

const TRUST = "security.trustToken";
const BIOMETRIC = "security.biometricToken";
const OWNER = "security.biometricOwner";
const askedKey = (userId: string) => `biometricAsked:${userId}`;

export type BiometricOwner = { id: string; name: string };

export const getTrustToken = async () => (await SecureStore.getItemAsync(TRUST).catch(() => null)) ?? undefined;
export const saveTrustToken = (token?: string) =>
  token ? SecureStore.setItemAsync(TRUST, token).catch(() => {}) : Promise.resolve();

export const thisDevice = async (): Promise<DeviceInfo> => ({
  trustToken: await getTrustToken(),
  name: Device.deviceName ?? Device.modelName ?? "Mobile device",
  platform: Platform.OS,
});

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

export async function biometricOwner(): Promise<BiometricOwner | null> {
  const raw = await SecureStore.getItemAsync(OWNER).catch(() => null);
  return raw ? JSON.parse(raw) : null;
}

export async function clearBiometrics() {
  await SecureStore.deleteItemAsync(BIOMETRIC).catch(() => {});
  await SecureStore.deleteItemAsync(OWNER).catch(() => {});
}

/** Returns false if the person cancels. Server errors are thrown, e.g. code CONFIRM_IDENTITY. */
export async function turnOnBiometrics(user: BiometricOwner, code?: string): Promise<boolean> {
  // Android checks the fingerprint when saving; iOS does not, so ask first.
  if (Platform.OS === "ios") {
    const check = await LocalAuthentication.authenticateAsync({ promptMessage: "Confirm it is you", disableDeviceFallback: true });
    if (!check.success) return false;
  }
  const { trustToken, biometricToken } = await SecurityService.enableBiometric(await thisDevice(), code);
  await saveTrustToken(trustToken);
  try {
    await SecureStore.setItemAsync(BIOMETRIC, biometricToken, {
      requireAuthentication: true,
      authenticationPrompt: "Confirm it is you",
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    });
  } catch {
    await SecurityService.disableBiometric(trustToken).catch(() => {});
    await clearBiometrics();
    return false;
  }
  await SecureStore.setItemAsync(OWNER, JSON.stringify({ id: user.id, name: user.name }));
  return true;
}

export async function turnOffBiometrics() {
  await SecurityService.disableBiometric(await getTrustToken());
  await clearBiometrics();
}

/** Shows the fingerprint / face prompt. Throws if cancelled; null if the phone's biometrics changed. */
export const readBiometricToken = () =>
  SecureStore.getItemAsync(BIOMETRIC, { requireAuthentication: true, authenticationPrompt: "Sign in to 22 Logistics Driver" });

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
