// Monthly usage: totals, spend per department, and each staff member against their limit.
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { BarChart3 } from "lucide-react-native";
import { Text } from "../../components/AppText";
import { AppHeader } from "@/src/ui/AppHeader";
import { BusinessService, Usage } from "@/api/business.service";
import { showToast } from "@/app/utils/toast";
import { MonthPicker, StatCard, apiError, currentMonth, naira, useBusinessStyles } from "@/src/ui/business/BusinessUI";

const litres = (n: number) => `${Math.round(n * 10) / 10} L`;

export default function BusinessUsageScreen() {
  const { styles, colors } = useBusinessStyles();
  const [month, setMonth] = useState(currentMonth());
  const [usage, setUsage] = useState<Usage | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setUsage(await BusinessService.usage(month));
    } catch (e) {
      showToast.error("Failed to load usage", apiError(e));
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    load();
  }, [load]);

  const t = usage?.totals;
  const maxDept = Math.max(1, ...(usage?.departments ?? []).map((d) => d.spend));

  return (
    <SafeAreaView edges={["top"]} style={styles.root}>
      <AppHeader title="Monthly Usage" showBack />
      <ScrollView contentContainerStyle={styles.content}>
        <MonthPicker month={month} onChange={setMonth} />
        {loading || !t ? (
          <ActivityIndicator style={{ marginTop: 40 }} color={colors.text} />
        ) : t.trips === 0 ? (
          <View style={styles.empty}>
            <BarChart3 size={48} color="#D1D5DB" />
            <Text style={styles.emptyText}>No paid schedules</Text>
            <Text style={styles.emptySub}>Usage appears here once rides are paid for this month.</Text>
          </View>
        ) : (
          <>
            <View style={styles.statRow}>
              <StatCard label="Total spend" value={naira(t.spend)} sub={`${t.trips} paid schedule${t.trips === 1 ? "" : "s"}`} />
              <StatCard label="Completed" value={String(t.completed)} sub={`of ${t.trips}`} />
            </View>
            <View style={styles.statRow}>
              <StatCard label="Fuel spend" value={naira(t.fuelSpend)} />
              <StatCard label="Fuel usage (approx.)" value={litres(t.fuelLitres)} />
            </View>

            <Text style={styles.sectionTitle}>By department</Text>
            <View style={styles.card}>
              {usage.departments.map((d) => (
                <View key={d.department} style={{ paddingVertical: 8 }}>
                  <View style={[styles.cardTop, { marginBottom: 0 }]}>
                    <Text style={[styles.cardTitle, { fontSize: 13 }]}>{d.department}</Text>
                    <Text style={[styles.cardTitle, { fontSize: 13 }]}>{naira(d.spend)}</Text>
                  </View>
                  <Text style={styles.meta}>
                    {d.trips} schedule{d.trips === 1 ? "" : "s"}
                    {d.fuelLitres ? ` · ${litres(d.fuelLitres)} fuel` : ""}
                  </Text>
                  <View style={styles.progressTrack}>
                    <View style={[styles.progressFill, { width: `${(d.spend / maxDept) * 100}%` }]} />
                  </View>
                </View>
              ))}
            </View>

            {usage.staff.length > 0 && (
              <>
                <Text style={styles.sectionTitle}>By staff</Text>
                {usage.staff.map((s) => {
                  const pct = s.monthlyLimit ? Math.min(100, (s.spend / s.monthlyLimit) * 100) : 0;
                  const near = s.monthlyLimit != null && pct >= 80;
                  return (
                    <View key={s.memberId} style={styles.card}>
                      <View style={styles.cardTop}>
                        <Text style={styles.cardTitle}>{s.name}</Text>
                        <Text style={styles.cardTitle}>{naira(s.spend)}</Text>
                      </View>
                      <Text style={styles.cardSub}>
                        {s.department ?? "No department"} · {s.trips} schedule{s.trips === 1 ? "" : "s"}
                      </Text>
                      {s.monthlyLimit != null ? (
                        <>
                          <View style={styles.progressTrack}>
                            <View style={[styles.progressFill, { width: `${pct}%` }, near && { backgroundColor: "#DC2626" }]} />
                          </View>
                          <Text style={[styles.meta, { marginTop: 4 }, near && { color: "#B91C1C" }]}>
                            {naira(s.remaining)} left of {naira(s.monthlyLimit)} limit
                          </Text>
                        </>
                      ) : (
                        <Text style={[styles.meta, { marginTop: 4 }]}>No monthly limit</Text>
                      )}
                    </View>
                  );
                })}
              </>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
