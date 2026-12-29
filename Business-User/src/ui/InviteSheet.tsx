// src/ui/InviteSheet.tsx
// "Refer a Friend": a bottom sheet with a preview of the invite, quick share
// buttons (WhatsApp, SMS, email, copy link, more) and the store links built
// into the message itself so the friend can install straight from the chat.
import React, { useMemo } from "react";
import { Linking, Modal, Platform, Pressable, Share, StyleSheet, TouchableOpacity, View } from "react-native";
import * as Clipboard from "expo-clipboard";
import { LinearGradient } from "expo-linear-gradient";
import { CalendarClock, Copy, Mail, MessageCircle, MessageSquare, Plane, Share2, ShieldCheck, Sparkles, X } from "lucide-react-native";
import { Text } from "../../components/AppText";
import { showToast } from "@/app/utils/toast";
import { useAppTheme } from "./useAppTheme";

export const APP_STORE_URL = "https://apps.apple.com/app/22logistics/id6849325346";
export const PLAY_STORE_URL = "https://play.google.com/store/apps/details?id=com.vendoramarketplace.logistics";
export const WEBSITE_URL = "https://22-logistics.com";

const PERKS = [
  { Icon: CalendarClock, text: "Book a car and driver by the hour, day or trip" },
  { Icon: Plane, text: "Airport pickups that track your flight" },
  { Icon: ShieldCheck, text: "Vetted drivers and live trip tracking" },
];

export function inviteMessage(firstName?: string | null) {
  const from = firstName?.trim() ? `${firstName.trim()} invited you` : "You're invited";
  return [
    `🚗 ${from} to ride with 22Logistics!`,
    "",
    "Scheduled rides in Port Harcourt with vetted drivers, airport pickups that follow your flight, and live trip tracking.",
    "",
    `📱 iPhone: ${APP_STORE_URL}`,
    `🤖 Android: ${PLAY_STORE_URL}`,
    `🌐 More: ${WEBSITE_URL}`,
  ].join("\n");
}

type Props = { visible: boolean; onClose: () => void; firstName?: string | null };

export function InviteSheet({ visible, onClose, firstName }: Props) {
  const { colors, isDark } = useAppTheme();
  const message = useMemo(() => inviteMessage(firstName), [firstName]);
  const encoded = encodeURIComponent(message);

  const open = async (url: string, fallback?: () => void) => {
    // openURL directly: canOpenURL needs every scheme declared up front on iOS/Android 11+.
    try {
      await Linking.openURL(url);
    } catch {
      fallback ? fallback() : showToast.error("That app isn't available on this phone");
    }
  };

  const shareMore = async () => {
    try {
      await Share.share(
        Platform.OS === "ios"
          ? { message, url: WEBSITE_URL }
          : { title: "Join me on 22Logistics", message },
        { dialogTitle: "Invite a friend to 22Logistics", subject: "Join me on 22Logistics" },
      );
    } catch {}
  };

  const copy = async () => {
    await Clipboard.setStringAsync(message);
    showToast.success("Invite copied. Paste it anywhere.");
  };

  const actions = [
    { key: "wa", label: "WhatsApp", color: "#25D366", Icon: MessageCircle,
      onPress: () => open(`whatsapp://send?text=${encoded}`, () => open(`https://wa.me/?text=${encoded}`)) },
    { key: "sms", label: "SMS", color: "#3B82F6", Icon: MessageSquare,
      onPress: () => open(Platform.OS === "ios" ? `sms:&body=${encoded}` : `sms:?body=${encoded}`) },
    { key: "mail", label: "Email", color: "#F97316", Icon: Mail,
      onPress: () => open(`mailto:?subject=${encodeURIComponent("Join me on 22Logistics")}&body=${encoded}`) },
    { key: "copy", label: "Copy", color: "#8B5CF6", Icon: Copy, onPress: copy },
    { key: "more", label: "More", color: isDark ? "#E5E7EB" : "#111827", Icon: Share2, onPress: shareMore },
  ];

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose} />
      <View style={[styles.sheet, { backgroundColor: colors.card }]}>
        <LinearGradient
          colors={isDark ? ["#1A46A7", "#0B1B2B"] : ["#1A46A7", "#F97316"]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.hero}
        >
          <TouchableOpacity onPress={onClose} style={styles.close} hitSlop={12} accessibilityLabel="Close">
            <X size={18} color="#FFF" />
          </TouchableOpacity>
          <View style={styles.badge}>
            <Sparkles size={14} color="#FDE68A" />
            <Text style={styles.badgeText}>Share the ride</Text>
          </View>
          <Text style={styles.heroTitle}>Bring a friend along 🚗</Text>
          <Text style={styles.heroSub}>
            Send your invite in one tap. The download links for iPhone and Android are already in the message.
          </Text>
        </LinearGradient>

        <View style={styles.body}>
          {PERKS.map(({ Icon, text }) => (
            <View key={text} style={styles.perk}>
              <View style={[styles.perkIcon, { backgroundColor: isDark ? "#1F2937" : "#EEF2FF" }]}>
                <Icon size={16} color="#1A46A7" />
              </View>
              <Text style={[styles.perkText, { color: colors.text }]}>{text}</Text>
            </View>
          ))}

          <Text style={[styles.label, { color: colors.muted }]}>YOUR INVITE</Text>
          <View style={[styles.preview, { backgroundColor: isDark ? "#0F2A1A" : "#DCF8C6" }]}>
            <Text style={[styles.previewText, { color: isDark ? "#E5E7EB" : "#111827" }]} numberOfLines={9}>
              {message}
            </Text>
          </View>

          <View style={styles.actions}>
            {actions.map(({ key, label, color, Icon, onPress }) => (
              <TouchableOpacity key={key} style={styles.action} onPress={onPress} accessibilityLabel={`Share by ${label}`}>
                <View style={[styles.actionIcon, { backgroundColor: `${color}22` }]}>
                  <Icon size={20} color={color} />
                </View>
                <Text style={[styles.actionLabel, { color: colors.text }]}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)" },
  sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, overflow: "hidden", paddingBottom: 28 },
  hero: { padding: 20, paddingTop: 22 },
  close: { position: "absolute", top: 14, right: 14, width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.18)" },
  badge: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", backgroundColor: "rgba(255,255,255,0.16)", paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, marginBottom: 10 },
  badgeText: { color: "#FFF", fontSize: 12, fontWeight: "600" },
  heroTitle: { color: "#FFF", fontSize: 22, fontWeight: "800", marginBottom: 6 },
  heroSub: { color: "rgba(255,255,255,0.9)", fontSize: 13, lineHeight: 19 },
  body: { paddingHorizontal: 20, paddingTop: 16 },
  perk: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 10 },
  perkIcon: { width: 30, height: 30, borderRadius: 15, alignItems: "center", justifyContent: "center" },
  perkText: { fontSize: 13, flex: 1 },
  label: { fontSize: 11, fontWeight: "700", letterSpacing: 0.6, marginTop: 8, marginBottom: 6 },
  preview: { borderRadius: 14, borderTopLeftRadius: 4, padding: 12 },
  previewText: { fontSize: 12.5, lineHeight: 18 },
  actions: { flexDirection: "row", justifyContent: "space-between", marginTop: 18 },
  action: { alignItems: "center", width: 60 },
  actionIcon: { width: 48, height: 48, borderRadius: 24, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  actionLabel: { fontSize: 12, fontWeight: "600" },
});
