// Company schedules for a month, scoped by role (all / department / own).
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { CalendarClock, ChevronRight } from "lucide-react-native";
import { Text } from "../../components/AppText";
import { AppHeader } from "@/src/ui/AppHeader";
import { BusinessService, CompanySchedule } from "@/api/business.service";
import { useBusiness } from "@/hooks/useBusiness";
import { showToast } from "@/app/utils/toast";
import { serviceSummary } from "@/src/utils/tripLabels";
import { Badge, MonthPicker, apiError, currentMonth, fmtDateTime, naira, useBusinessStyles } from "@/src/ui/business/BusinessUI";

const FILTERS: { label: string; value?: string }[] = [
  { label: "All" },
  { label: "Awaiting driver", value: "AWAITING_DRIVER" },
  { label: "Accepted", value: "ACCEPTED" },
  { label: "In progress", value: "IN_PROGRESS" },
  { label: "Completed", value: "COMPLETED" },
  { label: "Cancelled", value: "CANCELLED" },
];

export default function BusinessSchedulesScreen() {
  const { styles, colors } = useBusinessStyles();
  const { business } = useBusiness();
  const [month, setMonth] = useState(currentMonth());
  const [status, setStatus] = useState<string | undefined>();
  const [rows, setRows] = useState<CompanySchedule[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(
    async (p: number) => {
      if (p === 1) setLoading(true);
      else setLoadingMore(true);
      try {
        const res = await BusinessService.schedules({ month, status, page: p });
        setRows((prev) => (p === 1 ? res.schedules : [...prev, ...res.schedules]));
        setTotal(res.total);
        setPage(p);
      } catch (e) {
        showToast.error("Failed to load schedules", apiError(e));
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [month, status],
  );

  useEffect(() => {
    load(1);
  }, [load]);

  const scopeText = business?.permissions.viewCompany
    ? "All company schedules"
    : business?.permissions.viewDepartment
      ? `${business.department} department and your own schedules`
      : "Your company schedules";

  const header = (
    <View>
      <MonthPicker month={month} onChange={setMonth} />
      <View style={styles.chipRow}>
        {FILTERS.map((f) => {
          const on = status === f.value;
          return (
            <TouchableOpacity key={f.label} style={[styles.chip, on && styles.chipActive]} onPress={() => setStatus(f.value)}>
              <Text style={[styles.chipText, on && styles.chipTextActive]}>{f.label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <Text style={[styles.meta, { marginBottom: 12 }]}>
        {scopeText} · {total} schedule{total === 1 ? "" : "s"}
      </Text>
    </View>
  );

  return (
    <SafeAreaView edges={["top"]} style={styles.root}>
      <AppHeader title="Company Schedules" showBack />
      <FlatList
        data={loading ? [] : rows}
        keyExtractor={(b) => b.id}
        contentContainerStyle={styles.content}
        ListHeaderComponent={header}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator style={{ marginTop: 40 }} color={colors.text} />
          ) : (
            <View style={styles.empty}>
              <CalendarClock size={48} color="#D1D5DB" />
              <Text style={styles.emptyText}>No schedules</Text>
              <Text style={styles.emptySub}>Nothing was scheduled for this month with the current filter.</Text>
            </View>
          )
        }
        onEndReachedThreshold={0.4}
        onEndReached={() => {
          if (!loading && !loadingMore && rows.length < total) load(page + 1);
        }}
        ListFooterComponent={loadingMore ? <ActivityIndicator color={colors.text} /> : null}
        renderItem={({ item: b }) => (
          <TouchableOpacity
            style={styles.card}
            onPress={() => router.push({ pathname: "/screens/business-schedule-report", params: { id: b.id } })}
          >
            <View style={styles.cardTop}>
              <Text style={styles.cardTitle}>{b.trackingId ?? "Schedule"}</Text>
              <Badge value={b.paymentStatus === "UNPAID" ? "PENDING" : b.status} label={b.paymentStatus === "UNPAID" ? "UNPAID" : undefined} />
            </View>
            <Text style={styles.cardSub}>{serviceSummary(b)} · {fmtDateTime(b.scheduledAt)}</Text>
            <Text style={styles.cardSub} numberOfLines={1}>
              {b.member?.name ?? b.customer.name}
              {b.department ? ` · ${b.department}` : ""}
              {b.driver ? ` · Driver: ${b.driver.name}` : ""}
            </Text>
            <View style={[styles.cardTop, { marginTop: 8, marginBottom: 0 }]}>
              <Text style={[styles.cardTitle, { fontSize: 14 }]}>{naira(b.totalAmount)}</Text>
              <ChevronRight size={18} color={colors.textSecondary} />
            </View>
          </TouchableOpacity>
        )}
      />
    </SafeAreaView>
  );
}
