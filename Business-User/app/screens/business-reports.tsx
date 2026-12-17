// Journey report for a month: schedule, staff, department, driver, stops,
// timestamps, amount and fuel. Exportable as PDF.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { ActivityIndicator, FlatList, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { FileText } from "lucide-react-native";
import { Text } from "../../components/AppText";
import { AppHeader } from "@/src/ui/AppHeader";
import { PrimaryButton } from "@/src/ui/PrimaryButton";
import { BusinessService, CompanySchedule } from "@/api/business.service";
import { showToast } from "@/app/utils/toast";
import { serviceSummary } from "@/src/utils/tripLabels";
import { shareReportPdf } from "@/src/utils/businessPdf";
import {
  Badge, MonthPicker, StatCard, apiError, currentMonth, fmtDateTime, naira, useBusinessStyles,
} from "@/src/ui/business/BusinessUI";

export default function BusinessReportsScreen() {
  const { styles, colors } = useBusinessStyles();
  const [month, setMonth] = useState(currentMonth());
  const [rows, setRows] = useState<CompanySchedule[]>([]);
  const [companyName, setCompanyName] = useState("");
  const [department, setDepartment] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await BusinessService.reports(month);
      setRows(res.rows);
      setCompanyName(res.companyName);
    } catch (e) {
      showToast.error("Failed to load report", apiError(e));
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    load();
  }, [load]);

  const departments = useMemo(
    () => [...new Set(rows.map((r) => r.department).filter((d): d is string => !!d))].sort(),
    [rows],
  );
  const shown = department ? rows.filter((r) => r.department === department) : rows;
  const spend = shown.reduce((s, r) => s + r.totalAmount, 0);
  const fuelL = shown.reduce((s, r) => s + (r.fuelLitres ?? 0), 0);

  const exportPdf = async () => {
    setExporting(true);
    try {
      await shareReportPdf(department ? `${companyName} — ${department}` : companyName, month, shown);
    } catch {
      showToast.error("Could not create the PDF");
    } finally {
      setExporting(false);
    }
  };

  const header = (
    <View>
      <MonthPicker month={month} onChange={setMonth} />
      {departments.length > 1 && (
        <View style={styles.chipRow}>
          {[null, ...departments].map((d) => {
            const on = department === d;
            return (
              <TouchableOpacity key={d ?? "all"} style={[styles.chip, on && styles.chipActive]} onPress={() => setDepartment(d)}>
                <Text style={[styles.chipText, on && styles.chipTextActive]}>{d ?? "All departments"}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      )}
      {!loading && (
        <>
          <View style={styles.statRow}>
            <StatCard label="Paid schedules" value={String(shown.length)} />
            <StatCard label="Amount" value={naira(spend)} />
            <StatCard label="Fuel" value={`${Math.round(fuelL * 10) / 10} L`} />
          </View>
          <PrimaryButton
            title="Export Report (PDF)"
            onPress={exportPdf}
            loading={exporting}
            disabled={shown.length === 0}
            style={{ marginBottom: 16 }}
          />
        </>
      )}
    </View>
  );

  return (
    <SafeAreaView edges={["top"]} style={styles.root}>
      <AppHeader title="Reports" showBack />
      <FlatList
        data={loading ? [] : shown}
        keyExtractor={(r) => r.id}
        contentContainerStyle={styles.content}
        ListHeaderComponent={header}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator style={{ marginTop: 40 }} color={colors.text} />
          ) : (
            <View style={styles.empty}>
              <FileText size={48} color="#D1D5DB" />
              <Text style={styles.emptyText}>Nothing to report</Text>
              <Text style={styles.emptySub}>Paid schedules for this month will appear here.</Text>
            </View>
          )
        }
        renderItem={({ item: r }) => (
          <TouchableOpacity
            style={styles.card}
            onPress={() => router.push({ pathname: "/screens/business-schedule-report", params: { id: r.id } })}
          >
            <View style={styles.cardTop}>
              <Text style={styles.cardTitle}>{r.member?.name ?? r.customer.name}</Text>
              <Badge value={r.status} />
            </View>
            <Text style={styles.cardSub}>
              {r.department ?? "No department"} · {serviceSummary(r)}
            </Text>
            <Text style={styles.cardSub}>Driver: {r.driver?.name ?? "Not assigned"}</Text>
            <Text style={[styles.meta, { marginTop: 4 }]}>
              Scheduled {fmtDateTime(r.scheduledAt)} · Started {fmtDateTime(r.startedAt)} · Ended {fmtDateTime(r.completedAt)}
            </Text>
            {r.stops?.length ? <Text style={styles.meta}>{r.stops.length} stop{r.stops.length === 1 ? "" : "s"}</Text> : null}
            <View style={[styles.cardTop, { marginTop: 8, marginBottom: 0 }]}>
              <Text style={[styles.cardTitle, { fontSize: 14 }]}>{naira(r.totalAmount)}</Text>
              <Text style={styles.meta}>{r.fuelLitres ? `Fuel ≈ ${r.fuelLitres} L` : "No fuel add-on"}</Text>
            </View>
          </TouchableOpacity>
        )}
      />
    </SafeAreaView>
  );
}
