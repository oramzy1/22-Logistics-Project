// Business-User/app/(tabs)/live.tsx

import { BookingService } from "@/api/booking.service";
import { useBookings } from "@/context/BookingContext";
import { CancelRideFlow } from "@/src/ui/CancelRideFlow";
import { EndTripFlow } from "@/src/ui/EndTripFlow";
import { LiveSkeleton } from "@/src/ui/skeletons/LiveSkeleton";
import { FlightStatusCard } from "@/src/ui/airport/FlightStatusCard";
import { FlightLookup } from "@/src/ui/airport/FlightLookup";
import { localDate } from "@/api/flight.service";
import { PH_AIRPORTS } from "@/src/utils/airports";
import { getRideTimeLabel, getRideTimeRemaining } from "@/src/utils/rideTimer";
import { router, useLocalSearchParams } from "expo-router";
import { useUnreadTripMessages } from "@/hooks/useUnreadTripMessages";
import {
  ArrowRight,
  Bell,
  CarFront,
  ChevronLeft,
  Clock,
  MapPin,
  Phone,
  Star,
  ArrowBigRight,
  ClockCheck,
  ClockFading,
} from "lucide-react-native";
import React, { useEffect, useState } from "react";
import {
  Alert,
  FlatList,
  Image,
  ImageBackground,
  Modal,
  ScrollView,
  Linking,
  StyleSheet,
  Switch,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Text } from "../../components/AppText";
import { Chat } from "../../components/Chat";
import { BookingsSkeleton } from "@/src/ui/skeletons/BookingsSkeleton";
import { useBookingSocket } from "@/hooks/useBookingSocket";
import EmptyState from "@/src/ui/EmptyState";
import { useAppTheme } from "@/src/ui/useAppTheme";
import { PrimaryButton } from "@/src/ui/PrimaryButton";
import { usePrices, formatPrice } from "@/hooks/usePrices";
import { CallScreen } from "../screens/call-screen";
import { useAuth } from "@/context/AuthContext";
import { useWebRTCCall } from "@/hooks/useWebRTCCall";
import { socketService } from "@/api/socket.service";
import { useCall } from "@/context/CallContext";
import apiClient from "@/api/api";
import { addHours, formatTime, isExtensionAllowed } from "@/src/utils/timeSlots";
import {
  isAirportTrip,
  isMultiDayTrip,
  serviceSummary,
} from "@/src/utils/tripLabels";

type AirportServiceKey = "AIRPORT_PICKUP" | "AIRPORT_DROPOFF" | "AIRPORT_ROUND_TRIP";
type UpgradeOption = {
  airportService: AirportServiceKey;
  upgradeAmount: number;
  fuelTopUpAmount: number;
};
const AIRPORT_SERVICE_LABEL: Record<AirportServiceKey, string> = {
  AIRPORT_PICKUP: "Airport Pickup",
  AIRPORT_DROPOFF: "Airport Drop-off",
  AIRPORT_ROUND_TRIP: "Airport Round Trip",
};

export default function LiveTabScreen() {
  const { colors: themeColors } = useAppTheme();
  const styles = createStyles(themeColors);
  const [showDriverDetails, setShowDriverDetails] = useState(false);
  const [extendTrip, setExtendTrip] = useState(true);
  const [selectedExtension, setSelectedExtension] = useState<string | null>(
    null,
  );
  const [showChat, setShowChat] = useState(false);
  const { prices } = usePrices();
  const { activeBookings, isLoading, fetchBookings, patchBooking } =
    useBookings();
  const [isExtending, setIsExtending] = useState(false);
  const [showEndFlow, setShowEndFlow] = useState(false);
  const [showCancelFlow, setShowCancelFlow] = useState(false);
  const { bookingId } = useLocalSearchParams<{ bookingId?: string }>();
  const { user } = useAuth();
  const [showCall, setShowCall] = useState(false);
  const [isOutgoingCall, setIsOutgoingCall] = useState(false);
  const [activeCallType, setActiveCallType] = useState<"audio" | "video">(
    "audio",
  );
  const [isUpgrading, setIsUpgrading] = useState(false);
  const [showUpgradeSheet, setShowUpgradeSheet] = useState(false);
  const [upgradeOptions, setUpgradeOptions] = useState<UpgradeOption[]>([]);
  const [selectedService, setSelectedService] = useState<AirportServiceKey | null>(null);
  // Airport details for the upgrade: the terminal (required) and an optional flight.
  const [upgradeTerminal, setUpgradeTerminal] = useState<string | null>(null);
  const [upgradeFlight, setUpgradeFlight] = useState("");
  const [quotesLoading, setQuotesLoading] = useState(false);


  const webrtc = useCall();
  const [ratingStats, setRatingStats] = useState({
    totalRatings: 0,
    averageRating: 5.0,
    breakdown: { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 },
  });

  useEffect(() => {
    if (webrtc.callState === "incoming") {
      setIsOutgoingCall(false);
      setShowCall(true);
    }
  }, [webrtc.callState]);

  const bookingsWithDrivers = activeBookings.filter(
    (b) =>
      b.status === "ACCEPTED" ||
      b.status === "IN_PROGRESS" ||
      b.status === "ARRIVED",
  );

  const activeBooking = bookingId
    ? (bookingsWithDrivers.find((b) => b.id === bookingId) ??
      bookingsWithDrivers[0])
    : bookingsWithDrivers[0];

  const { unreadCount, clearUnread } = useUnreadTripMessages(
    activeBooking?.id ?? null,
    user?.id ?? "",
  );
  // const upgradeAmount = Math.max(
  //   0,
  //   (prices.price_airport ?? 0) - (activeBooking?.totalAmount ?? 0),
  // );

  const paidExtensionMinutes =
    activeBooking?.extensions
      ?.filter((e: any) => e.paymentStatus === "PAID")
      ?.reduce((sum: number, e: any) => {
        // extension hours stored as e.hours
        return sum + (e.hours ?? 0) * 60;
      }, 0) ?? 0;

  const timerOptions = {
    tripStartedAt:
      activeBooking?.status === "IN_PROGRESS"
        ? (activeBooking as any).updatedAt // fallback: when status changed to IN_PROGRESS
        : null,
    extensionMinutes: paidExtensionMinutes,
  };

  const [timeResult, setTimeResult] = useState(() =>
    getRideTimeRemaining(
      activeBooking?.packageType ?? "",
      activeBooking?.scheduledAt ?? "",
      timerOptions,
    ),
  );

const extensions = [
  { h: "1-Hours", p: formatPrice(prices.ext_price_1_hour), hours: 1 },
  { h: "2-Hours", p: formatPrice(prices.ext_price_2_hours), hours: 2 },
  { h: "3-Hours", p: formatPrice(prices.ext_price_3_hours), hours: 3 },
];

      const PACKAGE_BASE_HOURS: Record<string, number> = {
  "3 Hours": 3,
  "6 Hours": 6,
  "10 Hours": 10,
  "Airport Schedule": 3,
};

const baseDurationHours =
  PACKAGE_BASE_HOURS[activeBooking?.packageType ?? ""] ?? null;

const currentEndAt =
  activeBooking && baseDurationHours !== null
    ? addHours(
        new Date(activeBooking.scheduledAt),
        baseDurationHours + paidExtensionMinutes / 60,
      )
    : null;

  const openUpgradeSheet = async (bookingIdArg?: string) => {
    const id = bookingIdArg ?? activeBooking?.id;
    if (!id) return;
    setShowUpgradeSheet(true);
    setQuotesLoading(true);
    setSelectedService(null);
    setUpgradeTerminal(null);
    setUpgradeFlight("");
    setUpgradeOptions([]);
    try {
      const res = await apiClient.get(`/upgrade/quotes/${id}`);
      setUpgradeOptions(res.data.options ?? []);
    } catch (err: any) {
      setShowUpgradeSheet(false);
      Alert.alert(
        "Upgrade unavailable",
        err?.response?.data?.message ?? "Could not load upgrade options",
      );
    } finally {
      setQuotesLoading(false);
    }
  };

  const handleUpgrade = async () => {
    if (!activeBooking || !selectedService) return;
    setIsUpgrading(true);
    try {
      const flight = upgradeFlight.trim();
      const res = await apiClient.post("/upgrade", {
        bookingId: activeBooking.id,
        airportService: selectedService,
        airportTerminal: upgradeTerminal,
        ...(flight ? { flightNumber: flight, flightDate: localDate(new Date(activeBooking.scheduledAt)) } : {}),
      });
      setShowUpgradeSheet(false);
      router.push({
        pathname: "/screens/payment",
        params: {
          bookingId: activeBooking.id,
          packageType: `Upgrade: ${AIRPORT_SERVICE_LABEL[selectedService]}`,
          scheduledAt: activeBooking.scheduledAt,
          pickupAddress: activeBooking.pickupAddress,
          dropoffAddress: activeBooking.dropoffAddress,
          totalAmount: String(res.data.upgrade.upgradeAmount),
          authorizationUrl: res.data.payment.authorizationUrl,
          reference: res.data.payment.reference,
          isUpgrade: "true",
        },
      });
    } catch (err: any) {
      Alert.alert(
        "Upgrade Failed",
        err?.response?.data?.message ?? "Could not initialize upgrade",
      );
    } finally {
      setIsUpgrading(false);
    }
  };

  const selectedOption = upgradeOptions.find((o) => o.airportService === selectedService);

useBookingSocket({
  onBookingUpdated: (updatedBooking) => {
    patchBooking(updatedBooking);

    const current = activeBookings.find(
      (b) => b.id === updatedBooking.id,
    );

    if (
      current?.status === "ACCEPTED" &&
      updatedBooking.status === "IN_PROGRESS"
    ) {
      Alert.alert(
        "Trip Started",
        "Your driver has arrived at the pick-up location and your trip has started.",
        [{ text: "OK" }],
      );
    }

    if (updatedBooking.status === "COMPLETED") {
      Alert.alert("Trip Completed", "Your trip has been completed. Thank you for riding with 22 Logistics.", [
        {
          text: "View Receipt",
          onPress: () => router.push("/(tabs)/bookings"),
        },
      ]);
    }
  },

  onUpgradeRequested: (data) => {
    if (data.bookingId !== activeBooking?.id) return;

    Alert.alert(
      "Airport Upgrade Available",
      `Your driver suggests upgrading to an Airport ride, starting from ${formatPrice(data.upgradeAmount)}.`,
      [
        { text: "Not now", style: "cancel" },
        { text: "View options", onPress: () => openUpgradeSheet(data.bookingId) },
      ],
    );
  },
});

  useEffect(() => {
    const fetchStats = async () => {
      const driverId = activeBooking?.driver?.id;
      if (driverId) {
        try {
          const response = await apiClient.get(
            `/users/${driverId}/rating-stats`,
          );
          setRatingStats(response.data);
        } catch (err) {
          console.error("Failed to load rating stats", err);
        }
      }
    };
    fetchStats();
  }, [activeBooking?.driver?.id]);

  useEffect(() => {
    if (!activeBooking) return;
    const interval = setInterval(() => {
      setTimeResult(
        getRideTimeRemaining(
          activeBooking.packageType,
          activeBooking.scheduledAt,
          timerOptions,
        ),
      );
    }, 60000);
    return () => clearInterval(interval);
  }, [activeBooking?.id, activeBooking?.status, paidExtensionMinutes]);

  // useBookingSocket({
  //   onBookingUpdated: (updatedBooking) => {
  //     patchBooking(updatedBooking);

  //     // Alert user when driver status changes to IN_PROGRESS (arrived + started)
  //     const current = activeBookings.find((b) => b.id === updatedBooking.id);
  //     if (
  //       current?.status === "ACCEPTED" &&
  //       updatedBooking.status === "IN_PROGRESS"
  //     ) {
  //       Alert.alert(
  //         "Driver Arrived!",
  //         "Your driver has arrived at the pickup location and started the trip.",
  //         [{ text: "OK" }],
  //       );
  //     }

  //     // Trip completed by driver - clear live tab
  //     if (updatedBooking.status === "COMPLETED") {
  //       Alert.alert("Trip Completed", "Your trip has been completed. Thank you for riding with 22 Logistics.", [
  //         {
  //           text: "View Receipt",
  //           onPress: () => router.push("/(tabs)/bookings"),
  //         },
  //       ]);
  //     }
  //   },
  // });

  const handleExtendTrip = async () => {
    if (!selectedExtension) return;
    setIsExtending(true);
    try {
      const res = await BookingService.createExtension(
        activeBooking.id,
        selectedExtension,
      );
      router.push({
        pathname: "/screens/payment",
        params: {
          bookingId: activeBooking.id,
          packageType: `Extension: ${selectedExtension}`,
          scheduledAt: activeBooking.scheduledAt,
          pickupAddress: activeBooking.pickupAddress,
          dropoffAddress: activeBooking.dropoffAddress,
          totalAmount: String(res.extension.amount),
          authorizationUrl: res.payment.authorizationUrl,
          reference: res.payment.reference,
          isExtension: "true", // flag so success screen knows
        },
      });
    } catch (err: any) {
      // Log the full error so you can actually see what's happening
      console.error(
        "Extension error full:",
        JSON.stringify({
          status: err?.response?.status,
          data: err?.response?.data,
          message: err?.message,
          code: err?.code,
        }),
      );

      const message =
        err?.response?.data?.message ??
        err?.response?.data?.error ??
        err?.message ??
        "Failed to initialize extension";

      // EXTENSION_BLOCKED: the car is booked for another trip soon after this one.
      Alert.alert(
        err?.response?.data?.code === "EXTENSION_BLOCKED" ? "Can't extend that long" : "Extension Failed",
        message,
      );
    } finally {
      setIsExtending(false);
    }
  };

  useEffect(() => {
    if (!activeBooking) return;
    const interval = setInterval(() => {
      setTimeResult(
        getRideTimeRemaining(
          activeBooking.packageType,
          activeBooking.scheduledAt,
        ),
      );
    }, 60000); // update every minute
    return () => clearInterval(interval);
  }, [activeBooking?.id]);

  // At the top of the return, before the map background:
  if (isLoading) {
    return <LiveSkeleton />;
  }

  // Empty state - no active bookings
  if (bookingsWithDrivers.length === 0 && !showEndFlow) {
    return (
      <SafeAreaView
        style={{
          flex: 1,
          backgroundColor: themeColors.background,
          justifyContent: "center",
          alignItems: "center",
          padding: 32,
        }}
      >
        <EmptyState
          Icon={CarFront}
          title="No Active Bookings"
          subtitle="You currently do not have any active bookings at the moment."
        />
        <PrimaryButton
          marginTop
          title="Schedule a Ride"
          onPress={() => router.replace("/(tabs)/schedule")}
          style={{ width: 100 }}
        />
      </SafeAreaView>
    );
  }

  // Multiple active bookings - show a picker list
  if (bookingsWithDrivers.length >= 2 && !bookingId) {
    return (
      <SafeAreaView
        style={{ flex: 1, backgroundColor: themeColors.background }}
        edges={["top"]}
      >
        <View
          style={{ flexDirection: "row", alignItems: "center", padding: 20 }}
        >
          <TouchableOpacity
            onPress={() => router.back()}
            style={{ marginRight: 12 }}
          >
            <ChevronLeft size={24} color={themeColors.text} />
          </TouchableOpacity>
          <Text
            style={{ fontSize: 18, fontWeight: "600", color: themeColors.text }}
          >
            Active Trips
          </Text>
        </View>
        <FlatList
          data={bookingsWithDrivers}
          keyExtractor={(b) => b.id}
          contentContainerStyle={{ padding: 20, gap: 12 }}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={{
                backgroundColor: themeColors.card,
                borderRadius: 16,
                padding: 16,
                borderWidth: 1,
                borderColor: themeColors.border,
              }}
              onPress={() =>
                router.push({
                  pathname: "/live",
                  params: { bookingId: item.id },
                })
              }
            >
              <Text
                style={{
                  fontWeight: "600",
                  fontSize: 15,
                  color: themeColors.textSecondary,
                  marginBottom: 4,
                }}
              >
                {serviceSummary(item)}
              </Text>
              <Text
                style={{
                  color: themeColors.textSecondary,
                  fontSize: 13,
                  marginBottom: 8,
                }}
              >
                {item.pickupAddress}{" "}
                <ArrowBigRight size={12} color={themeColors.text} />{" "}
                {item.dropoffAddress}
              </Text>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                }}
              >
                <Text
                  style={{
                    fontSize: 13,
                    color: themeColors.textSecondary,
                    textDecorationLine: "underline",
                    fontWeight: "600",
                  }}
                >
                  {item.status === "IN_PROGRESS"
                    ? "In Progress"
                    : item.status === "ACCEPTED"
                      ? "Driver en route"
                      : item.status === "ARRIVED"
                        ? "Driver Arrived"
                        : "Awaiting Driver"}
                </Text>
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: "700",
                    color: themeColors.textSecondary,
                  }}
                >
                  ₦{item.totalAmount.toLocaleString()}
                </Text>
              </View>
            </TouchableOpacity>
          )}
        />
      </SafeAreaView>
    );
  }

  // Helper for the two time boxes
  const timeUsedLabel = (() => {
    if (!activeBooking) return "-";
    const start = new Date(activeBooking.scheduledAt);
    const elapsedMs = Date.now() - start.getTime();
    const h = Math.floor(elapsedMs / 3600000);
    const m = Math.floor((elapsedMs % 3600000) / 60000);
    return h > 0 ? `${h}h ${m}m used` : `${m}m used`;
  })();

  const bookingStatus = activeBooking?.status;

  if (!activeBooking && !isLoading) {
    return <BookingsSkeleton />;
  }

  return (
    <View style={styles.root}>
      {/* Background Map Simulation */}
      {/* <ImageBackground
        source={{ uri: MAP_IMAGE }}
        style={StyleSheet.absoluteFillObject}
        imageStyle={{ opacity: 0.8 }}
      /> */}
      <View
        style={{
          ...StyleSheet.absoluteFillObject,
          backgroundColor: "rgba(0,0,0,0.1)",
        }}
      />

      <SafeAreaView style={styles.mapOverlay} edges={["top"]}>
        {/* Header over map */}
        <View style={styles.header}>
          <TouchableOpacity
            style={styles.backBtn}
            onPress={() => {
              if (showDriverDetails) {
                setShowDriverDetails(false);
              } else if (bookingId && activeBookings.length >= 2) {
                // Go back to the list - clear the bookingId param
                router.replace("/(tabs)/live");
              } else {
                router.back();
              }
            }}
          >
            <ChevronLeft color={themeColors.textSecondary} size={24} />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>
            {showDriverDetails ? "Driver Details" : "Live"}
          </Text>
          <TouchableOpacity style={styles.backBtn}>
            <Bell color={themeColors.textSecondary} size={20} />
          </TouchableOpacity>
        </View>

        <View style={styles.bottomCardWrapper}>
          <ScrollView
            showsVerticalScrollIndicator={false}
            bounces={false}
            contentContainerStyle={{ flexGrow: 1 }}
          >
            <View style={styles.bottomCard}>
              <View style={styles.drawerHandle} />

              {!showDriverDetails ? (
                // =============== ACTIVE TRIP VIEW ===============
                <>
                  {/* Route Card */}
                  <View style={styles.routeBox}>
                    <View style={styles.routeRow}>
                      <View
                        style={[styles.dot, { backgroundColor: "#F59E0B" }]}
                      />
                      <View style={{ flex: 1, marginLeft: 16 }}>
                        <Text style={styles.routeSub}>Current location</Text>
                        <Text style={styles.routeVal}>
                          {activeBooking.pickupAddress}
                        </Text>
                      </View>
                    </View>
                    <View style={styles.routeLine} />
                    {activeBooking.viaAddress ? (
                      <>
                        <View style={styles.routeRow}>
                          <View style={[styles.dot, { backgroundColor: "#3B82F6" }]} />
                          <View style={{ flex: 1, marginLeft: 16 }}>
                            <Text style={styles.routeSub}>Then</Text>
                            <Text style={styles.routeVal}>{activeBooking.viaAddress}</Text>
                          </View>
                        </View>
                        <View style={styles.routeLine} />
                      </>
                    ) : null}
                    <View style={styles.routeRow}>
                      <View
                        style={[styles.dot, { backgroundColor: "#EF4444" }]}
                      />
                      <View style={{ flex: 1, marginLeft: 16 }}>
                        <Text style={styles.routeSub}>{activeBooking.viaAddress ? "Back to" : "Destination"}</Text>
                        <Text style={styles.routeVal}>
                          {activeBooking.dropoffAddress}
                        </Text>
                      </View>
                    </View>
                  </View>

                  <FlightStatusCard booking={activeBooking} />

                  {/* Quick Driver Card */}
                  <View style={styles.quickDriverCard}>
                    <View style={styles.qdTop}>
                      <Image
                        source={{
                          uri:
                            activeBooking.driver?.avatarUrl ||
                            "https://ui-avatars.com/api/?name=Driver",
                        }}
                        style={styles.qdAvatar}
                      />
                      <View style={{ flex: 1, marginLeft: 12 }}>
                        <Text style={styles.qdName}>
                          {activeBooking.driver?.name ?? "Assigning driver..."}
                        </Text>
                        {/* The fleet car reserved for this trip is the one that comes. */}
                        {activeBooking.vehicle ? (
                          <>
                            <Text style={styles.qdBio}>
                              {activeBooking.vehicle.color} {activeBooking.vehicle.brand} {activeBooking.vehicle.model}
                            </Text>
                            <Text style={styles.qdBio}>
                              {activeBooking.vehicle.plateNumber
                                ? `Plate: ${activeBooking.vehicle.plateNumber}`
                                : `Fleet car ${activeBooking.vehicle.code}`}
                            </Text>
                          </>
                        ) : (activeBooking.driver as any)?.driverProfile && (
                          <>
                            <Text style={styles.qdBio}>
                              {
                                (activeBooking.driver as any).driverProfile
                                  .vehicleColor
                              }{" "}
                              {
                                (activeBooking.driver as any).driverProfile
                                  .brandModel
                              }
                            </Text>
                            <Text style={styles.qdBio}>
                              Plate:{" "}
                              {
                                (activeBooking.driver as any).driverProfile
                                  .plateNumber
                              }
                            </Text>
                          </>
                        )}
                      </View>
                      <View style={{ alignItems: "flex-end" }}>
                        <TouchableOpacity
                          style={styles.viewDetailsBtn}
                          onPress={() => setShowDriverDetails(true)}
                        >
                          <Text style={styles.viewDetailsText}>
                            View Details
                          </Text>
                        </TouchableOpacity>
                      </View>
                    </View>

                    <View style={styles.qdTimes}>
                      <View style={styles.qdTimeBox}>
                        <Text style={styles.qdTimeLabel}>
                          <ClockCheck
                            color={themeColors.textSecondary}
                            size={10}
                          />{" "}
                          Time used
                        </Text>
                        <Text style={styles.qdTimeVal}>
                          {activeBooking.status === "IN_PROGRESS" ||
                          activeBooking.status === "COMPLETED"
                            ? timeUsedLabel
                            : "-"}
                        </Text>
                      </View>
                      <View style={styles.qdTimeBox}>
                        <Text style={styles.qdTimeLabel}>
                          <ClockFading
                            color={themeColors.textSecondary}
                            size={10}
                          />{" "}
                          Time left
                        </Text>
                        <Text style={styles.qdTimeVal}>
                          {timeResult.type === "not_started"
                            ? "Not yet started"
                            : timeResult.type === "countdown"
                              ? `${timeResult.hoursLeft}h ${timeResult.minutesLeft}m left${timeResult.hasExtension ? " (ext)" : ""}`
                              : timeResult.type === "ended"
                                ? "Trip ended"
                                : getRideTimeLabel(
                                    activeBooking.packageType,
                                    activeBooking.scheduledAt,
                                    timerOptions,
                                  )}
                        </Text>
                      </View>
                    </View>
                  </View>

                  <View style={styles.statusRow}>
                    <Text style={styles.statusLabel}>Status</Text>
                    <Text style={styles.statusVal}>
                      {bookingStatus === "IN_PROGRESS"
                        ? "Trip In Progress"
                        : bookingStatus === "ARRIVED"
                          ? "Driver at pick-up location"
                          : bookingStatus === "ACCEPTED"
                            ? "Driver en route"
                            : "Looking for a driver"}
                    </Text>
                  </View>

                  {isAirportTrip(activeBooking) || isMultiDayTrip(activeBooking) ? (
                    <View style={styles.statusRow}>
                      <Text style={styles.statusLabel}>Service</Text>
                      <Text style={styles.statusVal}>
                        {serviceSummary(activeBooking)}
                      </Text>
                    </View>
                  ) : null}

                  {/* Extend Trip Section */} 
                  {bookingStatus !== "ACCEPTED" && (
                    <View style={styles.extendSection}>
                      <View style={styles.extendHeaderRow}>
                        <Text style={styles.extendTitle}>Extend Trip</Text>
                        <Switch
                          value={extendTrip}
                          onValueChange={setExtendTrip}
                          trackColor={{ true: "#FDE047" }}
                          thumbColor="#FFF"
                        />
                      </View>

                      {extendTrip && (
                        <>
                          <View style={styles.extendPills}>
                            {extensions.map((ext, idx) => {
                              const isSelected = selectedExtension === ext.h;
                              return (
                                <TouchableOpacity
                                  key={idx}
                                  style={[
                                    styles.extPill,
                                    isSelected && styles.extPillSelected,
                                  ]}
                                  onPress={() => {
  if (currentEndAt && !isExtensionAllowed(currentEndAt, ext.hours)) {
    Alert.alert(
      "Extension unavailable",
      `Extending by ${ext.h.replace("-", " ")} would push your trip past 10:00 PM. Please choose a shorter extension.`,
    );
    return;
  }
  setSelectedExtension(ext.h);
}}
                                >
                                  <View
                                    style={{
                                      flexDirection: "row",
                                      alignItems: "center",
                                      marginBottom: 6,
                                    }}
                                  >
                                    <Clock
                                      size={12}
                                      color={isSelected ? "#FFF" : "#6B7280"}
                                      style={{ marginRight: 4 }}
                                    />
                                    <Text
                                      style={[
                                        styles.extHours,
                                        isSelected && { color: "#FFF" },
                                      ]}
                                    >
                                      {ext.h}
                                    </Text>
                                  </View>
                                  <Text
                                    style={[
                                      styles.extPrice,
                                      isSelected && { color: "#FFF" },
                                    ]}
                                  >
                                    {ext.p}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>

                          <TouchableOpacity
                            style={[
                              styles.proceedBtn,
                              (!selectedExtension || isExtending) &&
                                styles.proceedBtnDisabled,
                            ]}
                            onPress={handleExtendTrip}
                            disabled={!selectedExtension || isExtending}
                          >
                            <Text
                              style={[
                                styles.proceedText,
                                !selectedExtension && { color: "#9CA3AF" },
                              ]}
                            >
                              {isExtending
                                ? "Initializing..."
                                : `Proceed to Payment`}
                            </Text>
                          </TouchableOpacity>
                        </>
                      )}
                    </View>
                  )}

                  {/* Airport Upgrade Section */}
                  {bookingStatus !== "ACCEPTED" &&
                    ["3 Hours", "6 Hours", "10 Hours"].includes(
                      activeBooking?.packageType,
                    ) &&
                    activeBooking?.upgrade?.paymentStatus !== "PAID" && (
                      // <TouchableOpacity
                      //   style={styles.upgradeBtn}
                      //   onPress={handleUpgrade}
                      //   disabled={isUpgrading}
                      // >
                      //   <Text style={styles.upgradeBtnText}>
                      //     Upgrade to Airport Ride -{" "}
                      //     {formatPrice(upgradeAmount)}
                      //   </Text>
                      // </TouchableOpacity>
                      <PrimaryButton variant="dark"
                        onPress={() => openUpgradeSheet()}
                        style={styles.upgradeBtn}   
                        title="Upgrade to Airport Ride"
                       />
                    )}

                  {activeBooking?.upgrade?.paymentStatus === "PAID" && (
                    <View style={styles.upgradedBadge}>
                      <Text style={styles.upgradedText}>
                        Upgraded to Airport Ride
                      </Text>
                    </View>
                  )}
                  <TouchableOpacity
                    onPress={() => setShowEndFlow(true)}
                    style={styles.endTripBtn}
                  >
                    <Text style={styles.endTripText}>
                      End Trip{" "}
                      <ArrowRight
                        size={12}
                        color="#fff"
                        style={{ marginLeft: 4 }}
                      />
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.cancelTripBtn}
                    onPress={() => setShowCancelFlow(true)}
                  >
                    <Text style={styles.cancelTripText}>Cancel Booking</Text>
                  </TouchableOpacity>
                </>
              ) : (
                // =============== DRIVER DETAILS VIEW ===============
                <>
                  <Text style={styles.sectionTitle}>Driver's details</Text>
                  {/* Driver Image Avatar */}
                  <View style={styles.driverAvatarContainer}>
                    <Image
                      source={{
                        uri:
                          activeBooking.driver?.avatarUrl ||
                          "https://ui-avatars.com/api/?name=Driver",
                      }}
                      style={styles.driverAvatarProfile}
                    />
                    <Text style={styles.driverName}>
                      {activeBooking.driver?.name ?? "Unknown Driver"}
                    </Text>
                    {/* <View style={styles.driverMetaRow}>
                      <View style={styles.driverMetaPill}>
                        <MapPin size={12} color="#D97706" />
                        <Text style={styles.metaText}>Port Harcourt</Text>
                      </View>
                      <View style={styles.driverMetaPill}>
                        <Text style={styles.langIcon}>A</Text>
                        <Text style={styles.metaText}>English</Text>
                      </View>
                    </View> */}
                  </View>
                  {/* Ratings Segment */}
                  <Text style={[styles.sectionTitle, { marginTop: 10 }]}>
                    Rating overview
                  </Text>
                  <View style={styles.ratingOverview}>
                    <View style={styles.mainScore}>
                      <Text style={styles.ratingNumber}>
                        {ratingStats.averageRating}
                      </Text>

                      {/* Loop your Star component based on rounded averageRating here */}
                      <View style={styles.starsRow}>
                        {[...Array(5)].map((_, i) => (
                          <Star
                            key={i}
                            size={12}
                            color={
                              i < Math.round(ratingStats.averageRating)
                                ? "#FBBF24"
                                : "#D1D5DB"
                            }
                            fill={
                              i < Math.round(ratingStats.averageRating)
                                ? "#FBBF24"
                                : "#D1D5DB"
                            }
                            style={{ marginRight: 2 }}
                          />
                        ))}
                      </View>
                      <Text style={styles.ratingCount}>
                        {ratingStats.totalRatings.toLocaleString()} ratings
                      </Text>
                    </View>

                    <View style={styles.barsContainer}>
                      {[5, 4, 3, 2, 1].map((lvl) => {
                        // Get exact count from breakdown (e.g. how many people rated 5)
                        const countForLevel =
                          ratingStats.breakdown[
                            lvl as keyof typeof ratingStats.breakdown
                          ];

                        // Calculate fraction width for the styled track bar (e.g. 80%)
                        const percentage =
                          ratingStats.totalRatings > 0
                            ? (countForLevel / ratingStats.totalRatings) * 100
                            : 0;

                        return (
                          <View key={lvl} style={styles.barRow}>
                            <Text style={styles.barLevelText}>{lvl}</Text>
                            <Star size={10} color="#111827" fill="#111827" />
                            <View style={styles.progressTrack}>
                              <View
                                style={[
                                  styles.progressFill,
                                  // Apply the calculated % width dynamically to fill the bar
                                  { width: `${percentage}%` },
                                ]}
                              />
                            </View>
                          </View>
                        );
                      })}
                    </View>
                  </View>

                  <TouchableOpacity
                    style={styles.phoneBox}
                    onPress={() => {
                      const phoneNumber = activeBooking.driver?.phone;
                      if (phoneNumber) {
                        Linking.openURL(`tel:${phoneNumber}`);
                      } else {
                        Alert.alert(
                          "No number available",
                          "The driver has not provided a phone number.",
                        );
                      }
                    }}
                  >
                    <View style={styles.phoneIconBox}>
                      <Phone size={14} color="#D97706" />
                    </View>
                    <Text style={styles.phoneNumber}>
                      {activeBooking.driver?.phone || "No phone number"}
                    </Text>
                  </TouchableOpacity>
                  {/* Spacer for bottom actions */}
                  <View style={{ height: 80 }} />
                </>
              )}
            </View>
          </ScrollView>

          {/* Fixed Bottom Action Buttons for Driver Details Only */}
          {showDriverDetails && (
            <View style={styles.actionFooter}>
              <TouchableOpacity
                style={styles.actionBtnWhite}
                onPress={() => {
                  setActiveCallType("audio");
                  setIsOutgoingCall(true);
                  setShowCall(true);
                }}
              >
                <Phone size={16} color="#4B5563" style={{ marginRight: 6 }} />
                <Text style={styles.actionTextDef}>Call</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[
                  styles.actionBtnBlue,
                  !activeBooking?.driver?.id && { opacity: 0.5 },
                ]}
                onPress={() => {
                  if (!activeBooking?.driver?.id) {
                    return;
                  }
                  setShowChat(true);
                  clearUnread();
                }}
                disabled={!activeBooking?.driver?.id}
              >
                <View style={{ position: "relative" }}>
                  <Text
                    style={[
                      styles.actionTextDef,
                      { color: "#000", fontWeight: "bold" },
                    ]}
                  >
                    Message
                  </Text>
                  {unreadCount > 0 && (
                    <View style={styles.unreadBadge}>
                      <Text style={styles.unreadBadgeText}>
                        {unreadCount > 99 ? "99+" : unreadCount}
                      </Text>
                    </View>
                  )}
                </View>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setShowChat(true)}
                style={styles.actionBtnWhite}
              >
                <Text style={styles.actionTextDef}>Chat</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </SafeAreaView>
            <Modal
        visible={showUpgradeSheet}
        transparent
        animationType="slide"
        onRequestClose={() => setShowUpgradeSheet(false)}
      >
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.sheetBackdrop}>
          <View style={[styles.upgradeSheet, { maxHeight: "92%" }]}>
            <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <View style={styles.drawerHandle} />
            <Text style={styles.sectionTitle}>Upgrade to Airport Ride</Text>
            <Text style={styles.sheetSub}>
              Choose a service. Prices shown are for your current{" "}
              {activeBooking?.packageType} ride.
            </Text>

            {quotesLoading ? (
              <ActivityIndicator style={{ marginVertical: 24 }} color={themeColors.text} />
            ) : upgradeOptions.length === 0 ? (
              <Text style={styles.sheetSub}>
                No upgrade options are available for this trip right now.
              </Text>
            ) : (
              upgradeOptions.map((o) => {
                const active = o.airportService === selectedService;
                return (
                  <TouchableOpacity
                    key={o.airportService}
                    activeOpacity={0.85}
                    style={[styles.optionRow, active && styles.optionRowActive]}
                    onPress={() => setSelectedService(o.airportService)}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.optionTitle}>
                        {AIRPORT_SERVICE_LABEL[o.airportService]}
                      </Text>
                      {o.fuelTopUpAmount > 0 && (
                        <Text style={styles.optionNote}>
                          Includes {formatPrice(o.fuelTopUpAmount)} airport fuel
                        </Text>
                      )}
                    </View>
                    <Text style={styles.optionPrice}>{formatPrice(o.upgradeAmount)}</Text>
                  </TouchableOpacity>
                );
              })
            )}

            {selectedService && (
              <>
                <Text style={[styles.optionTitle, { marginTop: 14, marginBottom: 8 }]}>Which airport terminal?</Text>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  {PH_AIRPORTS.map((a) => {
                    const on = upgradeTerminal === a.id;
                    return (
                      <TouchableOpacity
                        key={a.id}
                        activeOpacity={0.85}
                        onPress={() => setUpgradeTerminal(a.id)}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on }}
                        style={[styles.optionRow, { flex: 1, marginBottom: 0 }, on && styles.optionRowActive]}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={styles.optionTitle}>{a.short.replace("PHC ", "")}</Text>
                          <Text style={styles.optionNote}>{a.flights}</Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <Text style={[styles.optionNote, { marginTop: 8 }]}>
                  {selectedService === "AIRPORT_DROPOFF"
                    ? "Your trip will end at the airport."
                    : "Your driver will go via the airport, then on to your destination."}
                </Text>
                <View style={{ marginTop: 12 }}>
                  <FlightLookup
                    value={upgradeFlight}
                    onChange={setUpgradeFlight}
                    date={activeBooking ? localDate(new Date(activeBooking.scheduledAt)) : null}
                    airportService={selectedService}
                    terminalId={upgradeTerminal}
                    onFound={() => {}}
                  />
                </View>
              </>
            )}

            <PrimaryButton
              marginTop
              title={
                isUpgrading
                  ? "Processing..."
                  : !selectedOption
                    ? "Select a service"
                    : !upgradeTerminal
                      ? "Choose the terminal"
                      : `Pay ${formatPrice(selectedOption.upgradeAmount)}`
              }
              onPress={handleUpgrade}
              disabled={!selectedService || !upgradeTerminal || isUpgrading}
            />
            <TouchableOpacity
              style={{ alignItems: "center", paddingVertical: 14 }}
              onPress={() => setShowUpgradeSheet(false)}
            >
              <Text style={{ color: themeColors.textSecondary }}>Cancel</Text>
            </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
      {showEndFlow && (
        <EndTripFlow
          bookingId={activeBooking.id}
          driverName={activeBooking.driver?.name}
          onClose={() => setShowEndFlow(false)}
        />
      )}

      {showCancelFlow && (
        <CancelRideFlow
          booking={activeBooking}
          onClose={() => setShowCancelFlow(false)}
        />
      )}
      {showCall && (
        <CallScreen
          webrtc={webrtc}
          targetUserId={isOutgoingCall ? activeBooking?.driver?.id : undefined}
          callerId={user?.id}
          callerName={user?.name ?? "Passenger"}
          callType={activeCallType}
          bookingId={activeBooking?.id ?? ""}
          remoteName={activeBooking?.driver?.name ?? "Driver"}
          onClose={() => {
            setShowCall(false);
            setIsOutgoingCall(false);
          }}
        />
      )}
      {/* {showChat && activeBooking?.driver?.id && (
        <Modal visible={showChat} animationType="slide">
          <Chat
            bookingId={activeBooking.id}
            currentUserId={user!.id}
            currentUserName={user?.name ?? "Passenger"}
            targetUserId={activeBooking.driver.id}
            targetUserName={activeBooking.driver?.name ?? "Driver"}
            onClose={() => setShowChat(false)}
          />
        </Modal>
      )} */}
      {showChat && activeBooking && (
        <Modal visible={showChat} animationType="slide">
          <Chat
            bookingId={activeBooking.id}
            currentUserId={user!.id}
            currentUserName={user?.name ?? "Passenger"}
            // Use fallback for targetUserId to ensure it's a string, or guard it
            targetUserId={
              activeBooking.driver?.id || (activeBooking as any).driverId || ""
            }
            targetUserName={activeBooking.driver?.name ?? "Driver"}
            onClose={() => setShowChat(false)}
          />
        </Modal>
      )}
    </View>
  );
}

const createStyles = (themeColors: any) =>
  StyleSheet.create({
    root: { flex: 1, backgroundColor: themeColors.background },
    mapOverlay: { flex: 1, justifyContent: "space-between" },
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 20,
      paddingTop: 10,
      paddingBottom: 10,
    },
    backBtn: {
      width: 44,
      height: 44,
      borderRadius: 22,
      backgroundColor: themeColors.card,
      alignItems: "center",
      justifyContent: "center",
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.1,
      shadowRadius: 3,
      elevation: 2,
    },
    headerTitle: {
      fontSize: 18,
      fontWeight: "700",
      color: "#FFF",
      textShadowColor: "rgba(0,0,0,0.5)",
      textShadowOffset: { width: 0, height: 1 },
      textShadowRadius: 4,
    },

    bottomCardWrapper: {
      flex: 0.8,
      backgroundColor: themeColors.card,
      borderTopLeftRadius: 30,
      borderTopRightRadius: 30,
      overflow: "hidden",
    },
    bottomCard: { padding: 24, paddingBottom: 40 },
    drawerHandle: {
      width: 40,
      height: 5,
      backgroundColor: "#E5E7EB",
      borderRadius: 3,
      alignSelf: "center",
      marginBottom: 20,
    },
    sectionTitle: {
      fontSize: 16,
      fontWeight: "700",
      color: themeColors.text,
      marginBottom: 16,
    },

    // --- ACTIVE TRIP STYLES ---
    routeBox: {
      borderWidth: 1,
      borderColor: themeColors.border,
      borderRadius: 16,
      padding: 16,
      marginBottom: 20,
    },
    routeRow: { flexDirection: "row", alignItems: "center" },
    dot: { width: 10, height: 10, borderRadius: 5 },
    routeSub: {
      fontSize: 11,
      color: themeColors.textSecondary,
      marginBottom: 4,
    },
    routeVal: { fontSize: 13, fontWeight: "600", color: themeColors.text },
    routeLine: {
      width: 1,
      height: 24,
      backgroundColor: "#E5E7EB",
      marginLeft: 4,
      marginVertical: 4,
    },

    quickDriverCard: {
      backgroundColor: themeColors.card3,
      borderRadius: 16,
      padding: 16,
      marginBottom: 20,
    },
    qdTop: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: 16,
    },
    qdAvatar: {
      width: 50,
      height: 50,
      borderRadius: 25,
      borderWidth: 2,
      borderColor: "#FFF",
    },
    qdName: {
      fontSize: 16,
      fontWeight: "bold",
      color: "#FFF",
      marginBottom: 4,
    },
    qdBio: { fontSize: 11, color: "#D1D5DB", marginBottom: 2 },
    qdCar: { width: 60, height: 35, borderRadius: 6, marginBottom: 8 },
    viewDetailsBtn: {
      backgroundColor: "#FFF",
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 12,
    },
    viewDetailsText: { fontSize: 10, fontWeight: "700", color: "#111827" },

    qdTimes: {
      flexDirection: "row",
      justifyContent: "space-between",
      borderTopWidth: 1,
      borderTopColor: "rgba(255,255,255,0.2)",
      paddingTop: 16,
    },
    qdTimeBox: { flex: 1 },
    qdTimeLabel: {
      fontSize: 11,
      color: themeColors.textSecondary,
      marginBottom: 4,
      alignItems: "center",
    },
    qdTimeVal: { fontSize: 13, fontWeight: "bold", color: "#FFF" },

    statusRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: 24,
    },
    statusLabel: { fontSize: 13, color: themeColors.textSecondary },
    statusVal: { fontSize: 13, fontWeight: "bold", color: themeColors.text },

    extendSection: {
      borderWidth: 1,
      borderColor: themeColors.border,
      borderRadius: 16,
      padding: 16,
      marginBottom: 20,
    },
    extendHeaderRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: 16,
    },
    extendTitle: { fontSize: 15, fontWeight: "700", color: themeColors.text },
    extendPills: { flexDirection: "row", gap: 10, marginBottom: 16 },
    extPill: {
      flex: 1,
      borderWidth: 1,
      borderColor: themeColors.border,
      borderRadius: 12,
      padding: 12,
    },
    extPillSelected: { backgroundColor: "#3B82F6", borderColor: "#3B82F6" },
    extHours: { fontSize: 11, color: "#3B82F6", fontWeight: "500" },
    extPrice: { fontSize: 14, fontWeight: "800", color: themeColors.text },
    proceedBtn: {
      backgroundColor: "#FDE047",
      paddingVertical: 14,
      borderRadius: 24,
      alignItems: "center",
    },
    proceedBtnDisabled: { backgroundColor: "#F3F4F6" },
    proceedText: { fontSize: 14, fontWeight: "700", color: "#111827" },

    upgradeBtn: {
      backgroundColor: "#0B1B2B",
      paddingVertical: 14,
      borderRadius: 24,
      alignItems: "center",
      marginBottom: 10,
    },
    upgradeBtnText: { color: "#E4C77B", fontWeight: "700", fontSize: 14 },
    upgradedBadge: {
      backgroundColor: "#F0FDF4",
      borderWidth: 1,
      borderColor: "#86EFAC",
      borderRadius: 12,
      padding: 12,
      alignItems: "center",
      marginBottom: 10,
    },
    upgradedText: { color: "#166534", fontWeight: "700", fontSize: 13 },

    endTripBtn: {
      backgroundColor: "#EF4444",
      paddingVertical: 16,
      borderRadius: 24,
      alignItems: "center",
    },
    endTripText: { color: "#FFF", fontWeight: "700", fontSize: 15 },

    // --- DRIVER DETAILS STYLES ---
    driverAvatarContainer: { alignItems: "center", marginBottom: 24 },
    driverAvatarProfile: {
      width: 90,
      height: 90,
      borderRadius: 45,
      borderWidth: 3,
      borderColor: themeColors.border,
      shadowColor: "#000",
      shadowOpacity: 0.1,
      shadowRadius: 10,
      elevation: 4,
      marginBottom: 12,
    },
    driverName: {
      fontSize: 18,
      fontWeight: "800",
      color: themeColors.text,
      marginBottom: 10,
    },

    driverMetaRow: { flexDirection: "row", gap: 10 },
    driverMetaPill: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 12,
      paddingVertical: 6,
      borderRadius: 20,
      borderWidth: 1,
      borderColor: themeColors.border,
    },
    metaText: { fontSize: 12, color: themeColors.textSecondary, marginLeft: 6 },
    langIcon: { fontSize: 10, fontWeight: "bold", color: "#D97706" },

    ratingOverview: {
      flexDirection: "row",
      alignItems: "flex-start",
      justifyContent: "space-between",
      marginBottom: 20,
    },
    mainScore: { flex: 0.4, alignItems: "center" },
    ratingNumber: {
      fontSize: 40,
      fontWeight: "800",
      color: themeColors.text,
      lineHeight: 45,
    },
    starsRow: { flexDirection: "row", marginVertical: 4 },
    ratingCount: { fontSize: 10, color: themeColors.textSecondary },

    barsContainer: { flex: 0.6, paddingLeft: 10 },
    barRow: { flexDirection: "row", alignItems: "center", marginBottom: 6 },
    barLevelText: {
      fontSize: 10,
      color: themeColors.textSecondary,
      width: 8,
      marginRight: 2,
    },
    progressTrack: {
      flex: 1,
      height: 6,
      backgroundColor: themeColors.border,
      borderRadius: 3,
      marginLeft: 6,
    },
    progressFill: { height: 6, backgroundColor: "#FBBF24", borderRadius: 3 },

    phoneBox: {
      flexDirection: "row",
      alignItems: "center",
      borderWidth: 1,
      borderColor: themeColors.border,
      borderRadius: 12,
      padding: 16,
      marginTop: 10,
    },
    phoneIconBox: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: "#FEF3C7",
      alignItems: "center",
      justifyContent: "center",
      marginRight: 12,
    },
    phoneNumber: { fontSize: 15, fontWeight: "700", color: themeColors.text },

    actionFooter: {
      position: "absolute",
      bottom: 0,
      left: 0,
      right: 0,
      backgroundColor: themeColors.card,
      flexDirection: "row",
      paddingHorizontal: 20,
      paddingTop: 16,
      paddingBottom: 40,
      borderTopWidth: 1,
      borderTopColor: themeColors.border,
      gap: 10,
    },
    actionBtnWhite: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "#F9FAFB",
      paddingVertical: 14,
      borderRadius: 24,
      borderWidth: 1,
      borderColor: "#F3F4F6",
    },
    actionBtnBlue: {
      flex: 1.2,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: "#93C5FD",
      paddingVertical: 14,
      borderRadius: 24,
    },
        sheetBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" },
    upgradeSheet: {
      backgroundColor: themeColors.card,
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      padding: 24,
      paddingBottom: 36,
    },
    sheetSub: { fontSize: 13, color: themeColors.textSecondary, marginBottom: 16 },
    optionRow: {
      flexDirection: "row",
      alignItems: "center",
      borderWidth: 1,
      borderColor: themeColors.border,
      borderRadius: 16,
      padding: 16,
      marginBottom: 10,
    },
    optionRowActive: { borderColor: themeColors.gold, backgroundColor: themeColors.cardPrimary },
    optionTitle: { fontSize: 14, fontWeight: "700", color: themeColors.text },
    optionNote: { fontSize: 11, color: themeColors.textSecondary, marginTop: 2 },
    optionPrice: { fontSize: 15, fontWeight: "800", color: themeColors.text },
    actionTextDef: { fontSize: 13, fontWeight: "600", color: "#4B5563" },
    cancelTripBtn: {
      borderWidth: 1,
      borderColor: "#EF4444",
      paddingVertical: 14,
      borderRadius: 24,
      alignItems: "center",
      marginTop: 10,
    },
    cancelTripText: { color: "#EF4444", fontWeight: "600", fontSize: 14 },
    unreadBadge: {
      position: "absolute",
      top: -8,
      right: -12,
      backgroundColor: "#EF4444",
      borderRadius: 10,
      minWidth: 18,
      height: 18,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: 4,
    },
    unreadBadgeText: { color: "#FFF", fontSize: 10, fontWeight: "800" },
  });
