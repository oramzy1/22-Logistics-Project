// Company Trip vs Personal Trip. Staff of a company pick one each time they
// schedule; the same gold / blue badge then follows the trip everywhere.
import React from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import { Building2, CheckCircle2, Circle, User } from "lucide-react-native";
import { Text } from "../../../components/AppText";
import { useAppTheme } from "../useAppTheme";
import { radius } from "../theme";

export type TripProfile = "COMPANY" | "PERSONAL";

const LOOK = {
  COMPANY: { bg: "#FDF3DC", text: "#7A5A00", icon: Building2, label: "Company Trip" },
  PERSONAL: { bg: "#DBEAFE", text: "#1D4ED8", icon: User, label: "Personal Trip" },
} as const;

type TripLike = { rideType?: string | null; business?: { companyName: string } | null };

export const tripProfileOf = (b: TripLike): TripProfile => (b.rideType === "BUSINESS" ? "COMPANY" : "PERSONAL");

/** "Acme Ltd (Company Trip)" / "Personal Account (Personal Trip)" for receipts and summaries. */
export const scheduledUnder = (profile: TripProfile, companyName?: string | null) =>
  profile === "COMPANY" ? (companyName ? `${companyName} (Company Trip)` : "Company Trip") : "Personal Account (Personal Trip)";

export function TripProfileBadge({ trip }: { trip: TripLike }) {
  const profile = tripProfileOf(trip);
  const { bg, text, icon: Icon, label } = LOOK[profile];
  const company = profile === "COMPANY" ? trip.business?.companyName : null;
  return (
    <View style={[s.badge, { backgroundColor: bg }]}>
      <Icon size={11} color={text} />
      <Text style={[s.badgeText, { color: text }]} numberOfLines={1}>
        {company ? `${label} · ${company}` : label}
      </Text>
    </View>
  );
}

export function TripProfilePicker({
  value,
  onChange,
  companyName,
  error,
}: {
  value: TripProfile | null;
  onChange: (p: TripProfile) => void;
  companyName: string;
  error?: boolean;
}) {
  const { colors } = useAppTheme();
  const options: { id: TripProfile; note: string }[] = [
    { id: "COMPANY", note: `Recorded under ${companyName} and visible to your company.` },
    { id: "PERSONAL", note: "Recorded under your own account. Your company cannot see it." },
  ];
  return (
    <View style={{ marginBottom: 12 }}>
      <View style={{ flexDirection: "row", gap: 10 }}>
        {options.map(({ id, note }) => {
          const { bg, text, icon: Icon, label } = LOOK[id];
          const on = value === id;
          const Mark = on ? CheckCircle2 : Circle;
          return (
            <TouchableOpacity
              key={id}
              activeOpacity={0.85}
              onPress={() => onChange(id)}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={`${label}. ${note}`}
              style={[
                s.option,
                { backgroundColor: on ? bg : colors.card, borderColor: on ? text : error ? "#dc2626" : colors.border },
              ]}
            >
              <View style={s.optionTop}>
                <Icon size={18} color={on ? text : colors.textSecondary} />
                <Mark size={18} color={on ? text : colors.textSecondary} />
              </View>
              <Text style={[s.optionTitle, { color: on ? text : colors.text }]}>{label}</Text>
              <Text style={[s.optionNote, { color: on ? text : colors.textSecondary }]}>{note}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      {error ? <Text style={s.error}>Please select Company Trip or Personal Trip.</Text> : null}
    </View>
  );
}

const s = StyleSheet.create({
  badge: {
    flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start",
    paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, marginTop: 4, maxWidth: "100%",
  },
  badgeText: { fontSize: 11, fontWeight: "700", flexShrink: 1 },
  option: { flex: 1, borderWidth: 1.5, borderRadius: radius.lg, padding: 12 },
  optionTop: { flexDirection: "row", justifyContent: "space-between", marginBottom: 8 },
  optionTitle: { fontSize: 14, fontWeight: "700", marginBottom: 4 },
  optionNote: { fontSize: 11, lineHeight: 15 },
  error: { color: "#dc2626", fontSize: 12, marginTop: 6 },
});
