// The shared end of every sign-in: password, Google, Apple, fingerprint or face.
import { useCallback } from "react";
import { Alert } from "react-native";
import { useRouter } from "expo-router";
import { SecurityService } from "@/api/security.service";
import { showToast } from "@/app/utils/toast";
import { useAuth } from "@/context/AuthContext";
import { useLoading } from "@/context/LoadingContext";
import {
  biometricName, canUseBiometrics, forgetAccount, getTrustToken, readBiometricToken, refreshSavedAccount, saveTrustToken,
  savedAccounts, setAskedAboutBiometrics, turnOnBiometrics, wasAskedAboutBiometrics,
} from "@/src/utils/deviceAuth";
import type { AccountUser, SavedAccount } from "@/src/utils/savedAccounts";

/** Offers fingerprint / face sign-in once per account on this phone. */
export async function offerBiometrics(user: AccountUser) {
  if (!canUseBiometrics() || (await wasAskedAboutBiometrics(user.id))) return;
  if ((await savedAccounts()).some((a) => a.id === user.id)) return;
  const name = await biometricName();
  await setAskedAboutBiometrics(user.id);
  Alert.alert(
    `Sign in with ${name}?`,
    "Sign in faster next time, without typing your password. You can change this under Account > Security.",
    [
      { text: "Not Now", style: "cancel" },
      {
        text: "Turn On",
        onPress: async () => {
          try {
            if (await turnOnBiometrics(user)) showToast.success(`${name} sign-in is on`);
          } catch (e: any) {
            showToast.error("Could not turn this on", e?.response?.data?.message ?? "Please try again under Account > Security.");
          }
        },
      },
    ],
  );
}

export function useSignInFlow() {
  const router = useRouter();
  const { setAuthData, refreshUser } = useAuth();
  const { showLoading, hideLoading } = useLoading();

  const finishSignIn = useCallback(
    async (data: any, welcome?: { title: string; message: string }) => {
      await saveTrustToken(data.user.id, data.trustToken);
      await refreshSavedAccount(data.user);
      await setAuthData(data.token, data.user);
      await refreshUser();
      showToast.success(welcome?.title ?? "Login successful", welcome?.message ?? "Welcome back.");
      router.replace("/(tabs)");
      setTimeout(() => offerBiometrics(data.user).catch(() => {}), 1200);
    },
    [router, setAuthData, refreshUser],
  );

  /** Opens the code screen if that is why the sign-in was refused. */
  const openTwoFactor = useCallback(
    (err: any): boolean => {
      const d = err?.response?.data;
      if (d?.code !== "TWO_FACTOR_REQUIRED") return false;
      router.push({
        pathname: "/(auth)/two-factor",
        params: { challenge: d.challengeToken, methods: d.methods.join(","), email: d.email, days: String(d.verifyEveryDays) },
      });
      return true;
    },
    [router],
  );

  const signInWithBiometrics = useCallback(async (account: SavedAccount) => {
    let token: string | null;
    try {
      token = await readBiometricToken(account);
    } catch {
      return; // cancelled
    }
    if (!token) {
      await forgetAccount(account.id);
      showToast.info("Please sign in with your password", "The fingerprint or face on this phone has changed.");
      return;
    }
    showLoading(`Signing in as ${account.name}...`); // the fingerprint or face was accepted
    try {
      await finishSignIn(await SecurityService.biometricSignIn(token, await getTrustToken(account.id)));
    } catch (err: any) {
      if (openTwoFactor(err)) return;
      if (err?.response?.data?.code === "BIOMETRIC_REVOKED") await forgetAccount(account.id);
      showToast.error("Could not sign in", err?.response?.data?.message ?? "Please check your connection and try again.");
    } finally {
      hideLoading();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finishSignIn, openTwoFactor]);

  return { finishSignIn, openTwoFactor, signInWithBiometrics };
}
