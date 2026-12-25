// Shown when a booking is refused because no car is free (HTTP 409
// FLEET_UNAVAILABLE / VEHICLE_UNAVAILABLE). The customer can move to the
// earliest free time, or save the trip and be told when a car opens up.
// A saved trip is never booked automatically: a trip can run late or be
// extended, so the customer confirms once a car is actually free.
import React from "react";
import { Modal, Pressable, StyleSheet, View } from "react-native";
import { CarFront } from "lucide-react-native";
import { Text } from "@/components/AppText";
import { PrimaryButton } from "@/src/ui/PrimaryButton";
import { useAppTheme } from "@/src/ui/useAppTheme";
import { radius, spacing } from "@/src/ui/theme";
import { FleetBusy, formatSlot } from "@/api/fleet.service";

type Props = {
  info: FleetBusy | null;
  saving: boolean;
  onUseTime: (iso: string) => void;
  onSave: () => void;
  onClose: () => void;
};

export function FleetBusySheet({ info, saving, onUseTime, onSave, onClose }: Props) {
  const { colors } = useAppTheme();
  const s = styles(colors);
  const chosenCar = info?.code === "VEHICLE_UNAVAILABLE";
  return (
    <Modal visible={!!info} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={s.backdrop} onPress={onClose} />
      <View style={s.sheet}>
        <View style={s.icon}><CarFront size={26} color="#9A3412" /></View>
        <Text style={s.title}>{chosenCar ? "That car isn't free" : "No cars free at this time"}</Text>
        <Text style={s.body}>
          {info?.message ??
            "All our cars are booked or still on trips around the time you picked."}
        </Text>
        {info?.suggestedAt ? (
          <Text style={s.body}>
            The earliest a {chosenCar ? "matching " : ""}car is free is{" "}
            <Text style={s.bold}>{formatSlot(info.suggestedAt)}</Text>. You can book that time now, or save this trip and
            we'll notify you by push and email if a car opens up for your original time.
          </Text>
        ) : (
          <Text style={s.body}>Save this trip and we'll notify you by push and email as soon as a car opens up.</Text>
        )}
        <Text style={s.note}>Your trip is not booked or charged until you confirm it.</Text>

        {info?.suggestedAt && (
          <PrimaryButton title={`Book for ${formatSlot(info.suggestedAt)}`} onPress={() => onUseTime(info.suggestedAt!)} marginTop />
        )}
        <PrimaryButton title="Save and notify me" variant="outline" loading={saving} onPress={onSave} marginTop />
        <Pressable onPress={onClose} style={s.cancel}><Text style={s.cancelText}>Cancel</Text></Pressable>
      </View>
    </Modal>
  );
}

const styles = (c: any) =>
  StyleSheet.create({
    backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)" },
    sheet: { backgroundColor: c.background, padding: spacing.xl, paddingBottom: 36, borderTopLeftRadius: radius.xl, borderTopRightRadius: radius.xl },
    icon: { width: 48, height: 48, borderRadius: 24, backgroundColor: "#FFEDD5", alignItems: "center", justifyContent: "center", marginBottom: spacing.sm },
    title: { fontSize: 18, fontWeight: "700", color: c.text, marginBottom: spacing.xs },
    body: { fontSize: 14, color: c.text, marginTop: spacing.xs, lineHeight: 20 },
    bold: { fontWeight: "700", color: c.text },
    note: { fontSize: 12, color: c.muted, marginTop: spacing.sm },
    cancel: { alignItems: "center", paddingVertical: spacing.md },
    cancelText: { color: c.muted, fontSize: 14 },
  });
