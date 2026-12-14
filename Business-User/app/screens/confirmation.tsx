import { router, useLocalSearchParams } from "expo-router";
import { CheckCircle2 } from "lucide-react-native";
import React from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Text } from "../../components/AppText";
import { AppHeader } from "@/src/ui/AppHeader";
import { InfoBanner } from "@/src/ui/InfoBanner";
import { PrimaryButton } from "@/src/ui/PrimaryButton";
import { colors, radius, spacing, text } from "@/src/ui/theme";
import { Image } from "expo-image";
import { useAppTheme } from "@/src/ui/useAppTheme";
import { airportServiceLabel, multiDayTripLabel } from "@/src/utils/tripLabels";

type PriceLine = { key: string; label: string; amount: number; detail?: string };

const parsePriceItems = (raw?: string): PriceLine[] => {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((l) => l && typeof l.label === "string" && Number.isFinite(Number(l.amount))) : [];
  } catch {
    return [];
  }
};

const naira = (n: number) => `₦${Math.round(n).toLocaleString()}`;

function Row({
  label,
  value,
  valueStyle,
  detail,
  labelStyle,
}: {
  label: string;
  value: string;
  valueStyle?: any;
  detail?: string;
  labelStyle?: any;
}) {
  const { colors: themeColors } = useAppTheme();
  const styles = createStyles(themeColors);
  return (
    <View style={styles.row}>
      <View style={{ flex: 1, paddingRight: 8 }}>
        <Text numberOfLines={2} style={[styles.rowLabel, labelStyle]}>
          {label}
        </Text>
        {detail ? <Text style={styles.rowDetail}>{detail}</Text> : null}
      </View>
      <Text numberOfLines={2} style={[styles.rowValue, valueStyle]}>
        {value}
      </Text>
    </View>
  );
}

export default function ConfirmationScreen() {
  // Params passed from ScheduleTabScreen after createBooking succeeds
  const {
    bookingId,
    packageType,
    scheduledAt,
    pickupAddress,
    dropoffAddress,
    totalAmount,
    authorizationUrl,
    reference,
    addOns,
    isExtension,
    pickupDate,
    pickupTime,
    duration,
    outOfLGAFee,
    fuelAmount,
    airportService,
    multiDayTripType,
    multiDayCount,
    fuelIncluded,
    timeSlot,
    promoCode,
    promoDiscount,
    priceItems,
    subtotal,
  } = useLocalSearchParams<{
    bookingId: string;
    packageType: string;
    scheduledAt: string;
    pickupAddress: string;
    dropoffAddress: string;
    totalAmount: string;
    authorizationUrl: string;
    reference: string;
    addOns?: string;
    isExtension?: string;
    pickupDate?: string;
    pickupTime?: string;
    duration?: string;
    outOfLGAFee?: string;
    fuelAmount?: string;
    airportService?: string;
    multiDayTripType?: string;
    multiDayCount?: string;
    fuelIncluded?: string;
    timeSlot?: string;
    promoCode?: string;
    promoDiscount?: string;
    priceItems?: string;
    subtotal?: string;
  }>();
  const { colors: themeColors, isDark } = useAppTheme();
  const styles = createStyles(themeColors);

  const airportServiceText = airportServiceLabel(airportService);
  const multiDayTripTypeText = multiDayTripLabel(multiDayTripType);
  const addOnsText = Array.isArray(addOns)
    ? addOns.join(", ")
    : addOns ?? "";
  const promoDiscountValue = Number(promoDiscount ?? 0);
  const lines = parsePriceItems(priceItems);
  const subtotalValue = Number(subtotal) || lines.reduce((s, l) => s + Number(l.amount), 0);

  const formattedDate = scheduledAt
    ? new Date(scheduledAt).toLocaleDateString("en-NG", {
        month: "long",
        day: "numeric",
      })
    : "-";

  const formattedTime = scheduledAt
    ? new Date(scheduledAt).toLocaleTimeString("en-NG", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "-";

  return (
    <SafeAreaView style={styles.root}>
      <AppHeader title="Confirmation" showBack />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>
          Your ride is reserved. Complete payment to lock in your booking.
        </Text>

        <View style={styles.card}>
          <Row label="Ride type" value={packageType ?? "--"} />
          {airportServiceText ? (
            <Row label="Airport Service" value={airportServiceText} />
          ) : null}
          {multiDayTripTypeText ? (
            <Row
              label="Multi-Day Trip Type"
              value={
                multiDayCount && Number(multiDayCount) > 1
                  ? `${multiDayTripTypeText} · ${multiDayCount} Days`
                  : multiDayTripTypeText
              }
            />
          ) : null}
          <Row label="Schedule date" value={pickupDate ?? "--"} />
          <Row label="Pick-Up time" value={pickupTime ?? "--"} />
          <Row label="Time Slot" value={timeSlot ?? duration ?? "--"} />
          <Row label="Pick up location" value={pickupAddress ?? "--"} />
          <Row label="Drop off location" value={dropoffAddress ?? "--"} />
          {addOnsText ? (
            <Row label="Add-ons selected" value={addOnsText} />
          ) : null}
          {bookingId ? (
            <Row
              label="Booking ID"
              value={`#${bookingId.slice(-10).toUpperCase()}`}
            />
          ) : null}
        </View>

        <Text style={styles.sectionTitle}>Price Breakdown</Text>
        <View style={styles.card}>
          {lines.length ? (
            <>
              {lines.map((l) => (
                <Row key={l.key ?? l.label} label={l.label} detail={l.detail} value={naira(Number(l.amount))} />
              ))}
              <Row
                label="Subtotal"
                value={naira(subtotalValue)}
                labelStyle={styles.strong}
                valueStyle={styles.strong}
              />
            </>
          ) : (
            <>
              {/* Older server: only the fee fields are known */}
              {outOfLGAFee ? (
                <Row label="Out of LGA Fee" value={naira(Number(outOfLGAFee))} />
              ) : null}
              {fuelAmount ? (
                <Row
                  label={fuelIncluded === "true" ? "Fueling (Included)" : "Fueling Add-on"}
                  value={naira(Number(fuelAmount))}
                />
              ) : null}
            </>
          )}
          {promoDiscountValue > 0 ? (
            <Row
              label={`Promo (${promoCode ?? ""})`}
              value={`-₦${promoDiscountValue.toLocaleString()}`}
              valueStyle={{ color: "#16a34a" }}
            />
          ) : null}
          <Row
            label="Total to pay"
            value={naira(Number(totalAmount ?? 0))}
            labelStyle={styles.strong}
            valueStyle={styles.strong}
          />
        </View>

        <View style={styles.driverPending}>
          <Text style={{ fontWeight: "800", color: "#1D4ED8" }}>
            Driver will be assigned soon...
          </Text>
          <Image
            source={require("../../assets/images/car.png")}
            style={{ width: 40, height: 40 }}
          />
        </View>

        {!fuelAmount && (
          <InfoBanner
            variant="info"
            text="Reminder: Please fuel the car as needed during your trip."
          />
        )}

        {outOfLGAFee && (
          <InfoBanner
            variant="basic"
            text="Trips outside Port harcourt and Obio Akpo LGAs attract additional charges."
          />
        )}

        <View style={styles.btnRow}>
          <View style={{ flex: 1 }}>
            <PrimaryButton
              marginTop
              title="Cancel"
              variant={isDark ? "dark" : "outline"}
              onPress={() => router.back()}
            />
          </View>
          <View style={{ width: spacing.md }} />
          <View style={{ flex: 1 }}>
            <PrimaryButton
              title="Proceed to Payment"
              marginTop
              onPress={() =>
                router.push({
                  pathname: "/screens/payment",
                  params: {
                    bookingId,
                    packageType,
                    scheduledAt,
                    pickupAddress,
                    dropoffAddress,
                    totalAmount,
                    authorizationUrl,
                    reference,
                    addOns,
                    isExtension,
                    pickupDate,
                    pickupTime,
                    duration,
                    timeSlot,
                    outOfLGAFee,
                    fuelAmount,
                    fuelIncluded,
                    airportService,
                    multiDayTripType,
                    multiDayCount,
                    promoCode,
                    promoDiscount,
                    priceItems,
                    subtotal,
                  },
                })
              }
            />
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const createStyles = (themeColors: any) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: themeColors.background },
    content: { padding: spacing.lg, paddingBottom: 40 },
    title: {
      ...text.h2,
      fontSize: 18,
      lineHeight: 24,
      marginBottom: spacing.lg,
      color: themeColors.textPrimary,
    },
    card: {
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: themeColors.border,
      backgroundColor: themeColors.background,
      padding: spacing.lg,
      marginBottom: spacing.lg,
    },
    row: {
      flexDirection: "row",
      justifyContent: "space-between",
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: "#F1F5F9",
    },
    rowLabel: { ...text.body, color: themeColors.textSecondary },
    rowDetail: { fontSize: 11, color: themeColors.textSecondary, marginTop: 2, opacity: 0.8 },
    strong: { fontWeight: "700", color: themeColors.textPrimary },
    sectionTitle: {
      ...text.h2,
      fontSize: 16,
      marginBottom: spacing.sm,
      color: themeColors.textPrimary,
    },
    rowValue: {
      ...text.body,
      fontWeight: "500",
      width: 150,
      textAlign: "right",
      color: themeColors.textPrimary,
    },
    driverPending: {
      marginBottom: spacing.lg,
      height: 56,
      borderRadius: radius.lg,
      backgroundColor: colors.sky,
      paddingHorizontal: spacing.lg,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    btnRow: { flexDirection: "row", marginTop: spacing.lg },
  });
