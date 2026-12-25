// Trips the customer saved while no car was free. "Book now" re-runs the
// booking from the saved details; the server checks for a free car again.
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, Pressable, StyleSheet, View } from "react-native";
import { useFocusEffect } from "expo-router";
import { BellRing, Clock } from "lucide-react-native";
import { Text } from "@/components/AppText";
import { useAppTheme } from "@/src/ui/useAppTheme";
import { radius, spacing } from "@/src/ui/theme";
import { showToast } from "@/app/utils/toast";
import { FleetService, SavedTrip, fleetBusy, formatSlot } from "@/api/fleet.service";

type Props = {
  /** Gets the server's { booking, pricing, payment } to open the payment screen. */
  onBooked: (data: any) => void;
  /** Bumped by the parent after it saves a trip, to reload the list. */
  refreshKey?: number;
};

export function SavedTrips({ onBooked, refreshKey }: Props) {
  const { colors } = useAppTheme();
  const s = styles(colors);
  const [trips, setTrips] = useState<SavedTrip[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    FleetService.savedTrips().then(setTrips).catch(() => {});
  }, []);
  useFocusEffect(load);
  useEffect(load, [refreshKey, load]);

  if (!trips.length) return null;

  const book = async (t: SavedTrip) => {
    setBusy(t.id);
    try {
      onBooked(await FleetService.bookTrip(t.id));
      load();
    } catch (err: any) {
      const full = fleetBusy(err);
      Alert.alert(
        full ? "Still no car free" : "Couldn't book this trip",
        full
          ? `${full.message}${full.suggestedAt ? `\n\nEarliest free time: ${formatSlot(full.suggestedAt)}.` : ""}\n\nWe'll keep it saved and notify you when a car opens up.`
          : err?.response?.data?.message ?? "Please try again.",
      );
      load();
    } finally {
      setBusy(null);
    }
  };

  const remove = (t: SavedTrip) =>
    Alert.alert("Remove saved trip?", t.summary, [
      { text: "Keep", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: async () => {
          try {
            await FleetService.removeTrip(t.id);
            showToast.success("Saved trip removed");
            load();
          } catch (err: any) {
            showToast.error("Couldn't remove", err?.response?.data?.message ?? "Please try again.");
          }
        },
      },
    ]);

  return (
    <View style={s.root}>
      <Text style={s.title}>Saved trips waiting for a car</Text>
      {trips.map((t) => {
        const ready = t.status === "NOTIFIED";
        return (
          <View key={t.id} style={[s.card, ready && s.cardReady]}>
            <View style={s.row}>
              {ready ? <BellRing size={16} color={colors.success} /> : <Clock size={16} color={colors.muted} />}
              <Text style={[s.status, ready && { color: colors.success }]}>
                {ready ? "A car is free. Book before it's taken." : "Waiting for a free car"}
              </Text>
            </View>
            <Text style={s.summary}>{t.summary}</Text>
            {!ready && t.suggestedAt && <Text style={s.sub}>Earliest free time when saved: {formatSlot(t.suggestedAt)}</Text>}
            <View style={s.actions}>
              <Pressable onPress={() => book(t)} disabled={!!busy} style={[s.btn, ready && s.btnReady]}>
                {busy === t.id ? <ActivityIndicator color={ready ? "#111827" : colors.text} /> : <Text style={[s.btnText, ready && { color: "#111827" }]}>{ready ? "Book now" : "Try booking"}</Text>}
              </Pressable>
              <Pressable onPress={() => remove(t)} disabled={!!busy} style={s.link}>
                <Text style={s.linkText}>Remove</Text>
              </Pressable>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = (c: any) =>
  StyleSheet.create({
    root: { marginBottom: spacing.lg },
    title: { fontSize: 16, fontWeight: "600", color: c.text, marginBottom: spacing.xs },
    card: { padding: spacing.md, borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, backgroundColor: c.card, marginTop: spacing.xs },
    cardReady: { borderColor: c.success },
    row: { flexDirection: "row", alignItems: "center", gap: 6 },
    status: { fontSize: 12, fontWeight: "600", color: c.muted },
    summary: { fontSize: 14, fontWeight: "600", color: c.text, marginTop: 6 },
    sub: { fontSize: 12, color: c.muted, marginTop: 2 },
    actions: { flexDirection: "row", alignItems: "center", gap: spacing.md, marginTop: spacing.sm },
    btn: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.md, backgroundColor: c.sectionBg, borderWidth: 1, borderColor: c.border, minWidth: 96, alignItems: "center" },
    btnReady: { backgroundColor: c.gold, borderColor: c.gold },
    btnText: { fontSize: 13, fontWeight: "600", color: c.text },
    link: { paddingVertical: 8 },
    linkText: { fontSize: 13, color: c.danger },
  });
