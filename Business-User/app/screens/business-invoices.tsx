// Paid schedules as invoices: one PDF per schedule, or the whole month as a statement.
import React, { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Download } from "lucide-react-native";
import { NairaReceipt } from "@/src/ui/NairaReceiptIcon";
import { Text } from "../../components/AppText";
import { AppHeader } from "@/src/ui/AppHeader";
import { PrimaryButton } from "@/src/ui/PrimaryButton";
import { BusinessService, Company, CompanySchedule } from "@/api/business.service";
import { showToast } from "@/app/utils/toast";
import { serviceSummary } from "@/src/utils/tripLabels";
import { shareInvoicePdf, shareStatementPdf } from "@/src/utils/businessPdf";
import { MonthPicker, apiError, currentMonth, fmtDate, naira, useBusinessStyles } from "@/src/ui/business/BusinessUI";

const SCOPE_TEXT = {
  company: "All company invoices",
  department: "Your department's invoices",
  own: "Your invoices",
} as const;

export default function BusinessInvoicesScreen() {
  const { styles, colors } = useBusinessStyles();
  const [month, setMonth] = useState(currentMonth());
  const [company, setCompany] = useState<Company | null>(null);
  const [invoices, setInvoices] = useState<CompanySchedule[]>([]);
  const [scope, setScope] = useState<keyof typeof SCOPE_TEXT>("own");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await BusinessService.invoices(month);
      setCompany(res.company);
      setInvoices(res.invoices);
      setScope(res.scope);
    } catch (e) {
      showToast.error("Failed to load invoices", apiError(e));
    } finally {
      setLoading(false);
    }
  }, [month]);

  useEffect(() => {
    load();
  }, [load]);

  const exportPdf = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
    } catch {
      showToast.error("Could not create the PDF");
    } finally {
      setBusy(null);
    }
  };

  const total = invoices.reduce((s, b) => s + b.totalAmount, 0);

  const header = (
    <View>
      <MonthPicker month={month} onChange={setMonth} />
      {!loading && (
        <>
          <View style={[styles.card, { flexDirection: "row", justifyContent: "space-between", alignItems: "center" }]}>
            <View>
              <Text style={styles.statLabel}>{SCOPE_TEXT[scope]}</Text>
              <Text style={styles.statValue}>{naira(total)}</Text>
              <Text style={styles.statSub}>{invoices.length} paid schedule{invoices.length === 1 ? "" : "s"}</Text>
            </View>
            <NairaReceipt size={28} color={colors.textSecondary} />
          </View>
          <PrimaryButton
            title="Download Monthly Statement"
            loading={busy === "statement"}
            disabled={!company || invoices.length === 0 || !!busy}
            onPress={() => company && exportPdf("statement", () => shareStatementPdf(company, month, invoices))}
            style={{ marginBottom: 16 }}
          />
        </>
      )}
    </View>
  );

  return (
    <SafeAreaView edges={["top"]} style={styles.root}>
      <AppHeader title="Invoices" showBack />
      <FlatList
        data={loading ? [] : invoices}
        keyExtractor={(b) => b.id}
        contentContainerStyle={styles.content}
        ListHeaderComponent={header}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator style={{ marginTop: 40 }} color={colors.text} />
          ) : (
            <View style={styles.empty}>
              <NairaReceipt size={48} color="#D1D5DB" />
              <Text style={styles.emptyText}>No invoices</Text>
              <Text style={styles.emptySub}>Invoices are created when a schedule is paid.</Text>
            </View>
          )
        }
        renderItem={({ item: b }) => (
          <View style={styles.card}>
            <View style={styles.cardTop}>
              <Text style={styles.cardTitle}>{b.trackingId ?? "Schedule"}</Text>
              <Text style={styles.cardTitle}>{naira(b.totalAmount)}</Text>
            </View>
            <Text style={styles.cardSub}>{serviceSummary(b)} · paid {fmtDate(b.createdAt)}</Text>
            <Text style={styles.cardSub}>
              {b.member?.name ?? b.customer.name}
              {b.department ? ` · ${b.department}` : ""}
            </Text>
            <View style={styles.actionRow}>
              <TouchableOpacity
                style={styles.linkBtn}
                disabled={!company || !!busy}
                onPress={() => company && exportPdf(b.id, () => shareInvoicePdf(company, b))}
              >
                {busy === b.id ? <ActivityIndicator size="small" color={colors.text} /> : <Download size={14} color={colors.text} />}
                <Text style={styles.linkBtnText}>Invoice PDF</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      />
    </SafeAreaView>
  );
}
