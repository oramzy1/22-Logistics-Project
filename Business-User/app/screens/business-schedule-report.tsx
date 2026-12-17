// One company schedule: who booked it, driver, timeline with stops, money and fuel.
import React, { useEffect, useState } from "react";
import { ActivityIndicator, ScrollView, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useLocalSearchParams } from "expo-router";
import { Download } from "lucide-react-native";
import { Text } from "../../components/AppText";
import { AppHeader } from "@/src/ui/AppHeader";
import { BusinessService, Company, CompanySchedule } from "@/api/business.service";
import { showToast } from "@/app/utils/toast";
import { serviceSummary } from "@/src/utils/tripLabels";
import { shareInvoicePdf } from "@/src/utils/businessPdf";
import {
  Badge, DetailRow, ROLE_LABEL, apiError, fmtDateTime, naira, useBusinessStyles,
} from "@/src/ui/business/BusinessUI";

type Step = { label: string; at: string | null | undefined; note?: string };

export default function BusinessScheduleReportScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { styles, colors } = useBusinessStyles();
  const [b, setB] = useState<CompanySchedule | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (!id) return;
    BusinessService.schedule(id)
      .then(setB)
      .catch((e) => showToast.error("Failed to load schedule", apiError(e)))
      .finally(() => setLoading(false));
  }, [id]);

  const downloadInvoice = async () => {
    if (!b) return;
    setExporting(true);
    try {
      // Company details come with the invoices endpoint (same scope rules).
      const month = b.createdAt.slice(0, 7);
      const res = await BusinessService.invoices(month);
      const company: Company = res.company;
      await shareInvoicePdf(company, b);
    } catch (e) {
      showToast.error("Could not create invoice", apiError(e));
    } finally {
      setExporting(false);
    }
  };

  if (loading || !b) {
    return (
      <SafeAreaView edges={["top"]} style={styles.root}>
        <AppHeader title="Schedule Report" showBack />
        {loading ? <ActivityIndicator style={{ marginTop: 40 }} color={colors.text} /> : (
          <View style={styles.empty}><Text style={styles.emptyText}>Schedule not found</Text></View>
        )}
      </SafeAreaView>
    );
  }

  const steps: Step[] = [
    { label: "Booked", at: b.createdAt, note: b.member ? `by ${b.member.name}` : `by ${b.customer.name}` },
    { label: "Scheduled for", at: b.scheduledAt },
    { label: "Driver accepted", at: b.acceptedByDriverAt },
    { label: "Driver arrived", at: b.arrivedAt },
    { label: "Trip started", at: b.startedAt },
    ...(b.stops ?? []).map((s) => ({ label: `Stop ${s.stopOrder}`, at: s.arrivedAt, note: s.address })),
    ...(b.extensions ?? []).map((x) => ({ label: `Extended +${x.hours}h`, at: x.createdAt, note: naira(x.amount) })),
    { label: b.status === "CANCELLED" ? "Cancelled" : "Trip completed", at: b.completedAt },
  ];

  const extensionTotal = (b.extensions ?? []).reduce((s, x) => s + x.amount, 0);
  const upgradePaid = b.upgrade?.paymentStatus === "PAID" ? b.upgrade.upgradeAmount : 0;
  const vehicle = b.driver?.driverProfile;

  return (
    <SafeAreaView edges={["top"]} style={styles.root}>
      <AppHeader title="Schedule Report" showBack />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.card}>
          <View style={styles.cardTop}>
            <Text style={styles.cardTitle}>{b.trackingId ?? "Schedule"}</Text>
            <Badge value={b.status} />
          </View>
          <Text style={styles.cardSub}>{serviceSummary(b)}</Text>
          <Text style={[styles.cardSub, { marginTop: 6 }]}>{b.pickupAddress}</Text>
          <Text style={styles.meta}>↓</Text>
          <Text style={styles.cardSub}>{b.dropoffAddress}</Text>
          {b.addOns?.length ? <Text style={[styles.meta, { marginTop: 6 }]}>Add-ons: {b.addOns.join(", ")}</Text> : null}
        </View>

        <Text style={styles.sectionTitle}>People</Text>
        <View style={styles.card}>
          <DetailRow label="Booked by" value={b.member?.name ?? b.customer.name} />
          <DetailRow label="Role" value={b.member ? ROLE_LABEL[b.member.role] : "Owner"} />
          <DetailRow label="Department" value={b.department ?? "—"} />
          <DetailRow label="Driver" value={b.driver?.name ?? "Not assigned yet"} />
          {vehicle ? (
            <DetailRow
              label="Vehicle"
              value={[vehicle.vehicleColor, vehicle.vehicleType, vehicle.plateNumber].filter(Boolean).join(" · ") || "—"}
            />
          ) : null}
        </View>

        <Text style={styles.sectionTitle}>Timeline</Text>
        <View style={styles.card}>
          {steps.map((s, i) => (
            <View key={`${s.label}-${i}`} style={{ flexDirection: "row", gap: 12, paddingVertical: 8 }}>
              <View style={{ alignItems: "center", width: 12 }}>
                <View
                  style={{
                    width: 10, height: 10, borderRadius: 5, marginTop: 4,
                    backgroundColor: s.at ? colors.gold : colors.border,
                  }}
                />
                {i < steps.length - 1 && <View style={{ flex: 1, width: 2, backgroundColor: colors.border, marginTop: 2 }} />}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.cardTitle, { fontSize: 13, opacity: s.at ? 1 : 0.5 }]}>{s.label}</Text>
                <Text style={styles.meta}>{s.at ? fmtDateTime(s.at) : "—"}</Text>
                {s.note ? <Text style={styles.cardSub}>{s.note}</Text> : null}
              </View>
            </View>
          ))}
        </View>

        <Text style={styles.sectionTitle}>Payment & fuel</Text>
        <View style={styles.card}>
          <DetailRow label="Payment" value={b.paymentStatus} />
          {b.fuelAddOnAmount ? <DetailRow label="Fuel" value={naira(b.fuelAddOnAmount)} /> : null}
          <DetailRow label="Fuel usage (approx.)" value={b.fuelLitres ? `${b.fuelLitres} L` : "Not included"} />
          {b.discountAmount ? <DetailRow label="Promo discount" value={`-${naira(b.discountAmount)}`} /> : null}
          <DetailRow label="Schedule total" value={naira(b.totalAmount)} strong />
          {extensionTotal ? <DetailRow label="Extensions" value={naira(extensionTotal)} /> : null}
          {upgradePaid ? <DetailRow label="Airport upgrade" value={naira(upgradePaid)} /> : null}
          {extensionTotal || upgradePaid ? (
            <DetailRow label="Total spent" value={naira(b.totalAmount + extensionTotal + upgradePaid)} strong />
          ) : null}
          <DetailRow label="Payment ref" value={b.paymentRef ?? "—"} />
        </View>

        {b.paymentStatus === "PAID" && (
          <TouchableOpacity
            style={[styles.linkBtn, { alignSelf: "stretch", justifyContent: "center", paddingVertical: 14 }]}
            onPress={downloadInvoice}
            disabled={exporting}
          >
            {exporting ? <ActivityIndicator color={colors.text} /> : <Download size={16} color={colors.text} />}
            <Text style={styles.linkBtnText}>Download Invoice (PDF)</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
