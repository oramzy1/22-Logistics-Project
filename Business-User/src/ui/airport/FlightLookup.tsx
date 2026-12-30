// Flight number on an airport schedule. Looks the flight up (AeroDataBox via
// our server) once the number and date are filled in, shows the route and
// time, and offers the right pick-up time. Optional: a flight that can't be
// found never stops the booking.
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Pressable, StyleSheet, View } from "react-native";
import { Plane, TriangleAlert } from "lucide-react-native";
import { Text } from "@/components/AppText";
import { FormInput } from "@/src/ui/FormInput";
import { useAppTheme } from "@/src/ui/useAppTheme";
import { radius, spacing } from "@/src/ui/theme";
import { FlightInfo, FlightService, flightStateColor, formatFlightTime } from "@/api/flight.service";

type Props = {
  value: string;
  onChange: (v: string) => void;
  /** Local date of the flight (the pick-up date), YYYY-MM-DD; null until chosen. */
  date: string | null;
  airportService: string;
  terminalId: string | null;
  /** Called with the looked-up flight (or null) so the form can keep it. */
  onFound: (f: FlightInfo | null) => void;
  /** Sets the pick-up date and time. Leave out where the time is already fixed (upgrades). */
  onUseTime?: (iso: string) => void;
};

export function FlightLookup({ value, onChange, date, airportService, terminalId, onFound, onUseTime }: Props) {
  const { colors } = useAppTheme();
  const s = styles(colors);
  const [state, setState] = useState<
    | { kind: "idle" }
    | { kind: "loading" }
    | { kind: "found"; flight: FlightInfo; warning: string | null }
    | { kind: "missing"; message: string }
    | { kind: "off" }
    | { kind: "error"; message: string }
  >({ kind: "idle" });
  const seq = useRef(0);

  const looksValid = /^\s*[A-Za-z0-9]{2,3}\s*-?\s*\d{1,4}[A-Za-z]?\s*$/.test(value);

  useEffect(() => {
    if (!looksValid || !date) {
      setState({ kind: "idle" });
      onFound(null);
      return;
    }
    const n = ++seq.current;
    setState({ kind: "loading" });
    const t = setTimeout(async () => {
      try {
        const r = await FlightService.lookup({ flightNumber: value, date, airportService, terminalId });
        if (n !== seq.current) return;
        if (!r.configured) setState({ kind: "off" });
        else if (r.found && r.flight) setState({ kind: "found", flight: r.flight, warning: r.warning ?? null });
        else setState({ kind: "missing", message: r.message ?? "We couldn't find this flight. You can still book." });
        onFound(r.found && r.flight ? r.flight : null);
      } catch (err: any) {
        if (n !== seq.current) return;
        setState({ kind: "error", message: err?.response?.data?.message ?? "Couldn't check the flight right now. You can still book." });
        onFound(null);
      }
    }, 700);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value, date, airportService, terminalId, looksValid]);

  const arrival = airportService !== "AIRPORT_DROPOFF";

  return (
    <View style={{ marginTop: spacing.sm }}>
      <FormInput
        label="Flight number (optional)"
        placeholder="e.g. P4 7191"
        value={value}
        onChangeText={(v) => onChange(v.toUpperCase())}
        autoCapitalize="characters"
        autoCorrect={false}
        leftIcon={<Plane size={18} color="#9CA3AF" />}
      />
      {!value ? (
        <Text style={s.hint}>
          Add your flight and we'll track it. If it's delayed or cancelled, we tell you and your driver{arrival ? ", and move your pick-up for late landings" : ""}.
        </Text>
      ) : !date ? (
        <Text style={s.hint}>Choose the pick-up date so we can find your flight.</Text>
      ) : state.kind === "loading" ? (
        <View style={s.row}><ActivityIndicator size="small" /><Text style={s.hint}>Finding your flight…</Text></View>
      ) : state.kind === "found" ? (
        <View style={[s.card, { borderColor: state.warning ? colors.warning : colors.border }]}>
          <View style={s.row}>
            <Plane size={16} color={colors.text} />
            <Text style={s.title}>{state.flight.airline ? `${state.flight.airline} ` : ""}{state.flight.number}</Text>
            <Text style={[s.badge, { color: flightStateColor(state.flight.state) }]}>{state.flight.stateLabel}</Text>
          </View>
          <Text style={s.sub}>{state.flight.route}</Text>
          <Text style={s.sub}>
            {state.flight.direction === "ARRIVAL" ? "Lands" : "Takes off"} {formatFlightTime(state.flight.estimatedAt ?? state.flight.scheduledAt)}
            {state.flight.delayMinutes > 0 ? ` (${state.flight.delayMinutes} min late)` : ""}
            {state.flight.terminal ? ` · Terminal ${state.flight.terminal}` : ""}
          </Text>
          {state.warning ? (
            <View style={[s.row, { marginTop: 6 }]}>
              <TriangleAlert size={14} color={colors.warning} />
              <Text style={[s.sub, { color: colors.warning, flex: 1 }]}>{state.warning}</Text>
            </View>
          ) : null}
          {onUseTime && state.flight.suggestedPickupAt && !state.warning ? (
            <Pressable onPress={() => onUseTime(state.flight.suggestedPickupAt!)} style={s.useBtn}>
              <Text style={s.useText}>Use pick-up time {formatFlightTime(state.flight.suggestedPickupAt)}</Text>
            </Pressable>
          ) : null}
          {onUseTime && state.flight.suggestedPickupAt && !state.warning ? (
            <Text style={s.hint}>
              {state.flight.direction === "ARRIVAL"
                ? `That's ${state.flight.international ? "an hour" : "30 minutes"} after landing, for ${state.flight.international ? "customs and bags" : "your bags"}.`
                : `That gets you to the airport ${state.flight.international ? "3 hours" : "2 hours"} before take-off, allowing an hour's drive.`}
            </Text>
          ) : null}
        </View>
      ) : state.kind === "missing" || state.kind === "error" ? (
        <View style={[s.row, { marginTop: 4 }]}>
          <TriangleAlert size={14} color={colors.warning} />
          <Text style={[s.hint, { flex: 1 }]}>{state.message}</Text>
        </View>
      ) : state.kind === "off" ? (
        <Text style={s.hint}>We'll pass your flight number to your driver.</Text>
      ) : null}
    </View>
  );
}

const styles = (c: any) =>
  StyleSheet.create({
    hint: { fontSize: 12, color: c.muted, marginTop: 4 },
    row: { flexDirection: "row", alignItems: "center", gap: 6 },
    card: { borderWidth: 1, borderRadius: radius.md, padding: spacing.sm, marginTop: 6, backgroundColor: c.card, gap: 2 },
    title: { fontSize: 14, fontWeight: "700", color: c.text, flex: 1 },
    badge: { fontSize: 12, fontWeight: "700" },
    sub: { fontSize: 12, color: c.textSecondary ?? c.muted },
    useBtn: { marginTop: 8, alignSelf: "flex-start", backgroundColor: c.gold, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 8 },
    useText: { color: "#111827", fontWeight: "700", fontSize: 13 },
  });
