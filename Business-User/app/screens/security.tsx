// Fingerprint / face sign-in, two-step verification and remembered phones.
import React, { useCallback, useState } from "react";
import {
  ActivityIndicator, Alert, Image, KeyboardAvoidingView, Linking, Modal, Platform, ScrollView, StyleSheet, Switch,
  TouchableOpacity, View,
} from "react-native";
import { useFocusEffect } from "expo-router";
import * as Clipboard from "expo-clipboard";
import { Check, Copy, Fingerprint, KeyRound, Mail, Smartphone, Trash2 } from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Text } from "../../components/AppText";
import { SecurityService, SecuritySettings, TwoFactorMethod } from "@/api/security.service";
import { useAuth } from "@/context/AuthContext";
import { AppHeader } from "@/src/ui/AppHeader";
import { CodeEntry } from "@/src/ui/CodeEntry";
import { OtpInput } from "@/src/ui/OtpInput";
import { PrimaryButton } from "@/src/ui/PrimaryButton";
import { useAppTheme } from "@/src/ui/useAppTheme";
import {
  biometricName, canUseBiometrics, forgetAccount, getTrustToken, savedAccounts, saveTrustToken, thisDevice,
  turnOffBiometrics, turnOnBiometrics,
} from "@/src/utils/deviceAuth";
import { showToast } from "../utils/toast";

const sessionLabel = (d: number) =>
  d === 0 ? "Every time" : d === 1 ? "1 day" : d === 7 ? "7 days" : d === 30 ? "30 days" : `${d} days`;
const sessionHelp = (d: number) =>
  d === 0
    ? "You'll sign in each time you open the app."
    : `You stay signed in for ${d === 1 ? "1 day" : `${d} days`}, then sign in again.`;
const everyLabel = (d: number) => (d === 0 ? "Every sign-in" : d === 1 ? "Every day" : `Every ${d} days`);
const errorText = (e: any) => e?.response?.data?.message ?? "Please check your connection and try again.";

type Flow =
  | { step: "code"; title: string; run: (code: string) => Promise<void> }
  | { step: "setup"; secret: string; otpauthUrl: string; qr: string }
  | { step: "recovery"; codes: string[] };

export default function SecurityScreen() {
  const { colors } = useAppTheme();
  const { user, setSessionLength } = useAuth();
  const userId = user?.id ?? "";
  const [settings, setSettings] = useState<SecuritySettings | null>(null);
  const [failed, setFailed] = useState(false);
  const [bio, setBio] = useState({ available: false, name: "Fingerprint", on: false });
  const [busy, setBusy] = useState(false);
  const [flow, setFlow] = useState<Flow | null>(null);
  const [setupCode, setSetupCode] = useState("");
  const [setupError, setSetupError] = useState("");
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    if (!userId) return;
    try {
      const s = await SecurityService.get(await getTrustToken(userId));
      const saved = await savedAccounts();
      setSettings(s);
      setFailed(false);
      setBio({
        available: canUseBiometrics(),
        name: await biometricName(),
        // Both this phone and the server must still hold their half.
        on: saved.some((a) => a.id === userId) && s.devices.some((d) => d.current && d.biometric),
      });
    } catch {
      setFailed(true);
    }
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const methods: TwoFactorMethod[] = [
    ...(settings?.totp ? (["totp"] as const) : []),
    ...(settings?.email ? (["email"] as const) : []),
  ];

  const done = async (message: string) => {
    setFlow(null);
    showToast.success(message);
    await load();
  };

  const toggleEmail = (on: boolean) =>
    setFlow({
      step: "code",
      title: on ? "Turn On Email Codes" : "Turn Off Email Codes",
      run: async (code) => {
        if (on) await saveTrustToken(userId, (await SecurityService.enableEmail(code, await thisDevice(userId))).trustToken);
        else await SecurityService.disable("email", code);
        await done(on ? "Email codes are on" : "Email codes are off");
      },
    });

  const toggleTotp = (on: boolean) =>
    setFlow({
      step: "code",
      title: on ? "First, Confirm It Is You" : "Turn Off Authenticator App",
      run: async (code) => {
        if (!on) {
          await SecurityService.disable("totp", code);
          return done("Authenticator app is off");
        }
        const setup = await SecurityService.startTotp(code);
        setSetupCode("");
        setSetupError("");
        setFlow({ step: "setup", ...setup });
      },
    });

  const confirmSetup = async (code: string) => {
    if (busy) return;
    if (code.length !== 6) return setSetupError("Please enter the 6-digit code.");
    setBusy(true);
    try {
      const res = await SecurityService.confirmTotp(code, await thisDevice(userId));
      await saveTrustToken(userId, res.trustToken);
      setFlow({ step: "recovery", codes: res.recoveryCodes });
      await load();
    } catch (e) {
      setSetupError(errorText(e));
      setSetupCode("");
    } finally {
      setBusy(false);
    }
  };

  const newRecoveryCodes = () =>
    setFlow({
      step: "code",
      title: "New Recovery Codes",
      run: async (code) => {
        const { recoveryCodes } = await SecurityService.newRecoveryCodes(code);
        setFlow({ step: "recovery", codes: recoveryCodes });
        await load();
      },
    });

  const toggleBiometrics = async (on: boolean) => {
    if (!user || busy) return;
    setBusy(true);
    try {
      if (!on) {
        await turnOffBiometrics(userId);
        await done(`${bio.name} sign-in is off`);
      } else if (await turnOnBiometrics(user)) {
        await done(`${bio.name} sign-in is on`);
      }
    } catch (e: any) {
      if (e?.response?.data?.code !== "CONFIRM_IDENTITY") showToast.error("Could not save", errorText(e));
      else
        setFlow({
          step: "code",
          title: "Confirm It Is You",
          run: async (code) => {
            if (await turnOnBiometrics(user, code)) await done(`${bio.name} sign-in is on`);
            else setFlow(null);
          },
        });
    } finally {
      setBusy(false);
    }
  };

  const chooseEvery = async (days: number) => {
    if (!settings || days === settings.verifyEveryDays) return;
    const previous = settings;
    setSettings({ ...settings, verifyEveryDays: days });
    try {
      await SecurityService.setVerifyEvery(days);
    } catch (e) {
      setSettings(previous);
      showToast.error("Could not save", errorText(e));
    }
  };

  const chooseSession = async (days: number) => {
    if (!settings || days === settings.sessionDays) return;
    const previous = settings;
    setSettings({ ...settings, sessionDays: days });
    try {
      const r = await SecurityService.setSessionLength(days);
      await setSessionLength(r.sessionDays, r.token);
      showToast.success("Saved", sessionHelp(days));
    } catch (e) {
      setSettings(previous);
      showToast.error("Could not save", errorText(e));
    }
  };

  const removeDevice = (d: SecuritySettings["devices"][number]) =>
    Alert.alert(
      `Remove ${d.name}?`,
      "Its fingerprint or face sign-in stops working, and it will be asked for a code at the next sign-in if two-step verification is on.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: async () => {
            try {
              await SecurityService.removeDevice(d.id);
              if (d.current) await forgetAccount(userId);
              await load();
            } catch (e) {
              showToast.error("Could not remove", errorText(e));
            }
          },
        },
      ],
    );

  // Shown on the button itself: toasts are hidden behind the open sheet.
  const copy = async (text: string) => {
    await Clipboard.setStringAsync(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const openAuthenticator = (url: string) =>
    Linking.openURL(url).catch(() =>
      Alert.alert("No authenticator app found", "Install Google Authenticator, then try again."),
    );

  const card = [styles.card, { backgroundColor: colors.card, borderColor: colors.border }];
  const muted = { color: colors.textSecondary };

  const row = (Icon: typeof Mail, title: string, sub: string, on: boolean, onChange: (v: boolean) => void, disabled = false) => (
    <View style={styles.row}>
      <Icon size={20} color={colors.textSecondary} />
      <View style={{ flex: 1 }}>
        <Text style={[styles.rowTitle, { color: colors.text }]}>{title}</Text>
        <Text style={[styles.rowSub, muted]}>{sub}</Text>
      </View>
      <Switch value={on} onValueChange={onChange} disabled={disabled} trackColor={{ true: "#E4C77B" }} accessibilityLabel={title} />
    </View>
  );

  return (
    <SafeAreaView edges={["top"]} style={{ flex: 1, backgroundColor: colors.background }}>
      <AppHeader title="Security" showBack />
      {!settings ? (
        <View style={styles.center}>
          {failed ? (
            <>
              <Text style={[styles.rowSub, muted, { marginBottom: 12 }]}>Your security settings could not be loaded.</Text>
              <PrimaryButton title="Try Again" onPress={load} style={{ paddingHorizontal: 24 }} />
            </>
          ) : (
            <ActivityIndicator color={colors.text} />
          )}
        </View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: 48 }}>
          <Text style={[styles.section, { color: colors.text }]}>Quick sign-in</Text>
          <View style={card}>
            {row(
              Fingerprint,
              `Sign in with ${bio.name}`,
              bio.available || bio.on
                ? "Use this instead of typing your password. Your name then shows on this phone's sign-in screen."
                : "Set up a fingerprint or face in your phone's settings first.",
              bio.on,
              toggleBiometrics,
              busy || (!bio.available && !bio.on),
            )}
          </View>

          <Text style={[styles.section, { color: colors.text }]}>Stay signed in</Text>
          <View style={styles.chips} accessibilityRole="radiogroup">
            {(settings.sessionOptions ?? [0, 1, 7, 14, 30, 90]).map((d) => {
              const on = d === (settings.sessionDays ?? 1);
              return (
                <TouchableOpacity
                  key={d}
                  onPress={() => chooseSession(d)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`Stay signed in: ${sessionLabel(d)}`}
                  style={[styles.chip, { borderColor: on ? "#E4C77B" : colors.border, backgroundColor: on ? "#E4C77B" : "transparent" }]}
                >
                  <Text style={{ fontSize: 13, fontWeight: "600", color: on ? "#3E2723" : colors.text }}>{sessionLabel(d)}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <Text style={[styles.rowSub, muted, { marginTop: 8 }]}>
            {sessionHelp(settings.sessionDays ?? 1)} Applies to this account on every phone.
          </Text>

          <Text style={[styles.section, { color: colors.text }]}>Two-step verification</Text>
          <View style={card}>
            {row(KeyRound, "Authenticator app", "Google Authenticator or a similar app. Recommended.", settings.totp, toggleTotp)}
            <View style={[styles.line, { backgroundColor: colors.border }]} />
            {row(Mail, "Email codes", `A code is sent to ${user?.email ?? "your email"}.`, settings.email, toggleEmail)}
          </View>

          {methods.length > 0 && (
            <>
              <Text style={[styles.section, { color: colors.text }]}>Ask for a code on this phone</Text>
              <View style={styles.chips}>
                {settings.verifyEveryOptions.map((d) => {
                  const on = d === settings.verifyEveryDays;
                  return (
                    <TouchableOpacity
                      key={d}
                      onPress={() => chooseEvery(d)}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: on }}
                      style={[styles.chip, { borderColor: on ? "#E4C77B" : colors.border, backgroundColor: on ? "#E4C77B" : "transparent" }]}
                    >
                      <Text style={{ fontSize: 13, fontWeight: "600", color: on ? "#3E2723" : colors.text }}>{everyLabel(d)}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text style={[styles.rowSub, muted, { marginTop: 8 }]}>
                Applies however you sign in, including with {bio.name}. A new phone is always asked for a code.
              </Text>
            </>
          )}

          {settings.totp && (
            <View style={[card, { marginTop: 18 }]}>
              <Text style={[styles.rowTitle, { color: colors.text }]}>Recovery codes</Text>
              <Text style={[styles.rowSub, muted]}>
                {settings.recoveryCodesLeft} left. Use one if you lose access to your authenticator app.
              </Text>
              <PrimaryButton title="Get New Codes" variant="outline" onPress={newRecoveryCodes} style={{ marginTop: 12 }} />
            </View>
          )}

          {settings.devices.length > 0 && (
            <>
              <Text style={[styles.section, { color: colors.text }]}>Your phones</Text>
              <View style={card}>
                {settings.devices.map((d) => (
                  <View key={d.id} style={styles.row}>
                    <Smartphone size={20} color={colors.textSecondary} />
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.rowTitle, { color: colors.text }]}>
                        {d.name}
                        {d.current ? " (this phone)" : ""}
                      </Text>
                      <Text style={[styles.rowSub, muted]}>
                        Last used {new Date(d.lastUsedAt).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" })}
                        {d.biometric ? " · Fingerprint or face sign-in" : ""}
                      </Text>
                    </View>
                    <TouchableOpacity onPress={() => removeDevice(d)} hitSlop={10} accessibilityLabel={`Remove ${d.name}`}>
                      <Trash2 size={18} color="#EF4444" />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            </>
          )}
        </ScrollView>
      )}

      {flow && (
        // Recovery codes are shown once, so that step closes only with its button.
        <Modal transparent animationType="slide" onRequestClose={() => flow.step !== "recovery" && setFlow(null)}>
          <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : "height"} style={styles.overlay}>
            <View style={[styles.sheet, { backgroundColor: colors.card }]}>
              <ScrollView keyboardShouldPersistTaps="handled">
                {flow.step === "code" && (
                  <>
                    <Text style={[styles.sheetTitle, { color: colors.text }]}>{flow.title}</Text>
                    <CodeEntry
                      themed
                      methods={methods}
                      email={user?.email}
                      sendEmailCode={SecurityService.sendCode}
                      onSubmit={flow.run}
                      submitLabel="Continue"
                    />
                  </>
                )}

                {flow.step === "setup" && (
                  <>
                    <Text style={[styles.sheetTitle, { color: colors.text }]}>Set Up Authenticator App</Text>
                    <Text style={[styles.rowSub, muted]}>
                      1. Add 22Logistics to Google Authenticator. If it is on this phone, use the button or copy the key. If it is on
                      another phone, scan the QR code.
                    </Text>
                    <PrimaryButton title="Open Authenticator App" onPress={() => openAuthenticator(flow.otpauthUrl)} style={{ marginTop: 12 }} />
                    <TouchableOpacity style={[styles.key, { borderColor: colors.border }]} onPress={() => copy(flow.secret)}>
                      <Text style={[styles.keyText, { color: colors.text }]}>{flow.secret.match(/.{4}/g)?.join(" ")}</Text>
                      {copied ? <Check size={16} color="#16A34A" /> : <Copy size={16} color={colors.textSecondary} />}
                    </TouchableOpacity>
                    <Image source={{ uri: flow.qr }} style={styles.qr} accessibilityLabel="QR code for your authenticator app" />
                    <Text style={[styles.rowSub, muted, { marginBottom: 12 }]}>2. Enter the 6-digit code the app shows.</Text>
                    <OtpInput
                      themed
                      autoFocus={false}
                      value={setupCode}
                      onChange={(c) => {
                        setSetupCode(c);
                        setSetupError("");
                      }}
                      onComplete={confirmSetup}
                      error={!!setupError}
                    />
                    {setupError ? <Text style={styles.error}>{setupError}</Text> : null}
                    <PrimaryButton title="Turn On" loading={busy} onPress={() => confirmSetup(setupCode)} />
                  </>
                )}

                {flow.step === "recovery" && (
                  <>
                    <Text style={[styles.sheetTitle, { color: colors.text }]}>Save Your Recovery Codes</Text>
                    <Text style={[styles.rowSub, muted]}>
                      Keep these somewhere safe. Each one signs you in once if you lose your authenticator app. They will not be shown again.
                    </Text>
                    <View style={styles.codes}>
                      {flow.codes.map((c) => (
                        <Text key={c} style={[styles.recoveryCode, { color: colors.text }]}>{c}</Text>
                      ))}
                    </View>
                    <PrimaryButton title={copied ? "Copied" : "Copy All"} variant="outline" onPress={() => copy(flow.codes.join("\n"))} />
                    <PrimaryButton title="I Have Saved Them" onPress={() => setFlow(null)} style={{ marginTop: 10 }} />
                  </>
                )}

                {flow.step !== "recovery" && (
                  <TouchableOpacity onPress={() => setFlow(null)} style={{ alignItems: "center", padding: 14 }}>
                    <Text style={muted}>Cancel</Text>
                  </TouchableOpacity>
                )}
              </ScrollView>
            </View>
          </KeyboardAvoidingView>
        </Modal>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  section: { fontSize: 15, fontWeight: "700", marginTop: 18, marginBottom: 10 },
  card: { borderWidth: 1, borderRadius: 16, padding: 14 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  rowTitle: { fontSize: 14, fontWeight: "600" },
  rowSub: { fontSize: 12, lineHeight: 18, marginTop: 2 },
  line: { height: 1, marginVertical: 4 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 9 },
  overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 22, maxHeight: "90%" },
  sheetTitle: { fontSize: 18, fontWeight: "700", marginBottom: 12 },
  key: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 12, padding: 12, marginTop: 10 },
  keyText: { flex: 1, fontSize: 13, fontWeight: "600", letterSpacing: 1 },
  qr: { width: 180, height: 180, alignSelf: "center", marginVertical: 14, borderRadius: 8 },
  error: { color: "#DC2626", fontSize: 13, textAlign: "center", marginBottom: 8 },
  codes: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", marginVertical: 14 },
  recoveryCode: { width: "48%", textAlign: "center", fontSize: 15, fontWeight: "700", letterSpacing: 1, paddingVertical: 7 },
});
