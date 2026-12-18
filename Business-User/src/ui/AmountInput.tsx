// Naira amount field: commas as you type, with a small bubble over the first
// digit naming its size (Thousands, Millions...).
import React from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { Text } from "../../components/AppText";
import { amountDigits, groupThousands, placeName } from "../utils/amount";
import { useAppTheme } from "./useAppTheme";

export function AmountInput({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  /** Plain digits, e.g. "250000" */
  value: string;
  onChange: (digits: string) => void;
  placeholder?: string;
}) {
  const { colors } = useAppTheme();
  const place = placeName(value);
  return (
    <View style={{ marginBottom: 16 }}>
      <Text style={[s.label, { color: colors.textSecondary }]}>{label}</Text>
      {place ? (
        <View style={s.bubbleRow} accessibilityLiveRegion="polite">
          <View style={s.bubble}>
            <Text style={s.bubbleText}>{place}</Text>
          </View>
          <View style={s.arrow} />
        </View>
      ) : null}
      <View style={[s.field, { borderColor: value ? colors.gold : colors.border, backgroundColor: colors.background }]}>
        <Text style={[s.sign, { color: value ? colors.text : colors.textSecondary }]}>₦</Text>
        <TextInput
          style={[s.input, { color: colors.text }]}
          value={groupThousands(value)}
          onChangeText={(t) => onChange(amountDigits(t))}
          placeholder={placeholder}
          placeholderTextColor="#9CA3AF"
          keyboardType="number-pad"
          accessibilityLabel={label}
        />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  label: { fontSize: 14, fontWeight: "500", marginBottom: 8 },
  bubbleRow: { alignItems: "flex-start", marginBottom: 3, marginLeft: 26 },
  bubble: { backgroundColor: "#0B1B2B", borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  bubbleText: { color: "#E4C77B", fontSize: 11, fontWeight: "700" },
  arrow: {
    marginLeft: 8, width: 0, height: 0,
    borderLeftWidth: 5, borderRightWidth: 5, borderTopWidth: 5,
    borderLeftColor: "transparent", borderRightColor: "transparent", borderTopColor: "#0B1B2B",
  },
  field: { height: 52, borderWidth: 1, borderRadius: 12, paddingHorizontal: 16, flexDirection: "row", alignItems: "center" },
  sign: { fontSize: 16, fontWeight: "700", width: 16 },
  input: { flex: 1, height: "100%", fontSize: 16, fontWeight: "600", paddingVertical: 0, paddingHorizontal: 0 },
});
