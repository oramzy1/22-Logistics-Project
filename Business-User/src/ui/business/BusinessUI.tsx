// Shared pieces for the business screens, styled like BusinessHome / support tickets.
import React from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { Text } from "../../../components/AppText";
import { useAppTheme } from "../useAppTheme";
import { radius, spacing } from "../theme";

export const naira = (n?: number | null) => `₦${Math.round(n ?? 0).toLocaleString()}`;

export const fmtDateTime = (iso?: string | null) =>
  iso
    ? new Date(iso).toLocaleString("en-NG", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
    : "—";

export const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-NG", { day: "numeric", month: "short", year: "numeric" }) : "—";

export const ROLE_LABEL: Record<string, string> = {
  OWNER: "Owner",
  ADMIN: "Administrator",
  MANAGER: "Manager",
  STAFF: "Staff",
};

export const ROLE_DESCRIPTION: Record<string, string> = {
  ADMIN: "Manage staff; see all company schedules, reports, usage and invoices",
  MANAGER: "Schedule rides; see their department's schedules, reports and usage",
  STAFF: "Schedule rides; see their own schedules and invoices",
};

const STATUS_COLORS: Record<string, { bg: string; text: string }> = {
  ACTIVE: { bg: "#D1FAE5", text: "#065F46" },
  INVITED: { bg: "#DBEAFE", text: "#1D4ED8" },
  SUSPENDED: { bg: "#FEF3C7", text: "#92400E" },
  COMPLETED: { bg: "#D1FAE5", text: "#065F46" },
  IN_PROGRESS: { bg: "#FEF3C7", text: "#92400E" },
  ARRIVED: { bg: "#FEF3C7", text: "#92400E" },
  ACCEPTED: { bg: "#DBEAFE", text: "#1D4ED8" },
  AWAITING_DRIVER: { bg: "#DBEAFE", text: "#1D4ED8" },
  PENDING: { bg: "#F3F4F6", text: "#6B7280" },
  CANCELLED: { bg: "#FEE2E2", text: "#B91C1C" },
};

export function Badge({ value, label }: { value: string; label?: string }) {
  const c = STATUS_COLORS[value] ?? { bg: "#F3F4F6", text: "#6B7280" };
  return (
    <View style={[shared.badge, { backgroundColor: c.bg }]}>
      <Text style={[shared.badgeText, { color: c.text }]}>{label ?? value.replace(/_/g, " ")}</Text>
    </View>
  );
}

// ── Month navigation (YYYY-MM) ──
export const currentMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
export const shiftMonth = (key: string, delta: number) => {
  const [y, m] = key.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};
export const monthLabel = (key: string) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString("en-NG", { month: "long", year: "numeric" });
};

export function MonthPicker({ month, onChange }: { month: string; onChange: (m: string) => void }) {
  const { colors } = useAppTheme();
  const styles = createStyles(colors);
  const isCurrent = month >= currentMonth();
  return (
    <View style={styles.monthRow}>
      <TouchableOpacity style={styles.monthBtn} onPress={() => onChange(shiftMonth(month, -1))} accessibilityLabel="Previous month">
        <ChevronLeft size={18} color={colors.text} />
      </TouchableOpacity>
      <Text style={styles.monthText}>{monthLabel(month)}</Text>
      <TouchableOpacity
        style={[styles.monthBtn, isCurrent && { opacity: 0.3 }]}
        disabled={isCurrent}
        onPress={() => onChange(shiftMonth(month, 1))}
        accessibilityLabel="Next month"
      >
        <ChevronRight size={18} color={colors.text} />
      </TouchableOpacity>
    </View>
  );
}

export function StatCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  const { colors } = useAppTheme();
  const styles = createStyles(colors);
  return (
    <View style={styles.statCard}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
      {sub ? <Text style={styles.statSub}>{sub}</Text> : null}
    </View>
  );
}

export function DetailRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  const { colors } = useAppTheme();
  const styles = createStyles(colors);
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={[styles.detailValue, strong && { fontWeight: "700" }]}>{value}</Text>
    </View>
  );
}

export function useBusinessStyles() {
  const { colors } = useAppTheme();
  return { colors, styles: createStyles(colors) };
}

const shared = StyleSheet.create({
  badge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 20 },
  badgeText: { fontSize: 11, fontWeight: "700" },
});

export const createStyles = (c: any) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: c.background },
    content: { padding: spacing.lg, paddingBottom: 40 },
    sectionTitle: { fontWeight: "600", color: c.text, fontSize: 16, marginTop: spacing.md, marginBottom: 12 },
    card: {
      backgroundColor: c.card,
      borderRadius: radius.lg,
      padding: 16,
      marginBottom: 12,
      borderWidth: 1,
      borderColor: c.border,
    },
    cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 },
    cardTitle: { fontSize: 15, fontWeight: "700", color: c.text },
    cardSub: { fontSize: 12, color: c.textSecondary, marginTop: 2 },
    meta: { fontSize: 11, color: "#9CA3AF" },
    empty: { alignItems: "center", paddingVertical: 48, gap: 8 },
    emptyText: { fontSize: 16, fontWeight: "700", color: c.text },
    emptySub: { fontSize: 13, color: "#6B7280", textAlign: "center", paddingHorizontal: 24 },
    monthRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radius.lg,
      paddingHorizontal: 6,
      height: 48,
      marginBottom: spacing.md,
    },
    monthBtn: { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
    monthText: { fontSize: 15, fontWeight: "700", color: c.text },
    statRow: { flexDirection: "row", gap: 12, marginBottom: 12 },
    statCard: {
      flex: 1,
      backgroundColor: c.card,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: c.softBorder ?? c.border,
      padding: 16,
    },
    statLabel: { fontSize: 11, color: c.textSecondary, marginBottom: 6 },
    statValue: { fontSize: 18, fontWeight: "800", color: c.text, marginBottom: 2 },
    statSub: { fontSize: 12, color: c.textSecondary },
    detailRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
      gap: 12,
    },
    detailLabel: { fontSize: 13, color: c.textSecondary },
    detailValue: { fontSize: 13, fontWeight: "500", color: c.text, flexShrink: 1, textAlign: "right" },
    chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: spacing.md },
    chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: c.border },
    chipActive: { backgroundColor: c.gold, borderColor: c.gold },
    chipText: { fontSize: 12, fontWeight: "600", color: c.text },
    chipTextActive: { color: "#3E2723" },
    progressTrack: { height: 6, borderRadius: 3, backgroundColor: c.cardSecondary ?? "#F3F4F6", marginTop: 8, overflow: "hidden" },
    progressFill: { height: 6, borderRadius: 3, backgroundColor: c.gold },
    actionRow: { flexDirection: "row", gap: 10, marginTop: 10 },
    linkBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      paddingVertical: 8,
      paddingHorizontal: 12,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: c.border,
    },
    linkBtnText: { fontSize: 12, fontWeight: "700", color: c.text },
  });

/** Server message from an axios error, or a fallback. */
export const apiError = (e: unknown, fallback = "Something went wrong") =>
  ((e as { response?: { data?: { message?: string } } })?.response?.data?.message) || fallback;
