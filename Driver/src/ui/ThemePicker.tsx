// Appearance choice for the Account screen: Dark (default), Light, System.
import React from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import { Moon, Smartphone, Sun } from "lucide-react-native";
import { Text } from "../../components/AppText";
import { useAppTheme } from "./useAppTheme";
import { ThemePref, useThemePreference } from "./themePreference";

const OPTIONS: { value: ThemePref; label: string; hint: string; Icon: typeof Moon }[] = [
  { value: "dark", label: "Dark", hint: "Default", Icon: Moon },
  { value: "light", label: "Light", hint: "Always light", Icon: Sun },
  { value: "system", label: "System", hint: "Match my phone", Icon: Smartphone },
];

export function ThemePicker() {
  const { colors, isDark } = useAppTheme();
  const [pref, setPref] = useThemePreference();
  return (
    <View style={styles.wrap}>
      <Text style={[styles.title, { color: colors.text }]}>Appearance</Text>
      <Text style={[styles.sub, { color: colors.muted }]}>Dark mode is the default. Choose System to follow your phone's setting.</Text>
      <View style={styles.row} accessibilityRole="radiogroup">
        {OPTIONS.map(({ value, label, hint, Icon }) => {
          const on = pref === value;
          return (
            <TouchableOpacity
              key={value}
              onPress={() => setPref(value)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${label} theme${value === "dark" ? ", default" : ""}`}
              style={[
                styles.opt,
                { borderColor: on ? "#E4C77B" : colors.softBorder, backgroundColor: on ? (isDark ? "#2A2414" : "#FFF8E6") : colors.card },
              ]}
            >
              <Icon size={18} color={on ? "#E4C77B" : colors.muted} />
              <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
              <Text style={[styles.hint, { color: on ? "#B8963E" : colors.muted }]}>{hint}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingVertical: 12 },
  title: { fontSize: 15, fontWeight: "600" },
  sub: { fontSize: 12, marginTop: 2, marginBottom: 10 },
  row: { flexDirection: "row", gap: 8 },
  opt: { flex: 1, borderWidth: 1.5, borderRadius: 12, paddingVertical: 10, alignItems: "center", gap: 3 },
  label: { fontSize: 13, fontWeight: "700" },
  hint: { fontSize: 10.5 },
});
