// Six-box code entry. One real input sits over the boxes, so pasting, keyboard
// suggestions and autofill fill every box at once.
import React, { useRef, useState } from "react";
import { StyleSheet, TextInput, TouchableOpacity, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { ClipboardPaste } from "lucide-react-native";
import { Text } from "../../components/AppText";
import { nextCode } from "../utils/codeInput";
import { useAppTheme } from "./useAppTheme";

const LENGTH = 6;

export function OtpInput({
  value,
  onChange,
  onComplete,
  error,
  autoFocus = true,
  themed = false,
}: {
  value: string;
  onChange: (code: string) => void;
  onComplete?: (code: string) => void;
  error?: boolean;
  autoFocus?: boolean;
  /** Follow dark mode. Leave off on the sign-in screens, which are always light. */
  themed?: boolean;
}) {
  const { colors } = useAppTheme();
  const input = useRef<TextInput>(null);
  const [focused, setFocused] = useState(false);
  const [pasteNote, setPasteNote] = useState("");
  const look = themed
    ? { box: colors.background, border: colors.border, text: colors.text, muted: colors.textSecondary }
    : { box: "#FFFFFF", border: "#D1D5DB", text: "#111827", muted: "#6B7280" };

  const update = (text: string, previous = value) => {
    const code = nextCode(previous, text, LENGTH);
    setPasteNote("");
    if (code === value) return;
    onChange(code);
    if (code.length === LENGTH) onComplete?.(code);
  };

  const paste = async () => {
    const digits = (await Clipboard.getStringAsync().catch(() => "")).match(/\d[\d\s-]*\d/)?.[0].replace(/\D/g, "") ?? "";
    if (digits.length !== LENGTH) return setPasteNote("No 6-digit code was found. Copy the code from the email first.");
    update(digits, "");
  };

  return (
    <View style={{ width: "100%" }}>
      <View style={s.row}>
        {Array.from({ length: LENGTH }, (_, i) => (
          <View
            key={i}
            style={[
              s.box,
              { backgroundColor: look.box, borderColor: error ? "#EF4444" : focused && i === Math.min(value.length, LENGTH - 1) ? "#E4C77B" : look.border },
            ]}
          >
            <Text style={[s.digit, { color: look.text }]}>{value[i] ?? ""}</Text>
          </View>
        ))}
        <TextInput
          ref={input}
          style={s.input}
          value={value}
          onChangeText={(t) => update(t)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          autoFocus={autoFocus}
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          caretHidden
          selectionColor="transparent"
          accessibilityLabel="6-digit code"
        />
      </View>
      <TouchableOpacity style={s.paste} onPress={paste} accessibilityRole="button">
        <ClipboardPaste size={14} color={look.muted} />
        <Text style={[s.pasteText, { color: look.muted }]}>Paste code</Text>
      </TouchableOpacity>
      {pasteNote ? <Text style={s.note}>{pasteNote}</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  box: { flex: 1, maxWidth: 52, height: 52, borderWidth: 1.5, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  digit: { fontSize: 20, fontWeight: "700" },
  // Invisible but touchable, so a long press offers Paste. A transparent colour alone
  // is not enough: text pasted from an email keeps its own colour and shows over the
  // boxes. iOS ignores touches at opacity 0, so stay just above it.
  input: { ...StyleSheet.absoluteFillObject, opacity: 0.011, color: "transparent", backgroundColor: "transparent", fontSize: 20, textAlign: "center" },
  paste: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, paddingVertical: 12 },
  pasteText: { fontSize: 13, fontWeight: "600" },
  note: { color: "#DC2626", fontSize: 12, textAlign: "center", marginBottom: 8 },
});
