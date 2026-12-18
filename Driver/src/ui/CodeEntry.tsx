// Asks for a two-step verification code by whichever method the account has.
// Used when signing in and when changing security settings.
import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import { Text } from "../../components/AppText";
import type { TwoFactorMethod } from "@/api/security.service";
import { OtpInput } from "./OtpInput";
import { PrimaryButton } from "./PrimaryButton";
import { useAppTheme } from "./useAppTheme";

type Mode = TwoFactorMethod | "recovery";

export function CodeEntry({
  methods,
  email,
  sendEmailCode,
  onSubmit,
  submitLabel = "Verify",
  themed = false,
}: {
  /** Methods that are on. Empty means an emailed code is used. */
  methods: TwoFactorMethod[];
  email?: string;
  sendEmailCode: () => Promise<unknown>;
  /** Throw (e.g. the failed request) to show the error and ask again. */
  onSubmit: (code: string) => Promise<void>;
  submitLabel?: string;
  themed?: boolean;
}) {
  const { colors } = useAppTheme();
  const text = themed ? colors.text : "#111827";
  const muted = themed ? colors.textSecondary : "#6B7280";
  const hasTotp = methods.includes("totp");
  const [mode, setMode] = useState<Mode>(hasTotp ? "totp" : "email");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const started = useRef(false);

  const send = async () => {
    setError("");
    try {
      await sendEmailCode();
      setSent(true);
    } catch (e: any) {
      setError(e?.response?.data?.message ?? "The code could not be sent. Please try again.");
    }
  };

  const open = (next: Mode) => {
    setMode(next);
    setCode("");
    setError("");
    if (next === "email") send();
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (!hasTotp) send();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = async (value = code) => {
    if (busy) return;
    if (mode === "recovery" ? value.replace(/[\s-]/g, "").length !== 10 : value.length !== 6)
      return setError(mode === "recovery" ? "Please enter the 10-character recovery code." : "Please enter the 6-digit code.");
    setBusy(true);
    setError("");
    try {
      await onSubmit(value);
    } catch (e: any) {
      setError(e?.response?.data?.message ?? "Something went wrong. Please try again.");
      setCode("");
    } finally {
      setBusy(false);
    }
  };

  const link = (title: string, onPress: () => void) => (
    <TouchableOpacity onPress={onPress} style={s.link} accessibilityRole="button">
      <Text style={[s.linkText, { color: text }]}>{title}</Text>
    </TouchableOpacity>
  );

  return (
    <View>
      <Text style={[s.help, { color: muted }]}>
        {mode === "totp"
          ? "Enter the 6-digit code from your authenticator app."
          : mode === "recovery"
            ? "Enter one of the recovery codes you saved. Each code works once."
            : sent
              ? `Enter the 6-digit code sent to ${email ?? "your email"}.`
              : "Sending a 6-digit code to your email..."}
      </Text>

      {mode === "recovery" ? (
        <TextInput
          style={[s.recovery, { color: text, borderColor: error ? "#EF4444" : themed ? colors.border : "#D1D5DB" }]}
          value={code}
          onChangeText={setCode}
          placeholder="XXXXX-XXXXX"
          placeholderTextColor="#9CA3AF"
          autoCapitalize="characters"
          autoCorrect={false}
          autoFocus
          accessibilityLabel="Recovery code"
        />
      ) : (
        <OtpInput key={mode} value={code} onChange={setCode} onComplete={submit} error={!!error} themed={themed} />
      )}
      {error ? <Text style={s.error}>{error}</Text> : null}

      <PrimaryButton title={submitLabel} onPress={() => submit()} loading={busy} style={{ marginTop: 8 }} />

      {mode === "email" ? link("Send a new code", send) : null}
      {mode !== "totp" && hasTotp ? link("Use authenticator app", () => open("totp")) : null}
      {mode !== "email" && methods.includes("email") ? link("Email me a code instead", () => open("email")) : null}
      {mode !== "recovery" && hasTotp ? link("Use a recovery code", () => open("recovery")) : null}
    </View>
  );
}

const s = StyleSheet.create({
  help: { fontSize: 14, lineHeight: 20, marginBottom: 18 },
  recovery: { height: 52, borderWidth: 1.5, borderRadius: 10, textAlign: "center", fontSize: 18, fontWeight: "700", letterSpacing: 2, marginBottom: 12 },
  error: { color: "#DC2626", fontSize: 13, textAlign: "center", marginBottom: 8 },
  link: { alignItems: "center", paddingVertical: 10, marginTop: 4 },
  linkText: { fontSize: 14, fontWeight: "600", textDecorationLine: "underline" },
});
