// Compact flight status for a booked airport trip (Trip tab and booking details).
// The server checks the flight on a schedule and pushes `booking:updated`, so this
// only renders what the booking already carries.
import React from "react";
import { StyleSheet, View } from "react-native";
import { Plane } from "lucide-react-native";
import { Text } from "@/components/AppText";
import { useAppTheme } from "@/src/ui/useAppTheme";
import { FLIGHT_STATE_LABEL, FlightState, flightStateColor, formatFlightTime } from "@/api/flight.service";

type Props = {
  booking: {
    flightNumber?: string | null;
    flightDirection?: "ARRIVAL" | "DEPARTURE" | null;
    flightAirline?: string | null;
    flightRoute?: string | null;
    flightState?: string | null;
    flightScheduledAt?: string | null;
    flightEstimatedAt?: string | null;
    flightCheckedAt?: string | null;
    flightNote?: string | null;
  };
};

export function FlightStatusCard({ booking: b }: Props) {
  const { colors } = useAppTheme();
  if (!b.flightNumber) return null;

  const state = (b.flightState ?? "UNKNOWN") as FlightState;
  const color = flightStateColor(state);
  const label = FLIGHT_STATE_LABEL[state] ?? "Status unknown";
  const verb = b.flightDirection === "DEPARTURE" ? "Departs" : "Lands";
  const time = b.flightEstimatedAt ?? b.flightScheduledAt;
  const changed = b.flightEstimatedAt && b.flightScheduledAt && b.flightEstimatedAt !== b.flightScheduledAt;

  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.softBorder }]}>
      <View style={styles.row}>
        <View style={[styles.icon, { backgroundColor: `${color}22` }]}>
          <Plane size={16} color={color} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: colors.text }]}>
            {b.flightAirline ? `${b.flightAirline} ` : ""}{b.flightNumber}
          </Text>
          {b.flightRoute ? <Text style={[styles.sub, { color: colors.muted }]}>{b.flightRoute}</Text> : null}
        </View>
        <View style={[styles.pill, { backgroundColor: `${color}22` }]}>
          <Text style={[styles.pillText, { color }]}>{label}</Text>
        </View>
      </View>

      {time && state !== "CANCELLED" ? (
        <Text style={[styles.time, { color: colors.text }]}>
          {verb} {formatFlightTime(time)}
          {changed ? <Text style={[styles.sub, { color: colors.muted }]}>{`  (was ${formatFlightTime(b.flightScheduledAt)})`}</Text> : null}
        </Text>
      ) : null}
      {b.flightNote ? <Text style={[styles.note, { color: colors.muted }]}>{b.flightNote}</Text> : null}
      {b.flightCheckedAt ? (
        <Text style={[styles.checked, { color: colors.muted }]}>
          We keep checking this flight and will tell you if anything changes · last checked {formatFlightTime(b.flightCheckedAt)}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 14, padding: 12, marginBottom: 12, gap: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  icon: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  title: { fontSize: 14, fontWeight: "700" },
  sub: { fontSize: 12 },
  pill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999 },
  pillText: { fontSize: 11, fontWeight: "700" },
  time: { fontSize: 13, fontWeight: "600" },
  note: { fontSize: 12, lineHeight: 17 },
  checked: { fontSize: 11 },
});
