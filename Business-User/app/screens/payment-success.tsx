import { router, useLocalSearchParams } from "expo-router";
import { CheckCircle2 } from "lucide-react-native";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Text } from "../../components/AppText";
import { useBookings } from "@/context/BookingContext";
import LottieView from "lottie-react-native";
import { colors, radius, spacing, text } from "@/src/ui/theme";
import { Image } from "expo-image";
import { useAppTheme } from "@/src/ui/useAppTheme";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";
import * as FileSystem from "expo-file-system/legacy";
import { Asset } from "expo-asset";
import { airportServiceLabel, multiDayTripLabel } from "@/src/utils/tripLabels";

function SuccessBadge() {
  const { colors: themeColors } = useAppTheme();
  const styles = createStyles(themeColors);
  return (
    <View style={styles.lottieContainer}>
      <LottieView
        source={require("../../assets/animations/Done_tick.json")}
        autoPlay
        loop={false}
        style={{ width: 150, height: 150 }}
      />
    </View>
  );
}

export default function PaymentSuccessScreen() {
  const params = useLocalSearchParams<{
    bookingId: string;
    packageType: string;
    scheduledAt: string;
    pickupAddress: string;
    dropoffAddress: string;
    totalAmount: string;
    reference: string;
    addOns?: string;
    pickupDate?: string;
    pickupTime?: string;
    duration?: string;
    timeSlot?: string;
    outOfLGAFee?: string;
    fuelAmount?: string;
    fuelIncluded?: string;
    airportService?: string;
    multiDayTripType?: string;
    multiDayCount?: string;
    promoCode?: string;
    promoDiscount?: string;
  }>();

  const airportServiceText = airportServiceLabel(params.airportService);
  const multiDayTripTypeText = multiDayTripLabel(params.multiDayTripType);
  const addOnsText = Array.isArray(params.addOns)
    ? params.addOns.join(", ")
    : params.addOns ?? "";
  const promoDiscountValue = Number(params.promoDiscount ?? 0);
  const outOfLGAFeeValue = Number(params.outOfLGAFee ?? 0);
  const fuelAmountValue = Number(params.fuelAmount ?? 0);
  const fuelIsIncluded = params.fuelIncluded === "true";

  const { colors: themeColors } = useAppTheme();
  const styles = createStyles(themeColors);
  const { verifyPayment, fetchBookings } = useBookings();
  const [verifyStatus, setVerifyStatus] = useState<
    "pending" | "confirmed" | "failed"
  >("pending");

  //   useEffect(() => {
  //   const confirmPayment = async () => {
  //     try {
  //       await new Promise ((resolve) => setTimeout(resolve, 2000));
  //       await verifyPayment(params.reference);
  //       await fetchBookings();
  //       setVerifyStatus('confirmed');
  //     } catch (err: any) {
  //       // If already verified by webhook, it returns 400 "Payment not successful"
  //       // but DB may already be updated - refetch regardless
  //       await fetchBookings();
  //       setVerifyStatus('confirmed');
  //     }
  //   };

  //   confirmPayment();
  // }, []);

  useEffect(() => {
    const confirmPayment = async () => {
      let attempts = 0;
      const maxAttempts = 3;

      const tryVerify = async (): Promise<void> => {
        attempts++;
        try {
          await verifyPayment(params.bookingId);
          await fetchBookings();
          setVerifyStatus("confirmed");
        } catch (err: any) {
          console.log(
            `Frontend verify attempt ${attempts} failed:`,
            err?.response?.status,
          );

          if (attempts < maxAttempts) {
            // Wait 3s between frontend retries
            await new Promise((r) => setTimeout(r, 3000));
            return tryVerify();
          }

          // Exhausted retries - still refetch in case webhook already handled it
          await fetchBookings();
          setVerifyStatus("confirmed"); // UI shows confirmed, actual DB state is truth
        }
      };

      // Small initial delay - let Paystack process on their end first
      await new Promise((r) => setTimeout(r, 1500));
      await tryVerify();
    };

    confirmPayment();
  }, []);

  const formattedDate = params.scheduledAt
    ? new Date(params.scheduledAt).toLocaleDateString("en-NG", {
        month: "long",
        day: "numeric",
      })
    : "-";
  const formattedTime = params.scheduledAt
    ? new Date(params.scheduledAt).toLocaleTimeString("en-NG", {
        hour: "2-digit",
        minute: "2-digit",
      })
    : "-";
  const formattedDateTime = params.scheduledAt
    ? new Date(params.scheduledAt).toLocaleString("en-NG", {
        month: "short",
        day: "numeric",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "-";

  const handleDownload = async () => {
    try {
      // Load the bundled asset and read it as base64
      const asset = Asset.fromModule(
        require("../../assets/images/22LogisticsLogo.png"),
      );
      await asset.downloadAsync();
      const base64Logo = await FileSystem.readAsStringAsync(asset.localUri!, {
        encoding: FileSystem.EncodingType.Base64,
      });
      const logoDataUri = `data:image/png;base64,${base64Logo}`;

      const html = `
      <html><body style="font-family:sans-serif;padding:32px;max-width:600px;margin:auto">
        <div style="text-align:center;background:#f0f0f0;padding:20px;border-radius:12px;margin-bottom:24px">
          <img src="${logoDataUri}" style="height:48px;object-fit:contain;margin-bottom:8px" />
          <p style="color:#0B1B2B;margin:4px 0 0;font-size:13px">Official Receipt</p>
        </div>
        <table style="width:100%;border-collapse:collapse;margin-bottom:24px">
          <tr><td style="padding:10px 0;border-bottom:1px solid #F1F5F9;color:#6B7280">Booking ID</td>
              <td style="padding:10px 0;border-bottom:1px solid #F1F5F9;font-weight:700;text-align:right">22LOG${params?.bookingId.slice(-12).toUpperCase()}</td></tr>
          <tr><td style="padding:10px 0;border-bottom:1px solid #F1F5F9;color:#6B7280">Package</td>
              <td style="padding:10px 0;border-bottom:1px solid #F1F5F9;font-weight:700;text-align:right">${params?.packageType}</td></tr>
          <tr><td style="padding:10px 0;border-bottom:1px solid #F1F5F9;color:#6B7280">Date</td>
              <td style="padding:10px 0;border-bottom:1px solid #F1F5F9;font-weight:700;text-align:right">${formattedDate}</td></tr>
          <tr><td style="padding:10px 0;border-bottom:1px solid #F1F5F9;color:#6B7280">Pick-up</td>
              <td style="padding:10px 0;border-bottom:1px solid #F1F5F9;font-weight:700;text-align:right">${params?.pickupAddress}</td></tr>
          <tr><td style="padding:10px 0;border-bottom:1px solid #F1F5F9;color:#6B7280">Drop-off</td>
              <td style="padding:10px 0;border-bottom:1px solid #F1F5F9;font-weight:700;text-align:right">${params?.dropoffAddress}</td></tr>
          ${
            airportServiceText
              ? `<tr><td style="padding:10px 0;border-bottom:1px solid #F1F5F9;color:#6B7280">Airport Service</td>
              <td style="padding:10px 0;border-bottom:1px solid #F1F5F9;font-weight:700;text-align:right">${airportServiceText}</td></tr>`
              : ""
          }
          ${
            multiDayTripTypeText
              ? `<tr><td style="padding:10px 0;border-bottom:1px solid #F1F5F9;color:#6B7280">Multi-Day Trip Type</td>
              <td style="padding:10px 0;border-bottom:1px solid #F1F5F9;font-weight:700;text-align:right">${multiDayTripTypeText}${params.multiDayCount && Number(params.multiDayCount) > 1 ? ` · ${params.multiDayCount} Days` : ""}</td></tr>`
              : ""
          }
          ${
            params.timeSlot || params.duration
              ? `<tr><td style="padding:10px 0;border-bottom:1px solid #F1F5F9;color:#6B7280">Time Slot</td>
              <td style="padding:10px 0;border-bottom:1px solid #F1F5F9;font-weight:700;text-align:right">${params.timeSlot ?? params.duration}</td></tr>`
              : ""
          }
          ${
            addOnsText
              ? `<tr><td style="padding:10px 0;border-bottom:1px solid #F1F5F9;color:#6B7280">Add-ons</td>
              <td style="padding:10px 0;border-bottom:1px solid #F1F5F9;font-weight:700;text-align:right">${addOnsText}</td></tr>`
              : ""
          }
          ${
            outOfLGAFeeValue > 0
              ? `<tr><td style="padding:10px 0;border-bottom:1px solid #F1F5F9;color:#6B7280">Out of LGA Fee</td>
              <td style="padding:10px 0;border-bottom:1px solid #F1F5F9;font-weight:700;text-align:right">₦${outOfLGAFeeValue.toLocaleString()}</td></tr>`
              : ""
          }
          ${
            fuelAmountValue > 0
              ? `<tr><td style="padding:10px 0;border-bottom:1px solid #F1F5F9;color:#6B7280">${fuelIsIncluded ? "Fueling (Included)" : "Fueling Add-on"}</td>
              <td style="padding:10px 0;border-bottom:1px solid #F1F5F9;font-weight:700;text-align:right">₦${fuelAmountValue.toLocaleString()}</td></tr>`
              : ""
          }
          ${
            promoDiscountValue > 0
              ? `<tr><td style="padding:10px 0;border-bottom:1px solid #F1F5F9;color:#6B7280">Promo (${params.promoCode ?? ""})</td>
              <td style="padding:10px 0;border-bottom:1px solid #F1F5F9;font-weight:700;text-align:right;color:#16a34a">-₦${promoDiscountValue.toLocaleString()}</td></tr>`
              : ""
          }
          <tr><td style="padding:10px 0;border-bottom:1px solid #F1F5F9;color:#6B7280">Payment Status</td>
              <td style="padding:10px 0;border-bottom:1px solid #F1F5F9;font-weight:700;text-align:right;color:#22C55E">PAID</td></tr>
          <tr><td style="padding:14px 0;color:#111827;font-weight:800;font-size:16px">Total Amount</td>
              <td style="padding:14px 0;font-weight:900;font-size:18px;text-align:right">₦${params?.totalAmount.toLocaleString()}</td></tr>
        </table>
        <p style="text-align:center;color:#9CA3AF;font-size:12px;margin-top:32px">
          Thank you for riding with 22Logistics<br>
          📞 +1238095832217 · ✉️ hello@22logistics.com
        </p>
      </body></html>
    `;

      const { uri } = await Print.printToFileAsync({ html, base64: false });
      await Sharing.shareAsync(uri, {
        mimeType: "application/pdf",
        dialogTitle: `Receipt - ${params?.packageType}`,
        UTI: "com.adobe.pdf",
      });
    } catch (err) {
      console.error("Download failed:", err);
    }
  };

  return (
    <SafeAreaView style={styles.root}>
      <ScrollView
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        <SuccessBadge />
        <Text style={styles.successTitle}>Payment Successful</Text>
        <Text style={styles.successSub}>
          Your ride is confirmed. A driver will be assigned shortly.
        </Text>

        {/* Verification badge */}
        {/* <View style={[
          styles.verifyBadge,
          verifyStatus === 'confirmed' && styles.verifyBadgeConfirmed,
        ]}>
          {verifyStatus === 'pending' ? (
            <>
              <ActivityIndicator size="small" color="#92400E" style={{ marginRight: 8 }} />
              <Text style={styles.verifyText}>Confirming payment...</Text>
            </>
          ) : (
            <Text style={[styles.verifyText, { color: '#166534' }]}>✓ Payment confirmed</Text>
          )}
        </View> */}

        <Text style={styles.dateLabel}>{formattedDateTime}</Text>

        <View style={styles.card}>
          <Row label="Ride type" value={params.packageType} />
          {airportServiceText ? (
            <Row label="Airport Service" value={airportServiceText} />
          ) : null}
          {multiDayTripTypeText ? (
            <Row
              label="Multi-Day Trip Type"
              value={
                params.multiDayCount && Number(params.multiDayCount) > 1
                  ? `${multiDayTripTypeText} · ${params.multiDayCount} Days`
                  : multiDayTripTypeText
              }
            />
          ) : null}
          <Row label="Schedule date" value={formattedDate} />
          <Row label="Schedule time" value={formattedTime} />
          {params.timeSlot || params.duration ? (
            <Row
              label="Time Slot"
              value={params.timeSlot ?? params.duration ?? "-"}
            />
          ) : null}
          <Row label="Pick up location" value={params.pickupAddress} />
          <Row label="Drop off location" value={params.dropoffAddress} />
          {addOnsText ? (
            <Row label="Add-ons selected" value={addOnsText} />
          ) : null}
          {outOfLGAFeeValue > 0 ? (
            <Row
              label="Out of LGA Fee"
              value={`₦${outOfLGAFeeValue.toLocaleString()}`}
            />
          ) : null}
          {fuelAmountValue > 0 ? (
            <Row
              label={fuelIsIncluded ? "Fueling (Included)" : "Fueling Add-on"}
              value={`₦${fuelAmountValue.toLocaleString()}`}
            />
          ) : null}
          {promoDiscountValue > 0 ? (
            <Row
              label={`Promo (${params.promoCode ?? ""})`}
              value={`-₦${promoDiscountValue.toLocaleString()}`}
              valueStyle={{ color: "#16a34a" }}
            />
          ) : null}
          {params.totalAmount ? (
            <Row
              label="Total Amount"
              value={`₦${Number(params.totalAmount).toLocaleString()}`}
              valueStyle={{ fontWeight: "900" }}
            />
          ) : null}
          {params.bookingId ? (
            <Row
              label="Booking ID"
              value={`#${params.bookingId.slice(-12).toUpperCase()}`}
            />
          ) : null}
          <Row
            label="Status"
            value="Successful"
            valueStyle={{ color: "#22C55E", fontWeight: "800" }}
          />
        </View>


        <View style={styles.driverBanner}>
          <Text style={styles.driverBannerText}>
            Driver Pending Assignment..
          </Text>
          <Image
            source={require("../../assets/images/car.png")}
            style={{ width: 40, height: 40 }}
          />
        </View>

        <TouchableOpacity
          style={[styles.primaryBtn, verifyStatus === "pending" && { opacity: 0.7 }]}
          onPress={() => router.replace("/(tabs)/live")}
          disabled={verifyStatus === "pending"}
        >
          <Text style={styles.primaryBtnText}>
            {verifyStatus === "pending" ? "Loading..." : "View Live Trip"}
          </Text>
        </TouchableOpacity>

        {verifyStatus !== "pending" && (
          <TouchableOpacity onPress={handleDownload} style={styles.outlineBtn}>
            <Text style={styles.outlineBtnText}>Download Receipt</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Row({
  label,
  value,
  valueStyle,
}: {
  label: string;
  value: string;
  valueStyle?: any;
}) {
  const { colors: themeColors } = useAppTheme();
  const styles = createStyles(themeColors);
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, valueStyle]}>{value}</Text>
    </View>
  );
}

const createStyles = (themeColors: any) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: themeColors.background },
    content: { padding: spacing.lg, paddingBottom: 40 },
    successIcon: { alignItems: "center", marginTop: 12, marginBottom: 16 },
    lottieContainer: {
      height: 150,
      justifyContent: "center",
      alignItems: "center",
      // marginBottom: 10,
    },
    successTitle: {
      fontSize: 22,
      fontWeight: "800",
      color: themeColors.text,
      textAlign: "center",
      marginBottom: 8,
    },
    successSub: {
      fontSize: 14,
      color: themeColors.textSecondary,
      textAlign: "center",
      marginBottom: 12,
      lineHeight: 20,
    },
    verifyBadge: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "#FEF3C7",
      borderRadius: 20,
      paddingHorizontal: 16,
      paddingVertical: 8,
      alignSelf: "center",
      marginBottom: 12,
    },
    verifyBadgeConfirmed: { backgroundColor: "#DCFCE7" },
    verifyText: { fontSize: 13, fontWeight: "600", color: "#92400E" },
    dateLabel: {
      fontSize: 12,
      color: colors.muted,
      textAlign: "center",
      marginBottom: spacing.lg,
    },
    card: {
      borderRadius: radius.xl,
      borderWidth: 1,
      borderColor: colors.softBorder,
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
    rowValue: {
      ...text.body,
      fontWeight: "600",
      textAlign: "right",
      flex: 1,
      marginLeft: 16,
      color: themeColors.textPrimary,
    },
    driverBanner: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      backgroundColor: colors.sky,
      borderRadius: radius.lg,
      paddingHorizontal: spacing.lg,
      height: 56,
      marginBottom: spacing.lg,
    },
    driverBannerText: { fontWeight: "700", color: "#1D4ED8", fontSize: 13 },
    primaryBtn: {
      backgroundColor: "#E4C77B",
      paddingVertical: 16,
      borderRadius: 28,
      alignItems: "center",
      marginBottom: 12,
    },
    primaryBtnText: { fontWeight: "700", color: "#3E2723", fontSize: 15 },
    outlineBtn: {
      borderWidth: 1,
      borderColor: colors.border,
      paddingVertical: 16,
      borderRadius: 28,
      alignItems: "center",
    },
    outlineBtnText: { fontWeight: "600", color: "#374151", fontSize: 15 },
  });
