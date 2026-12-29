// Business-User/app/(tabs)/schedule.tsx

import { Calendar, ChevronRight, Clock, MapPinned, Plane } from "lucide-react-native";
import { useAddOns } from "@/hooks/useAddOns";
import React, { useMemo, useRef, useState, useEffect } from "react";
import {
  Alert,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from "react-native";
import { Text } from "../../components/AppText";
import { LocationInput } from "@/src/ui/LocationInput";
import {
  PH_LGAS,
  STANDARD_SERVICE_LGAS,
  RIVERS_LGAS
} from "@/src/utils/nigeriaLocations";

import { useAuth } from "@/context/AuthContext";
import { useBookings } from "@/context/BookingContext";
import { useSchedule } from "@/context/ScheduleContext";
import { AppHeader } from "@/src/ui/AppHeader";
import { AppSwitch } from "@/src/ui/AppSwitch";
import { AppCheckboxRow } from "@/src/ui/CheckboxRow";
import { DateTimePickerInput } from "@/src/ui/DateTimePicker";
import { DropdownInput } from "@/src/ui/DropdownInput";
import { FormInput } from "@/src/ui/FormInput";
import { InfoBanner } from "@/src/ui/InfoBanner";
import { PrimaryButton } from "@/src/ui/PrimaryButton";
import { PillSegment } from "@/src/ui/SegmentPill";
import { ScheduleSkeleton } from "@/src/ui/skeletons/ScheduleSkeleton";
import { colors, radius, spacing, text } from "@/src/ui/theme";
import {
  AirportService,
  MultiDayTripType,
  combinePickupDateTime,
  calculateDropoffTime,
  formatTime,
  isValidPickupDateTime,
  isWithinOperatingHours,
  getMinimumPickupDateTime,
  OPERATING_START_HOUR,
  OPERATING_END_HOUR,
} from "@/src/utils/timeSlots";
import { useRouter } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useAppTheme } from "@/src/ui/useAppTheme";
import { usePrices, formatPrice } from "@/hooks/usePrices";
import apiClient from "@/api/api";
import { showToast } from "../utils/toast";
import { TimeSlotPicker } from "@/src/ui/TimeSlotPicker";
import { useInterstateRates } from "@/hooks/useInterstateRates";
import { useServiceAreas } from "@/hooks/useServiceAreas";
import { useBusiness } from "@/hooks/useBusiness";
import { scheduledUnder, TripProfile, TripProfilePicker } from "@/src/ui/business/TripProfile";
import { airportServiceLabel } from "@/src/utils/tripLabels";
import { describeMultiDayFuel, resolveFuelQuote, resolveMultiDayFuel, type MultiDayFuelQuote } from "@/src/utils/fuel";
import { FleetPicker, type FleetChoice } from "@/src/ui/fleet/FleetPicker";
import { FleetBusySheet } from "@/src/ui/fleet/FleetBusySheet";
import { SavedTrips } from "@/src/ui/fleet/SavedTrips";
import { FleetService, fleetBusy, type FleetBusy, type FleetSlot } from "@/api/fleet.service";
import { FlightLookup } from "@/src/ui/airport/FlightLookup";
import { localDate, type FlightInfo } from "@/api/flight.service";
import { PH_AIRPORTS, findTerminal } from "@/src/utils/airports";

export type PriceLine = { key: string; label: string; amount: number; detail?: string };
const naira = (n: number) => `₦${Math.round(n).toLocaleString()}`;
const PACKAGE_TYPE: Record<string, string> = {
  "3h": "3 Hours", "6h": "6 Hours", "10h": "10 Hours", multi: "Multi-day", airport: "Airport Schedule",
};

type RidePackage = {
  id: "3h" | "6h" | "10h" | "multi" | "airport";
  title: string;
  price?: string;
};

const AIRPORT_SLUG: Record<AirportService, string> = {
  AIRPORT_PICKUP: "pickup", AIRPORT_DROPOFF: "dropoff", AIRPORT_ROUND_TRIP: "roundtrip",
};
const AIRPORT_LABEL: Record<AirportService, string> = {
  AIRPORT_PICKUP: "AIRPORT PICKUP", AIRPORT_DROPOFF: "AIRPORT DROPOFF", AIRPORT_ROUND_TRIP: "AIRPORT ROUND TRIP",
};

const isAirportStopover = (a: { key: string; label: string }) =>
  /airport.*stop/i.test(a.key) || /airport.*stop/i.test(a.label);


export default function ScheduleTabScreen() {
  const { selectedPackage, setSelectedPackage } = useSchedule();
  const [extrasEnabled, setExtrasEnabled] = useState(true);
  const { prices } = usePrices();
  const interstateRates = useInterstateRates();
  // Places switched off in Admin → Service Areas, with the admin's reason
  // (greyed out; tapping shows why; the server refuses them too).
  const serviceAreas = useServiceAreas();
  const riversBlocked = useMemo(() => {
    const map: Record<string, string> = {};
    const rivers = serviceAreas.areas.find((a) => a.name === "Rivers");
    if (rivers?.blockedReason) RIVERS_LGAS.forEach((l) => { if (!PH_LGAS.includes(l)) map[l] = rivers.blockedReason!; });
    rivers?.lgas.forEach((l) => { if (l.blockedReason && !PH_LGAS.includes(l.name)) map[l.name] = l.blockedReason; });
    return map;
  }, [serviceAreas.areas]);
  const { isBusiness } = useAuth();
  // Staff of a company choose, per trip, whether it is a company or a personal trip.
  const { business, refresh: refreshBusiness } = useBusiness();
  const isMember = !!business && business.role !== "OWNER";
  const [tripProfile, setTripProfile] = useState<TripProfile | null>(null);
  // const [pickupLocation, setPickupLocation] = useState("");
  // const [dropoffLocation, setDropoffLocation] = useState("");
  const [scheduleDateTime, setScheduleDateTime] = useState<Date | null>(null);
  const [pickupDate, setPickupDate] = useState<Date | null>(null);
  const [pickupTime, setPickupTime] = useState<Date | null>(null);
  // const [timeSlot, setTimeSlot] = useState("");
  const [interstateLocation, setInterstateLocation] = useState<{
    label: string;
    price: number;
  } | null>(null);
  // LGA within the inter-state destination (some LGAs can be switched off).
  const [interstateLGA, setInterstateLGA] = useState<string | null>(null);
  // const [extras, setExtras] = useState({
  //   babySeat: false,
  //   extraLuggage: false,
  //   wifi: false,
  //   coldWater: false,
  //   petFriendly: false,
  //   wheelchair: false,
  //   fueling: false,
  //   customExtra: "",
  // });
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pickupStreet, setPickupStreet] = useState("");
  const [pickupLGA, setPickupLGA] = useState("");
  const [dropoffStreet, setDropoffStreet] = useState("");
  const [dropoffLGA, setDropoffLGA] = useState("");
  const [promoCode, setPromoCode] = useState("");
  const [promoResult, setPromoResult] = useState<{
    discountAmount: number;
    finalAmount: number;
    description: string;
  } | null>(null);
  const [promoLoading, setPromoLoading] = useState(false);
  const { addOns: addOnCatalog } = useAddOns();
  const [selectedAddOnKeys, setSelectedAddOnKeys] = useState<string[]>([]);
 const [extras, setExtras] = useState({ fueling: false, customExtra: "" });
  const [airportService, setAirportService] =
  useState<AirportService>("AIRPORT_DROPOFF");

const [multiDayTripType, setMultiDayTripType] =
  useState<MultiDayTripType>("INTRA_STATE");

const [multiDayCount, setMultiDayCount] = useState(1);

// Airport schedules: the terminal, where a round trip starts, whether it ends
// where it started, a separate final drop-off, and the flight.
const [airportTerminal, setAirportTerminal] = useState<string | null>(null);
const [roundTripStart, setRoundTripStart] = useState<"LOCATION" | "AIRPORT">("LOCATION");
const [sameReturn, setSameReturn] = useState(true);
const [returnStreet, setReturnStreet] = useState("");
const [returnLGA, setReturnLGA] = useState("");
const [flightNumber, setFlightNumber] = useState("");
const [flightInfo, setFlightInfo] = useState<FlightInfo | null>(null);
// Asked only for 1-day intra-state multi-day trips; one-way makes fuel mandatory.
const [tripDirection, setTripDirection] = useState<"ONE_WAY" | "ROUND_TRIP" | null>(null);

const [fieldErrors, setFieldErrors] = useState<Record<string, boolean>>({});

  // Fleet: the chosen car (when the admin allows it), and the "no car free" sheet.
  const [fleetChoice, setFleetChoice] = useState<FleetChoice>({});
  const [fleetBusyInfo, setFleetBusyInfo] = useState<FleetBusy | null>(null);
  const [savingTrip, setSavingTrip] = useState(false);
  const [savedTripsKey, setSavedTripsKey] = useState(0);
  const lastPayload = useRef<object | null>(null);

  const isAirportSchedule = selectedPackage === "airport";
  const isMultiSchedule = selectedPackage === "multi";
  const isInterState = isMultiSchedule && multiDayTripType === "INTER_STATE";
  const interstateRatePerDay = interstateLocation
    ? interstateRates.find((r) => r.state === interstateLocation.label)?.pricePerDay ?? interstateLocation.price
    : 0;
  const interstateDays = isMultiSchedule ? multiDayCount : 1;
  const destinationLGAs = serviceAreas.state(interstateLocation?.label)?.lgas ?? [];
const showFreeTextDropoff = !!interstateLocation || isInterState;

  const validatePromo = async () => {
    if (!promoCode.trim()) return;
    setPromoLoading(true);
    try {
      const res = await apiClient.post("/bookings/promo/validate", {
        code: promoCode.toUpperCase(),
        bookingAmount: total,
      });
      setPromoResult(res.data);
      showToast.success("Promo code applied");
    } catch (err: any) {
      setPromoResult(null);
      showToast.error("Invalid promo code", err?.response?.data?.message ?? "Please check the code and try again.");
      console.error("Promo validation error:", err?.response?.data ?? err);
    } finally {
      setPromoLoading(false);
    }
  };

  useEffect(() => {
    console.log(
      "pickupTime changed:",
      pickupTime?.getHours(),
      pickupTime?.getMinutes(),
    );
  }, [pickupTime]);

  useEffect(() => {
  if (!isMultiSchedule) return;
  setInterstateLocation(null);
  setInterstateLGA(null);
  setDropoffStreet("");
  setDropoffLGA("");
}, [multiDayTripType, isMultiSchedule]);

  useEffect(() => {
    setPickupStreet("");
    setPickupLGA("");
    setDropoffStreet("");
    setDropoffLGA("");
    setInterstateLocation(null);
    setInterstateLGA(null);
    // setTimeSlot("");
    setPromoCode("");
    setPromoResult(null);
    setPickupDate(null);
    setPickupTime(null);
   setSelectedAddOnKeys([]);
   setExtras({ fueling: false, customExtra: "" });
   setTripDirection(null);
  }, [selectedPackage]);

  const { createBooking } = useBookings();
  const { colors: themeColors } = useAppTheme();
  const styles = createStyles(themeColors);
  const router = useRouter();
  const PACKAGES = [
    {
      id: "3h" as const,
      title: "3-Hours",
      price: `₦${(prices.price_3_hours ?? 0).toLocaleString()}`,
    },
    {
      id: "6h" as const,
      title: "6-Hours",
      price: `₦${(prices.price_6_hours ?? 0).toLocaleString()}`,
    },
    {
      id: "10h" as const,
      title: "10-Hours",
      price: `₦${(prices.price_10_hours ?? 0).toLocaleString()}`,
    },
    { id: "multi" as const, title: "Multi-day", price: `₦${(prices.price_multiday ?? 0).toLocaleString()}/day` },
    {
      id: "airport" as const,
      title: "Airport Schedule",
      price: `From ₦${Math.min(...Object.values(AIRPORT_SLUG).map((s) => (prices as Record<string, number>)[`price_airport_${s}`] || Infinity)).toLocaleString()}`,
    },
  ];

  const pkg = selectedPackage;

const FUEL_SLUG: Record<string, string> = { "3h": "3_hours", "6h": "6_hours", "10h": "10_hours" };
const priceMap = prices as Record<string, number>;

// Multi-day: 1-day intra-state trips ask for the direction; one-way = fuel required.
const askTripDirection = isMultiSchedule && !isInterState && multiDayCount === 1;
const fuelMandatory = askTripDirection && tripDirection === "ONE_WAY";

const fuelQuote =
  pkg === "airport"
    ? resolveFuelQuote(priceMap, `airport_${AIRPORT_SLUG[airportService]}`)
    : pkg === "multi"
      ? resolveMultiDayFuel(priceMap, {
          pickupLGA,
          dropoffLGA: interstateLocation ? null : dropoffLGA,
          interstateState: interstateLocation?.label,
          days: multiDayCount,
          oneWay: fuelMandatory,
        })
      : FUEL_SLUG[pkg]
        ? resolveFuelQuote(priceMap, FUEL_SLUG[pkg])
        : null;
const fuelPriceForPackage = () => fuelQuote?.amount ?? 0;
// Multi-day fuel needs litres for the chosen places (admin-set); no litres = not offered.
const multiFuelAvailable = pkg === "multi" && !!fuelQuote?.litres;
const fuelSelected = pkg === "multi"
  ? multiFuelAvailable && (fuelMandatory || (extrasEnabled && extras.fueling))
  : isAirportSchedule || (extrasEnabled && extras.fueling);
const fuelApplies = fuelSelected;
const multiFuelPlace = interstateLocation
  ? `the trip to ${interstateLocation.label}`
  : [pickupLGA, dropoffLGA].filter(Boolean).length === 2
    ? `${pickupLGA} → ${dropoffLGA}`
    : "your trip";
const fuelTripName = isAirportSchedule
  ? `an ${airportServiceLabel(airportService) || "airport"} schedule`
  : pkg === "multi"
    ? multiFuelPlace
    : `a ${PACKAGE_TYPE[pkg]?.toLowerCase().replace(" hours", "-hour")} schedule`;
const multiFuel = pkg === "multi" ? (fuelQuote as MultiDayFuelQuote | null) : null;
const fuelDisclaimer = multiFuel
  ? multiFuel.litres
    ? `${fuelMandatory ? "Fuel is required for one-way trips. " : ""}Fuel estimate for ${fuelTripName}: ${describeMultiDayFuel(multiFuel)} = ${naira(multiFuel.amount)}. This covers the drive there and the vehicle's return${multiFuel.dailyLitres > 0 ? `, plus local driving for each day of your hire` : ""}. The litres are fixed; the price per litre follows the current pump price.`
    : ""
  : !fuelQuote
  ? ""
  : fuelQuote.litres
    ? `${fuelMandatory ? "Fuel is required for one-way trips. " : ""}Fuel estimate: approx. ${fuelQuote.litres} litres for ${fuelTripName}, at the prevailing price of ${naira(fuelQuote.pricePerLitre!)}/litre = ${naira(fuelQuote.amount)}. The litres are fixed; the price per litre follows the current pump price.`
    : `Fuel for ${fuelTripName}: ${naira(fuelQuote.amount)}.`;

const formatHourLabel = (hour: number) => {
  const period = hour < 12 ? "AM" : "PM";
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  return `${displayHour}:00 ${period}`;
};

const validatePickupSelection = (
  candidateDate: Date | null,
  candidateTime: Date | null,
) => {
  const combined = combinePickupDateTime(candidateDate, candidateTime);
  if (!combined) return true; // one of the two hasn't been picked yet

  if (!isValidPickupDateTime(combined)) {
    const minAllowed = getMinimumPickupDateTime();
     Alert.alert(
        "Restricted Time Slot",
        `Please select a time after ${formatTime(minAllowed)}. Same-day rides require at least 2 hours' notice.`,
      );
    return false;
  }

  if (!isWithinOperatingHours(combined)) {
     Alert.alert(
        "Restricted Time Slot",
        `Pick-up time must be between ${formatHourLabel(OPERATING_START_HOUR)} and ${formatHourLabel(OPERATING_END_HOUR)}.`,
      );
    return false;
  }

  if (pkg !== "multi") {
    const dropoff = calculateDropoffTime(pkg, combined, multiDayCount);
    if (dropoff && !isWithinOperatingHours(dropoff)) {
      Alert.alert(
        "Restricted Time Slot",
        `This trip would end at ${formatTime(dropoff)}, after ${formatHourLabel(OPERATING_END_HOUR)}. Choose an earlier pick-up time or a shorter package.`,
      );
      return false;
    }
  }

  return true;
};


  // Computed - concatenates into the string the backend already expects, no schema change
  const pickupLocation = [
    pickupStreet.trim(),
    pickupLGA && `${pickupLGA} LGA`,
    "Rivers State",
  ]
    .filter(Boolean)
    .join(", ");

  const dropoffLocation = interstateLocation
    ? [
        dropoffStreet.trim(),
        interstateLGA && `${interstateLGA} LGA`,
        /^FCT/.test(interstateLocation.label) ? interstateLocation.label : `${interstateLocation.label} State`,
      ]
        .filter(Boolean)
        .join(", ")
    : [dropoffStreet.trim(), dropoffLGA && `${dropoffLGA} LGA`, "Rivers State"]
        .filter(Boolean)
        .join(", ");

  // ── Airport schedules: who is picked up where ──
  // Pick-up:     airport → destination (drop-off fields)
  // Drop-off:    pick-up address → airport
  // Round trip from my location: pick-up → airport → back (or a final drop-off)
  // Round trip from the airport: airport → destination (drop-off fields) → back to the airport (or a final drop-off: return fields)
  const terminal = findTerminal(airportTerminal);
  const addressOf = (street: string, lga: string) =>
    [street.trim(), lga && `${lga} LGA`, "Rivers State"].filter(Boolean).join(", ");
  const airportRoute = (() => {
    const airport = terminal?.name ?? "";
    if (airportService === "AIRPORT_PICKUP")
      return {
        needs: { pickup: false, dropoff: true, ret: false },
        labels: { pickup: "pick-up", dropoff: "destination", ret: "final drop-off" },
        pickupAddress: airport, dropoffAddress: addressOf(dropoffStreet, dropoffLGA), viaAddress: undefined as string | undefined,
        pickupLGA: undefined as string | undefined, dropoffLGA: dropoffLGA || undefined,
      };
    if (airportService === "AIRPORT_DROPOFF")
      return {
        needs: { pickup: true, dropoff: false, ret: false },
        labels: { pickup: "pick-up", dropoff: "drop-off", ret: "final drop-off" },
        pickupAddress: addressOf(pickupStreet, pickupLGA), dropoffAddress: airport, viaAddress: undefined,
        pickupLGA: pickupLGA || undefined, dropoffLGA: undefined,
      };
    if (roundTripStart === "LOCATION")
      return {
        needs: { pickup: true, dropoff: !sameReturn, ret: false },
        labels: { pickup: "pick-up", dropoff: "final drop-off", ret: "final drop-off" },
        pickupAddress: addressOf(pickupStreet, pickupLGA),
        dropoffAddress: sameReturn ? addressOf(pickupStreet, pickupLGA) : addressOf(dropoffStreet, dropoffLGA),
        viaAddress: airport,
        pickupLGA: pickupLGA || undefined, dropoffLGA: (sameReturn ? pickupLGA : dropoffLGA) || undefined,
      };
    return {
      needs: { pickup: false, dropoff: true, ret: !sameReturn },
      labels: { pickup: "pick-up", dropoff: "destination", ret: "final drop-off" },
      pickupAddress: airport,
      dropoffAddress: sameReturn ? airport : addressOf(returnStreet, returnLGA),
      viaAddress: addressOf(dropoffStreet, dropoffLGA),
      pickupLGA: dropoffLGA || undefined, dropoffLGA: sameReturn ? undefined : returnLGA || undefined,
    };
  })();

  const handleLGASelect = (which: "pickup" | "dropoff", lga: string | null) => {
    if (which === "pickup") setPickupLGA(lga ?? "");
    else setDropoffLGA(lga ?? "");
  };

  // Location fields for airport schedules (see airportRoute above).
  const renderAirportLocations = () => {
    const lgaOptions = STANDARD_SERVICE_LGAS;
    const pin = <MapPinned size={18} color="#9CA3AF" />;
    const airportPicker = (
      <DropdownInput
        label={airportService === "AIRPORT_DROPOFF" ? "Airport you're headed to" : airportService === "AIRPORT_PICKUP" ? "Airport you're arriving at" : "Airport"}
        placeholder="Select airport (Port Harcourt)"
        value={airportTerminal}
        onSelect={(v: string) => setAirportTerminal(v)}
        options={PH_AIRPORTS.map((a) => ({ label: `${a.short} · ${a.flights}`, value: a.id }))}
      />
    );
    const pickupField = (
      <LocationInput
        label="Pick-up Location"
        placeholder="Enter street / area name"
        leftIcon={pin}
        street={pickupStreet}
        lga={pickupLGA}
        options={lgaOptions}
        onStreetChange={setPickupStreet}
        unavailable={riversBlocked}
        onLGASelect={(lga) => handleLGASelect("pickup", lga)}
      />
    );
    const dropoffField = (label: string) => (
      <LocationInput
        label={label}
        placeholder="Enter street / area name"
        leftIcon={pin}
        street={dropoffStreet}
        lga={dropoffLGA}
        options={lgaOptions}
        onStreetChange={setDropoffStreet}
        unavailable={riversBlocked}
        onLGASelect={(lga) => handleLGASelect("dropoff", lga)}
      />
    );

    if (airportService === "AIRPORT_PICKUP")
      return <>{airportPicker}{dropoffField("Destination")}</>;
    if (airportService === "AIRPORT_DROPOFF")
      return <>{pickupField}{airportPicker}</>;

    return (
      <>
        <DropdownInput
          label="Where does the trip start?"
          placeholder="Select starting point"
          value={roundTripStart}
          onSelect={(v: "LOCATION" | "AIRPORT") => setRoundTripStart(v)}
          options={[
            { label: "From my location (to the airport and back)", value: "LOCATION" },
            { label: "From the airport (to my destination and back)", value: "AIRPORT" },
          ]}
        />
        {roundTripStart === "LOCATION" ? (
          <>
            {pickupField}
            {airportPicker}
            <AppCheckboxRow
              label="Bring me back to my pick-up location"
              price=""
              value={sameReturn}
              onValueChange={setSameReturn}
            />
            {!sameReturn && dropoffField("Final Drop-off Location")}
          </>
        ) : (
          <>
            {airportPicker}
            {dropoffField("Destination")}
            <AppCheckboxRow
              label="Take me back to the airport"
              price=""
              value={sameReturn}
              onValueChange={setSameReturn}
            />
            {!sameReturn && (
              <LocationInput
                label="Final Drop-off Location"
                placeholder="Enter street / area name"
                leftIcon={pin}
                street={returnStreet}
                lga={returnLGA}
                options={lgaOptions}
                onStreetChange={setReturnStreet}
                unavailable={riversBlocked}
                onLGASelect={(lga) => setReturnLGA(lga ?? "")}
              />
            )}
          </>
        )}
      </>
    );
  };

  const visibleAddOns = useMemo(
    () => (isAirportSchedule ? addOnCatalog.filter((a) => !isAirportStopover(a)) : addOnCatalog),
    [addOnCatalog, isAirportSchedule],
  );

    const selectedAddOnsTotal = useMemo(
    () => !extrasEnabled ? 0
      : visibleAddOns.filter((a) => selectedAddOnKeys.includes(a.key)).reduce((s, a) => s + a.price, 0),
    [visibleAddOns, selectedAddOnKeys, extrasEnabled],
  );
  const customExtraUnit = (prices as Record<string, number>).price_custom_extra ?? 2000;

  // Everything the customer will pay for, itemised. The server recomputes the
  // same lines on submit and its figures are shown on the confirmation screen.
  const fuelDetail = fuelQuote?.litres
    ? pkg === "multi"
      ? describeMultiDayFuel(fuelQuote as MultiDayFuelQuote)
      : `Approx. ${fuelQuote.litres} L × ${naira(fuelQuote.pricePerLitre!)}/L`
    : undefined;

  const lineItems = useMemo<PriceLine[]>(() => {
    const p = prices as Record<string, number>;
    const lines: PriceLine[] = [];

    if (pkg === "airport") {
      lines.push({
        key: "base",
        label: `${airportServiceLabel(airportService) || "Airport"} rate`,
        amount: p[`price_airport_${AIRPORT_SLUG[airportService]}`] ?? 0,
      });
    } else if (pkg === "multi") {
      // INTRA-STATE: the multi-day daily rate. INTER-STATE: the destination
      // state's daily rate instead (never both).
      const days = `${multiDayCount} day${multiDayCount > 1 ? "s" : ""}`;
      if (isInterState) {
        lines.push(
          interstateLocation
            ? {
                key: "interstate",
                label: `Multi-day rate: ${interstateLocation.label}`,
                amount: interstateRatePerDay * multiDayCount,
                detail: `${naira(interstateRatePerDay)}/day × ${days}`,
              }
            : { key: "base", label: "Multi-day rate (inter-state)", amount: 0, detail: "Select a destination state" },
        );
      } else {
        const perDay = prices.price_multiday ?? 0;
        lines.push({
          key: "base",
          label: "Multi-day rate",
          amount: perDay * multiDayCount,
          detail: `${naira(perDay)}/day × ${days}`,
        });
      }
    } else {
      const base = pkg === "3h" ? prices.price_3_hours : pkg === "6h" ? prices.price_6_hours : prices.price_10_hours;
      lines.push({ key: "base", label: `${PACKAGE_TYPE[pkg]} rate`, amount: base ?? 0 });
    }

    if (interstateLocation && pkg !== "multi") {
      lines.push({
        key: "interstate",
        label: `Interstate: ${interstateLocation.label}`,
        amount: interstateRatePerDay * interstateDays,
        detail: `${naira(interstateRatePerDay)}/day × ${interstateDays} day${interstateDays > 1 ? "s" : ""}`,
      });
    }

    if (extrasEnabled) {
      visibleAddOns
        .filter((a) => selectedAddOnKeys.includes(a.key))
        .forEach((a) => lines.push({ key: `addon:${a.key}`, label: a.label, amount: a.price }));
    }

    if (fuelSelected) {
      lines.push({
        key: "fuel",
        label: pkg === "airport" ? "Fueling (Included)" : fuelMandatory ? "Fueling (Required: one-way)" : "Fueling (Pre-paid)",
        amount: fuelPriceForPackage(),
        detail: fuelDetail,
      });
    }

    if (extrasEnabled && extras.customExtra.trim()) {
      lines.push({ key: "custom", label: `Other: ${extras.customExtra.trim()}`, amount: customExtraUnit });
    }
    return lines;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    fuelSelected, fuelMandatory, fuelQuote?.amount, fuelDetail,
    extras, extrasEnabled, pkg, isInterState, interstateLocation, interstateRatePerDay, interstateDays,
    pickupLGA, dropoffLGA, prices, airportService, visibleAddOns, selectedAddOnKeys,
    customExtraUnit, multiDayCount,
  ]);

  const total = useMemo(() => lineItems.reduce((sum, l) => sum + l.amount, 0), [lineItems]);

  const selectedTitle = PACKAGES.find((p) => p.id === pkg)?.title ?? "3-Hours";

  // A promo preview is only valid for the total it was checked against.
  useEffect(() => {
    setPromoResult(null);
  }, [total]);

  const effectiveTotal = promoResult ? promoResult.finalAmount : total;
  const totalLabel = `₦${effectiveTotal.toLocaleString()}`;

  const combinedPickup = useMemo(
  () => combinePickupDateTime(pickupDate, pickupTime),
  [pickupDate, pickupTime],
);


const expectedDropoff = useMemo(
  () => calculateDropoffTime(pkg, combinedPickup, multiDayCount),
  [pkg, combinedPickup, multiDayCount],
);

// What the fleet check needs to know about the trip.
const fleetSlot = useMemo<FleetSlot | null>(
  () =>
    combinedPickup
      ? {
          scheduledAt: combinedPickup.toISOString(),
          packageType: PACKAGE_TYPE[pkg],
          multiDayCount: pkg === "multi" ? multiDayCount : undefined,
          expectedDropoffAt: expectedDropoff?.toISOString(),
        }
      : null,
  [combinedPickup, expectedDropoff, pkg, multiDayCount],
);

// Moves the pick-up to a time the server suggested.
const applySuggestedTime = (iso: string) => {
  const d = new Date(iso);
  setPickupDate(new Date(d.getFullYear(), d.getMonth(), d.getDate()));
  setPickupTime(d);
  setFleetBusyInfo(null);
  showToast.success("Pick-up time updated", "Check the details, then tap Schedule Ride.");
};

const saveForLater = async () => {
  if (!lastPayload.current) return;
  setSavingTrip(true);
  try {
    const r = await FleetService.saveTrip(lastPayload.current);
    showToast.success("Trip saved", r.message);
    setFleetBusyInfo(null);
    setSavedTripsKey((k) => k + 1);
  } catch (err: any) {
    showToast.error("Couldn't save", err?.response?.data?.message ?? "Please try again.");
  } finally {
    setSavingTrip(false);
  }
};

// A saved trip booked from the list: straight to payment.
const openSavedBooking = ({ booking, pricing, payment }: any) => {
  router.push({
    pathname: "/screens/confirmation",
    params: {
      bookingId: booking.id,
      packageType: booking.packageType,
      scheduledAt: booking.scheduledAt,
      pickupAddress: booking.pickupAddress,
      dropoffAddress: booking.dropoffAddress,
      totalAmount: String(booking.totalAmount),
      authorizationUrl: payment.authorizationUrl,
      reference: payment.reference,
      addOns: booking.addOns ?? [],
      airportService: booking.airportService ?? undefined,
      multiDayTripType: booking.multiDayTripType ?? undefined,
      timeSlot: booking.duration ?? undefined,
      promoCode: booking.promoCode ?? undefined,
      promoDiscount: pricing?.discountAmount ? String(pricing.discountAmount) : undefined,
      priceItems: pricing?.items ? JSON.stringify(pricing.items) : undefined,
      subtotal: pricing?.subtotal != null ? String(pricing.subtotal) : undefined,
    },
  });
};


const addOnsTotal = useMemo(() => {
  if (!extrasEnabled) return 0;
  const fuel = fuelSelected && !isAirportSchedule ? fuelPriceForPackage() : 0;
  const custom = extras.customExtra.trim().length > 0 ? customExtraUnit : 0;
  return selectedAddOnsTotal + fuel + custom;
}, [extras, extrasEnabled, fuelSelected, isAirportSchedule, fuelQuote?.amount, selectedAddOnsTotal, customExtraUnit]);

const resolvedTimeSlot = useMemo(() => {
  if (pkg === "multi") return `${multiDayCount} Day${multiDayCount > 1 ? "s" : ""}`;
  // Airport schedules follow the flight, so no fixed time slot is shown.
  if (pkg === "airport" || !combinedPickup || !expectedDropoff) return undefined;
  return `${formatTime(combinedPickup)} – ${formatTime(expectedDropoff)}`;
}, [pkg, combinedPickup, expectedDropoff, multiDayCount]);

const handlePickupTimeChange = (time: Date) => {
  if (!validatePickupSelection(pickupDate, time)) return;
  setPickupTime(time);
};

const handlePickupDateChange = (date: Date) => {
  if (!validatePickupSelection(date, pickupTime)) return;
  setPickupDate(date);
};

  // One submission at a time, so a double tap can't create two bookings.
  const submitting = useRef(false);
  const submitOnce = async () => {
    if (submitting.current) return;
    submitting.current = true;
    try {
      await handleSchedule();
    } finally {
      submitting.current = false;
    }
  };

  const handleSchedule = async () => {
    const errors: Record<string, boolean> = {};

    // Airport schedules: one side is the airport, the address fields used depend on the service.
    const needs = isAirportSchedule ? airportRoute.needs : { pickup: true, dropoff: true, ret: false };
    if (isAirportSchedule && !terminal) errors.airportTerminal = true;
    if (needs.pickup && !pickupStreet.trim()) errors.pickupStreet = true;
    if (needs.pickup && !pickupLGA) errors.pickupLGA = true;
    if (needs.dropoff && !dropoffStreet.trim()) errors.dropoffStreet = true;
    if (needs.dropoff && !interstateLocation && !dropoffLGA) errors.dropoffLGA = true;
    if (needs.ret && !returnStreet.trim()) errors.returnStreet = true;
    if (needs.ret && !returnLGA) errors.returnLGA = true;
if (!pickupDate) errors.pickupDate = true;
if (!pickupTime) errors.pickupTime = true;
if (askTripDirection && !tripDirection) errors.tripDirection = true;
// Re-check with the server if the company hasn't loaded yet, so a staff trip is never recorded unasked.
const company = business ?? (isBusiness ? null : await refreshBusiness());
const mustPickProfile = !!company && company.role !== "OWNER";
if (mustPickProfile && !tripProfile) errors.tripProfile = true;

setFieldErrors(errors);

    if (errors.tripProfile)
      return Alert.alert("Missing field", "Please select whether this is a Company Trip or a Personal Trip.");

    if (errors.airportTerminal)
      return Alert.alert("Missing field", "Please choose the airport terminal.");
    const labels = isAirportSchedule ? airportRoute.labels : { pickup: "pick-up", dropoff: "drop-off", ret: "final drop-off" };
    if (errors.pickupStreet)
      return Alert.alert("Missing field", `Please enter your ${labels.pickup} street address.`);
    if (errors.pickupLGA)
      return Alert.alert("Missing field", `Please select your ${labels.pickup} LGA.`);
    if (errors.dropoffStreet)
      return Alert.alert("Missing field", `Please enter your ${labels.dropoff} street address.`);
    if (errors.dropoffLGA)
      return Alert.alert("Missing field", `Please select your ${labels.dropoff} LGA.`);
    if (errors.returnStreet)
      return Alert.alert("Missing field", `Please enter your ${labels.ret} street address.`);
    if (errors.returnLGA)
      return Alert.alert("Missing field", `Please select your ${labels.ret} LGA.`);

    // if (!scheduleDateTime) {
    //   return Alert.alert("Missing field", "Please select a schedule date.");
    // }
    // if ( selectedPackage !== "multi") {
    //   return Alert.alert("Missing Field", "Please select a time slot");
    // }

    if (interstateLocation && destinationLGAs.length > 0 && !interstateLGA)
      return Alert.alert("Missing field", `Please select the LGA in ${interstateLocation.label} you're travelling to.`);

    // A place may have been switched off in Admin while this screen was open.
    const closed: [string, string | null][] = [
      [interstateLocation?.label ?? "", serviceAreas.stateReason(interstateLocation?.label)],
      [interstateLGA ?? "", interstateLocation ? serviceAreas.lgaReason(interstateLocation.label, interstateLGA) : null],
      [pickupLGA, riversBlocked[pickupLGA] ?? null],
      [interstateLocation ? "" : dropoffLGA, interstateLocation ? null : riversBlocked[dropoffLGA] ?? null],
    ];
    const unavailable = closed.find(([place, reason]) => place && reason);
    if (unavailable) {
      return Alert.alert(`${unavailable[0]} is not available yet`, unavailable[1]!);
    }
    if (askTripDirection && !tripDirection) {
      return Alert.alert("Missing field", "Please select a journey type: one-way or round trip.");
    }
    if (!pickupDate) {
      return Alert.alert("Missing field", "Please select a pick-up date.");
    }
    if (!pickupTime) {
      return Alert.alert("Missing field", "Please select a pick-up time.");
    }

   const combinedPickup = new Date(
      pickupDate.getFullYear(),
      pickupDate.getMonth(),
      pickupDate.getDate(),
      pickupTime.getHours(),
      pickupTime.getMinutes(),
    );



if (Object.keys(errors).length > 0) {
  return Alert.alert("Missing field", "Please complete the highlighted fields.");
}

if (!combinedPickup) {
  return Alert.alert("Missing field", "Please select a pick-up date and time.");
}

if (!isValidPickupDateTime(combinedPickup)) {
  return Alert.alert(
    "Pick-up time unavailable",
    "Please choose a pick-up time at least 2 hours from now.",
  );
}

if (!isWithinOperatingHours(combinedPickup)) {
  return Alert.alert(
    "Outside operating hours",
    "Pick-up time must be between 7:00 AM and 10:00 PM.",
  );
}

if (expectedDropoff && pkg !== "multi" && !isWithinOperatingHours(expectedDropoff)) {
  return Alert.alert(
    "Drop-off outside operating hours",
    "Please choose an earlier pick-up time or a shorter ride duration.",
  );
}


    // ✅ No more scheduleDate string check - scheduleDateTime covers it
 

    setIsSubmitting(true);
    try {
      const packageTypeMap: Record<string, string> = {
        "3h": "3 Hours",
        "6h": "6 Hours",
        "10h": "10 Hours",
        multi: "Multi-day",
        airport: "Airport Schedule",
      };

      const addOnsList = [
        ...addOnCatalog.filter((a) => selectedAddOnKeys.includes(a.key)).map((a) => a.label),
        fuelSelected &&
          (isAirportSchedule ? "Fueling (Included)" : fuelMandatory ? "Fueling (Required: one-way)" : "Fueling (Pre-paid)"),
        extrasEnabled && extras.customExtra.trim()
          ? extras.customExtra.trim()
          : null,
      ]
        .filter((v): v is string => !!v && (extrasEnabled || v.startsWith("Fueling")))
        .filter(Boolean) as string[];

      // Airport schedules send the airport side as the terminal name, with no LGA for it.
      const sendPickupLGA = isAirportSchedule ? airportRoute.pickupLGA : pickupLGA || undefined;
      const sendDropoffLGA = isAirportSchedule ? airportRoute.dropoffLGA : interstateLocation ? undefined : dropoffLGA || undefined;
      const payload = {
        pickupAddress: isAirportSchedule ? airportRoute.pickupAddress : pickupLocation.trim(),
        dropoffAddress: isAirportSchedule ? airportRoute.dropoffAddress : dropoffLocation.trim(),
        airportTerminal: isAirportSchedule ? airportTerminal ?? undefined : undefined,
        viaAddress: isAirportSchedule ? airportRoute.viaAddress : undefined,
        flightNumber: isAirportSchedule && flightNumber.trim() ? flightNumber.trim() : undefined,
        flightDate: isAirportSchedule && flightNumber.trim() && pickupDate ? localDate(pickupDate) : undefined,
        pickupLat: 0,
        pickupLng: 0,
        dropoffLat: 0,
        dropoffLng: 0,
        duration:
  selectedPackage === "multi"
    ? `${multiDayCount} Day${multiDayCount > 1 ? "s" : ""}${askTripDirection && tripDirection ? ` · ${tripDirection === "ONE_WAY" ? "One-way" : "Round trip"}` : ""}`
    : expectedDropoff && !isAirportSchedule
      ? `${formatTime(combinedPickup)} - ${formatTime(expectedDropoff)}`
      : undefined,
        pickupDate: pickupDate ? pickupDate.toISOString() : undefined,
        pickupTime: pickupTime ? pickupTime.toISOString() : undefined,
        airportService: isAirportSchedule ? airportService : undefined,
multiDayTripType: isMultiSchedule ? multiDayTripType : undefined,
multiDayCount: isMultiSchedule ? multiDayCount : undefined,
tripDirection: askTripDirection ? tripDirection ?? undefined : undefined,
expectedDropoffAt: expectedDropoff?.toISOString(),
        // Structured locations: the server computes interstate fees from these.
        pickupLGA: sendPickupLGA,
        dropoffLGA: sendDropoffLGA,
        interstateState: interstateLocation?.label,
        interstateLGA: interstateLocation ? interstateLGA ?? undefined : undefined,
        tripProfile: mustPickProfile ? tripProfile ?? undefined : undefined,
        outsidePH:
          !!interstateLocation ||
          (!!sendPickupLGA && !PH_LGAS.includes(sendPickupLGA)) ||
          (!!sendDropoffLGA && !PH_LGAS.includes(sendDropoffLGA)),
        addOns: addOnsList,
        addOnKeys: extrasEnabled ? selectedAddOnKeys : [],
        fueling: fuelSelected && !fuelMandatory && !isAirportSchedule,
        customExtra: extrasEnabled ? extras.customExtra.trim() || undefined : undefined,
        scheduledAt: combinedPickup.toISOString(),
        pickupAt: combinedPickup.toISOString(),
        packageType: packageTypeMap[pkg],
        totalAmount: effectiveTotal,
        promoCode: promoResult ? promoCode.toUpperCase() : undefined,
        notes:
          [
            interstateLocation
              ? `Interstate: ${interstateLocation.label}`
              : null,
            sendPickupLGA && !PH_LGAS.includes(sendPickupLGA)
              ? `Pickup outside PH (${sendPickupLGA} LGA)`
              : null,
            sendDropoffLGA && !PH_LGAS.includes(sendDropoffLGA)
              ? `Dropoff outside PH (${sendDropoffLGA} LGA)`
              : null,
          ]
            .filter(Boolean)
            .join(" | ") || undefined,
        vehicleId: fleetChoice.vehicleId,
        vehicleSpec: fleetChoice.spec,
      };

      lastPayload.current = payload;
      const { payment, booking, pricing } = await createBooking(payload);

      const fuelAmountValue = fuelSelected ? fuelPriceForPackage() : 0;


      router.push({
        pathname: "/screens/confirmation",
        params: {
          bookingId: booking.id,
          packageType: booking.packageType,
          scheduledAt: combinedPickup.toISOString(),
          pickupAddress: booking.pickupAddress,
          dropoffAddress: booking.dropoffAddress,
          totalAmount: String(booking.totalAmount),
          authorizationUrl: payment.authorizationUrl,
          reference: payment.reference,
          addOns: addOnsList,
                  airportService: isAirportSchedule ? airportService : undefined,
multiDayTripType: isMultiSchedule ? multiDayTripType : undefined,
multiDayCount: isMultiSchedule ? multiDayCount : undefined,
          addOnsTotal: addOnsTotal > 0 ? String(addOnsTotal) : undefined,
          timeSlot: resolvedTimeSlot,
          flightNumber: isAirportSchedule && flightNumber.trim() ? (flightInfo?.number ?? flightNumber.trim()) : undefined,
          viaAddress: isAirportSchedule ? airportRoute.viaAddress : undefined,
          fuelIncluded: isAirportSchedule ? "true" : undefined,
          promoCode: promoResult ? promoCode.toUpperCase() : undefined,
          promoDiscount:
            pricing?.discountAmount
              ? String(pricing.discountAmount)
              : promoResult
                ? String(promoResult.discountAmount)
                : undefined,
         // Server-computed line items (fallback: the on-screen estimate).
         priceItems: JSON.stringify(pricing?.items ?? lineItems),
         subtotal: String(pricing?.subtotal ?? total),
         scheduledUnder: mustPickProfile && tripProfile ? scheduledUnder(tripProfile, company?.companyName) : undefined,
          fuelAmount: fuelAmountValue > 0 ? String(fuelAmountValue) : undefined,
          pickupDate: pickupDate
            ? pickupDate.toISOString().split("T")[0]
            : undefined,

          pickupTime: pickupTime
            ? pickupTime.toTimeString().split(" ")[0]
            : undefined,
          duration:
            selectedPackage === "multi" ? "Multi-Day" : undefined,
        },
      });
      setTripProfile(null); // ask again for the next trip
      setFleetChoice({});
    } catch (err: any) {
      // No car free for this time: offer the earliest free time or saving the trip.
      const full = fleetBusy(err);
      if (full) return setFleetBusyInfo(full);
      console.error(
        "Booking error:",
        JSON.stringify(err?.response?.data ?? err?.message ?? err),
      );
      const message =
        err?.response?.data?.message ??
        err?.response?.data?.error ??
        err?.message ??
        "Something went wrong. Please try again.";
      Alert.alert("Booking failed", message);
    } finally {
      setIsSubmitting(false);
    }
  };


  // if (isSubmitting) return <ScheduleSkeleton />;

  return (
    <SafeAreaView edges={["top"]} style={styles.root}>
      <AppHeader title="Schedule ride" />

      <View style={styles.sheet}>
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.h1}>
            {isAirportSchedule ? "Airport Schedule" : "Schedule Your Ride"}
          </Text>
          <SavedTrips onBooked={openSavedBooking} refreshKey={savedTripsKey} />
          {isMember && (
            <>
              <Text style={styles.h2}>Who is this trip for?</Text>
              <TripProfilePicker
                value={tripProfile}
                onChange={setTripProfile}
                companyName={business!.companyName}
                error={fieldErrors.tripProfile && !tripProfile}
              />
            </>
          )}
          {/* <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.packRow}
          >
            {PACKAGES.map((p) => (
              <PillSegment
                key={p.id}
                active={p.id === pkg}
                title={p.title}
                subtitle={p.price}
                onPress={() => setSelectedPackage(p.id)}
              />
            ))}
          </ScrollView> */}
<View style={styles.packageGrid}>
  {PACKAGES.map((p) => {
    const Icon =
      p.id === "airport" ? Plane : p.id === "multi" ? Calendar : Clock;
    const active = p.id === pkg;
    return (
      <TouchableOpacity
        key={p.id}
        style={[styles.packageCard, active && styles.packageCardActive]}
        activeOpacity={0.85}
        onPress={() => setSelectedPackage(p.id)}
      >
        <View
          style={[
            styles.packageIconWrap,
            active && styles.packageIconWrapActive,
          ]}
        >
          <Icon
            size={16}
            color={active ? "#3E2723" : themeColors.textSecondary}
          />
        </View>
        <Text
          style={[
            styles.packageCardTitle,
            active && styles.packageCardTitleActive,
          ]}
        >
          {p.title}
        </Text>
        <Text
          style={[
            styles.packageCardPrice,
            !p.price && styles.packageCardPriceMuted,
          ]}
        >
          {p.price ?? "Custom quote"}
        </Text>
      </TouchableOpacity>
    );
  })}
</View>
          {!isAirportSchedule &&
            <Text style={styles.h2}>Trip Details ({selectedTitle})</Text>}
            {isAirportSchedule && (
  <>
    <Text style={styles.h2}>Airport Service</Text>
    <DropdownInput
      label="Airport Service"
      placeholder="Select airport service"
      value={airportService}
      onSelect={setAirportService}
       options={(Object.keys(AIRPORT_SLUG) as AirportService[]).map((svc) => ({
        label: `${AIRPORT_LABEL[svc]} - ₦${((prices as Record<string, number>)[`price_airport_${AIRPORT_SLUG[svc]}`] ?? 0).toLocaleString()}`,
        value: svc,
      }))}
    />

    {/* <InfoBanner
      variant="info"
      text="Fueling is automatically included for airport schedules."
    /> */}
  </>
)}
{isMultiSchedule && (
  <>
    <Text style={styles.h2}>Multi-Day Trip Type</Text>
    <DropdownInput
      label="Trip Type"
      placeholder="Select trip type"
      value={multiDayTripType}
      onSelect={setMultiDayTripType}
      options={[
        { label: "INTRA-STATE", value: "INTRA_STATE" },
        { label: "INTER-STATE", value: "INTER_STATE" },
      ]}
    />

    <DropdownInput
      label="Scheduled Duration"
      placeholder="Select number of days"
      value={`${multiDayCount} Day${multiDayCount > 1 ? "s" : ""}`}
      onSelect={(value: string) => setMultiDayCount(parseInt(value, 10))}
      options={["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14"]}
    />

    {askTripDirection && (
      <>
        <DropdownInput
          label="Journey Type"
          placeholder="Select one-way or round trip"
          value={tripDirection}
          onSelect={setTripDirection}
          options={[
            { label: "ONE-WAY (drop-off only)", value: "ONE_WAY" },
            { label: "ROUND TRIP", value: "ROUND_TRIP" },
          ]}
        />
        {fieldErrors.tripDirection && !tripDirection ? (
          <Text style={{ color: "#dc2626", fontSize: 12, marginTop: -12, marginBottom: 12 }}>
            Please select a journey type.
          </Text>
        ) : null}
      </>
    )}
  </>
)}
          {isInterState && (
            <>
              <DropdownInput
                label="Select Interstate Location (outside Rivers State)"
                placeholder="Choose your destination"
                value={interstateLocation?.label ?? null}
                onSelect={(state: string | null) => {
                  const rate = interstateRates.find((r) => r.state === state);
                  setInterstateLocation(rate ? { label: rate.state, price: rate.pricePerDay } : null);
                  setInterstateLGA(null);
                }}
                options={interstateRates.map((r) => {
                  const reason = serviceAreas.stateReason(r.state);
                  return reason
                    ? {
                        label: r.state,
                        value: r.state,
                        disabled: true,
                        disabledNote: "Not available yet",
                        disabledTitle: `${r.state} is not available yet`,
                        disabledReason: reason,
                      }
                    : { label: `${r.state} — ${naira(r.pricePerDay)}/day`, value: r.state };
                })}
              />
              {interstateLocation && destinationLGAs.length > 0 && (
                <DropdownInput
                  label={`Destination LGA (${interstateLocation.label})`}
                  placeholder="Select the LGA you're travelling to"
                  value={interstateLGA}
                  onSelect={(lga: string | null) => setInterstateLGA(lga)}
                  options={destinationLGAs.map((l) =>
                    l.blockedReason
                      ? {
                          label: l.name,
                          value: l.name,
                          disabled: true,
                          disabledNote: "Not available yet",
                          disabledTitle: `${l.name} is not available yet`,
                          disabledReason: l.blockedReason,
                        }
                      : { label: l.name, value: l.name },
                  )}
                />
              )}
              <InfoBanner
                variant="info"
                text={
                  interstateLocation
                    ? `Inter-state trips to ${interstateLocation.label} are charged ${naira(interstateRatePerDay)} per day: ${naira(interstateRatePerDay)} × ${interstateDays} day${interstateDays > 1 ? "s" : ""} = ${naira(interstateRatePerDay * interstateDays)}.`
                    : "Inter-state trips are charged per day at the destination state's rate, shown next to each state in the list."
                }
              />
            </>
          )}
          {/* <DateTimePickerInput
            label="Select Schedule Date & Time"
            value={scheduleDateTime}
            onChange={setScheduleDateTime}
            mode="date"
            placeholder="Select Date"
            minimumDate={new Date()}
            icon={<Calendar size={18} color="#9CA3AF" />}
          /> */}
          {/* <DropdownInput
            label={
              pkg === "multi"
                ? "Time slot (10+ hours)"
                : `Time slot (8:00 AM – 10:00 PM)`
            }
            placeholder="Select Your Ride Time"
            value={timeSlot}
            onSelect={(val: any) => {
              console.log("SELECTED SLOT:", val);
              setTimeSlot(val);
            }}
            options={generateTimeSlots(pkg)}
          /> */}
          <DateTimePickerInput
            label={`${isAirportSchedule ? "Airport " : ""}Pick-up Date`}
            value={pickupDate}
            onChange={handlePickupDateChange}
            mode="date"
            placeholder="Select Date"
            minimumDate={new Date()}
            icon={<Calendar size={18} color="#9CA3AF" />}
          />
          <DateTimePickerInput
            label={`${isAirportSchedule ? "Airport " : ""}Pick-up Time`}
            value={pickupTime}
            onChange={handlePickupTimeChange}
            mode="time"
            placeholder="Select Time"
            icon={<Clock size={18} color="#9CA3AF" />}
          />
          {/* Fixed-hour rides show their time slot; airport schedules follow the flight instead. */}
          {combinedPickup && expectedDropoff && pkg !== "multi" && !isAirportSchedule && (
            <InfoBanner
              variant="info"
              text={`Time Slot: ${formatTime(combinedPickup)} – ${formatTime(expectedDropoff)}`}
            />
          )}
          {isAirportSchedule && (
            <FlightLookup
              value={flightNumber}
              onChange={setFlightNumber}
              date={pickupDate ? localDate(pickupDate) : null}
              airportService={airportService}
              terminalId={airportTerminal}
              onFound={setFlightInfo}
              onUseTime={applySuggestedTime}
            />
          )}
          <FleetPicker slot={fleetSlot} value={fleetChoice} onChange={setFleetChoice} onUseTime={applySuggestedTime} />
          {/* <FormInput
            label={`${isAirportSchedule ? "Airport" : ""} Pick-up Location`}
            placeholder="Input your pick up location"
            value={pickupLocation}
            onChangeText={setPickupLocation}
            leftIcon={<MapPinned size={18} color="#9CA3AF" />}
          />
          <FormInput
            label={`${isAirportSchedule ? "Airport" : ""} Drop-off Location`}
            placeholder="Input your drop off location"
            value={dropoffLocation}
            onChangeText={setDropoffLocation}
            leftIcon={<MapPinned size={18} color="#9CA3AF" />}
          /> */}

          {/* Pickup - always Rivers State LGA */}
          {/* <LocationInput
            label={`${isAirportSchedule ? "Airport " : ""}Pick-up Location`}
            placeholder="Enter street / area name"
            leftIcon={<MapPinned size={18} color="#9CA3AF" />}
            street={pickupStreet}
            lga={pickupLGA}
            onStreetChange={setPickupStreet}
  onLGASelect={(lga) => handleLGASelect("pickup", lga)}
          /> */}

          {isAirportSchedule ? (
            renderAirportLocations()
          ) : (
            <>
          <LocationInput
  label="Pick-up Location"
  placeholder="Enter street / area name"
  leftIcon={<MapPinned size={18} color="#9CA3AF" />}
  street={pickupStreet}
  lga={pickupLGA}
  options={isMultiSchedule ? RIVERS_LGAS : STANDARD_SERVICE_LGAS}
  onStreetChange={setPickupStreet}
  unavailable={riversBlocked}
  onLGASelect={(lga) => handleLGASelect("pickup", lga)}
/>

          {/* Dropoff - LGA picker only when staying within Rivers State */}
          {showFreeTextDropoff ? (
            <FormInput
              label={`${isAirportSchedule ? "Airport " : ""}Drop-off Location`}
               placeholder={
      interstateLocation
        ? `Enter address in ${interstateLocation.label}`
        : "Select an interstate location above first"
    }
              value={dropoffStreet}
              onChangeText={setDropoffStreet}
              leftIcon={<MapPinned size={18} color="#9CA3AF" />} 
              editable={!isInterState || !!interstateLocation}
            />
          ) : (
           <LocationInput
  label="Drop-off Location"
  placeholder="Enter street / area name"
  leftIcon={<MapPinned size={18} color="#9CA3AF" />}
  street={dropoffStreet}
  lga={dropoffLGA}
  options={isMultiSchedule ? RIVERS_LGAS : STANDARD_SERVICE_LGAS}
  onStreetChange={setDropoffStreet}
  unavailable={riversBlocked}
  onLGASelect={(lga) => handleLGASelect("dropoff", lga)}
/>
          )}
            </>
          )}
          {fuelMandatory && (
            <>
              <View style={styles.includedFuelRow}>
                <Text style={styles.includedFuelText}>Fueling (required for one-way)</Text>
                <Text style={styles.includedFuelValue}>
                  {multiFuelAvailable ? naira(fuelPriceForPackage()) : pickupLGA && dropoffLGA ? "Not priced yet" : "Select pick-up & drop-off"}
                </Text>
              </View>
              {multiFuelAvailable && fuelDisclaimer ? <InfoBanner variant="info" text={fuelDisclaimer} /> : null}
            </>
          )}
          {!fuelApplies && (
            <InfoBanner
              variant="warning"
              text="Please note that customers are responsible for fueling the vehicle throughout the scheduled trip."
            />
          )}
          <View style={styles.rowBetween}>
            <Text style={styles.h2}>Add Extras to Your Ride</Text>
            <AppSwitch value={extrasEnabled} onValueChange={setExtrasEnabled} />
          </View>
         {extrasEnabled && (
           <View style={styles.extrasWrap}>
           {visibleAddOns.map((a) => (
  <AppCheckboxRow
    key={a.key}
    label={a.label}
    price={`(₦${a.price.toLocaleString()})`}
    value={selectedAddOnKeys.includes(a.key)}
    onValueChange={(v) =>
      setSelectedAddOnKeys((s) => (v ? [...s, a.key] : s.filter((k) => k !== a.key)))
    }
    disabled={!extrasEnabled}
  />
))}
{pkg !== "multi" && !isAirportSchedule && (
  <>
    <AppCheckboxRow
      label="Fueling (Pre-paid)"
      price={`(₦${fuelPriceForPackage().toLocaleString()})`}
      value={extras.fueling}
      onValueChange={(v) => setExtras((s) => ({ ...s, fueling: v }))}
      disabled={!extrasEnabled}
    />
    {extrasEnabled && extras.fueling && (
      <InfoBanner
        variant="warning"
        text="Please note that fuel payments do not carry over when a ride is upgraded to an airport schedule. A separate fuel payment may be required."
      />
    )}
  </>
)}
{pkg === "multi" && !fuelMandatory && (
  <AppCheckboxRow
    label="Fueling (Pre-paid)"
    price={multiFuelAvailable ? `(${naira(fuelPriceForPackage())})` : interstateLocation || (pickupLGA && dropoffLGA) ? "(not available for this route)" : "(select your locations)"}
    value={multiFuelAvailable && extras.fueling}
    onValueChange={(v) => setExtras((s) => ({ ...s, fueling: v }))}
    disabled={!extrasEnabled || !multiFuelAvailable}
  />
)}
{fuelApplies && !fuelMandatory && fuelDisclaimer ? (
  <InfoBanner variant="info" text={fuelDisclaimer} />
) : null}
{isAirportSchedule && (
  <View style={styles.includedFuelRow}>
    <Text style={styles.includedFuelText}>Fueling</Text>
    <Text style={styles.includedFuelValue}>
      Included (₦{fuelPriceForPackage().toLocaleString()})
    </Text>
  </View>
)}
            {/* Custom extra */}
            <View style={styles.customExtraRow}>
              <Text
                style={[
                  styles.customExtraLabel,
                  !extrasEnabled && styles.customExtraDisabled,
                ]}
              >
                Other ({naira(customExtraUnit)})
              </Text>
              <FormInput
                placeholder="Describe your extra…"
                value={extras.customExtra}
                onChangeText={(t) =>
                  setExtras((s) => ({ ...s, customExtra: t.slice(0, 15) }))
                }
                editable={extrasEnabled}
                style={[
                  styles.customExtraInput,
                  !extrasEnabled && { opacity: 0.4 },
                ]}
              />
              {extras.customExtra.length > 0 && (
                <Text style={styles.customExtraCount}>
                  {extras.customExtra.length}/15
                </Text>
              )}
            </View>
          </View>
         )}
          <Text style={styles.h2}>Promo Code</Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <FormInput
              style={{ flex: 1 }}
              placeholder="Enter promo code"
              value={promoCode}
              autoCapitalize="characters"
              onChangeText={(t) => {
                setPromoCode(t.toUpperCase());
                setPromoResult(null);
              }}
            />
            <PrimaryButton
              title={promoLoading ? "..." : "Apply"}
              onPress={validatePromo}
              style={{ width: 80 }}
              disabled={promoLoading}
            />
          </View>
          {promoResult && (
            <Text style={{ color: "#16a34a", fontSize: 12, marginTop: 4 }}>
              ✓ {promoResult.description} - saving ₦
              {promoResult.discountAmount.toLocaleString()}
            </Text>
          )}
          <Text style={styles.h2}>Price Breakdown</Text>
          <View style={styles.breakdownCard}>
            {lineItems.map((l) => (
              <View key={l.key} style={styles.breakdownRow}>
                <View style={{ flex: 1, paddingRight: 12 }}>
                  <Text style={styles.breakdownLabel}>{l.label}</Text>
                  {l.detail ? <Text style={styles.breakdownDetail}>{l.detail}</Text> : null}
                </View>
                <Text style={styles.breakdownValue}>{naira(l.amount)}</Text>
              </View>
            ))}
            <View style={[styles.breakdownRow, !promoResult && styles.breakdownRowLast]}>
              <Text style={[styles.breakdownLabel, styles.breakdownStrong]}>Subtotal</Text>
              <Text style={[styles.breakdownValue, styles.breakdownStrong]}>{naira(total)}</Text>
            </View>
            {promoResult ? (
              <View style={[styles.breakdownRow, styles.breakdownRowLast]}>
                <Text style={styles.breakdownLabel}>Promo ({promoCode})</Text>
                <Text style={[styles.breakdownValue, { color: "#16a34a" }]}>-{naira(promoResult.discountAmount)}</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.h2}>Total Amount</Text>
          <View style={styles.totalBox}>
            <Text style={styles.totalText}>{totalLabel}</Text>
          </View>
          {/* <InfoBanner
            variant="warning"
            text="Note: Rides arrive 2 hours after your scheduled time. For example, if you book 8 AM, your ride will arrive at 10 AM."
          /> */}
          <PrimaryButton
            title={isSubmitting ? "Scheduling..." : "Schedule Ride"}
            onPress={submitOnce}
            marginTop
            disabled={isSubmitting}
          />
          <TouchableOpacity style={{ height: 12 }} activeOpacity={1} />
        </ScrollView>
      </View>
      <FleetBusySheet
        info={fleetBusyInfo}
        saving={savingTrip}
        onUseTime={applySuggestedTime}
        onSave={saveForLater}
        onClose={() => setFleetBusyInfo(null)}
      />
    </SafeAreaView>
  );
}

const createStyles = (themeColors: any) =>
  StyleSheet.create({
    root: {
      flex: 1,
      backgroundColor: themeColors.navy,
    },
    sheet: {
      flex: 1,
      backgroundColor: themeColors.background,
      borderTopLeftRadius: 28,
      borderTopRightRadius: 28,
      overflow: "hidden",
    },
    content: {
      padding: spacing.lg,
      paddingBottom: 32,
    },
    h1: {
      ...text.h1,
      color: themeColors.text,
    },
    h2: {
      ...text.h2,
      marginTop: spacing.lg,
      marginBottom: spacing.sm,
      color: themeColors.text,
    },
    packRow: {
      paddingVertical: spacing.md,
      gap: spacing.md,
    },
    label: {
      ...text.label,
      marginBottom: 8,
      color: themeColors.textSecondary,
    },
    input: {
      height: 52,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 14,
      fontSize: 14,
      color: colors.text,
      backgroundColor: themeColors.background,
    },
    verticalPackages: {
  gap: 10,
  marginVertical: spacing.md,
},
packageRow: {
  minHeight: 72,
  borderRadius: radius.lg,
  borderWidth: 1,
  borderColor: themeColors.border,
  backgroundColor: themeColors.card,
  padding: spacing.md,
  flexDirection: "row",
  alignItems: "center",
  justifyContent: "space-between",
},
packageRowActive: {
  borderColor: themeColors.gold,
  backgroundColor: themeColors.cardPrimary,
},
packageTitle: {
  fontSize: 15,
  fontWeight: "700",
  color: themeColors.text,
},
packagePrice: {
  marginTop: 4,
  color: themeColors.textSecondary,
},
    rowBetween: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginTop: spacing.lg,
    },
    extrasWrap: {
      borderWidth: 1,
      borderColor: themeColors.border,
      borderRadius: radius.lg,
      padding: 10,
      marginTop: spacing.sm,
    },
    customExtraRow: {
      marginTop: spacing.sm,
      paddingTop: spacing.sm,
      borderTopWidth: 1,
      borderTopColor: themeColors.border,
    },
    customExtraLabel: {
      fontSize: 13,
      fontWeight: "600",
      color: themeColors.text,
      marginBottom: 6,
    },
    customExtraDisabled: {
      opacity: 0.4,
    },
    customExtraInput: {
      marginBottom: 0,
    },
    customExtraCount: {
      fontSize: 11,
      color: themeColors.textSecondary,
      textAlign: "right",
      marginTop: 2,
    },
    includedFuelRow: {
  flexDirection: "row",
  justifyContent: "space-between",
  paddingVertical: 10,
  paddingHorizontal: 4,
},
includedFuelText: { fontSize: 13, color: themeColors.text, fontWeight: "600" },
includedFuelValue: { fontSize: 13, color: themeColors.textSecondary },
    breakdownCard: {
      borderRadius: radius.lg,
      borderWidth: 1,
      borderColor: themeColors.border,
      backgroundColor: themeColors.background,
      paddingHorizontal: spacing.md,
      paddingVertical: 4,
    },
    breakdownRow: {
      flexDirection: "row",
      justifyContent: "space-between",
      alignItems: "flex-start",
      paddingVertical: 10,
      borderBottomWidth: 1,
      borderBottomColor: themeColors.border,
    },
    breakdownRowLast: { borderBottomWidth: 0 },
    breakdownLabel: { fontSize: 13, color: themeColors.textSecondary },
    breakdownDetail: { fontSize: 11, color: themeColors.textSecondary, marginTop: 2, opacity: 0.8 },
    breakdownValue: { fontSize: 13, fontWeight: "500", color: themeColors.text },
    breakdownStrong: { fontWeight: "700", color: themeColors.text },
    totalBox: {
      height: 56,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: themeColors.border,
      justifyContent: "center",
      paddingHorizontal: 14,
      backgroundColor: themeColors.background,
    },
    totalText: {
      fontSize: 16,
      fontWeight: "700",
      color: themeColors.text,
    },
    packageGrid: {
  flexDirection: "row",
  flexWrap: "wrap",
  gap: 10,
  marginVertical: spacing.md,
},
packageCard: {
  width: "48%",
  minHeight: 88,
  borderRadius: radius.lg,
  borderWidth: 1,
  borderColor: themeColors.border,
  backgroundColor: themeColors.card,
  padding: spacing.sm,
  justifyContent: "space-between",
},
packageCardActive: {
  borderColor: themeColors.gold,
  backgroundColor: themeColors.cardPrimary,
},
packageIconWrap: {
  width: 28,
  height: 28,
  borderRadius: 8,
  alignItems: "center",
  justifyContent: "center",
  backgroundColor: themeColors.cardSecondary,
  marginBottom: 8,
},
packageIconWrapActive: {
  backgroundColor: themeColors.gold,
},
packageCardTitle: {
  fontSize: 14,
  fontWeight: "700",
  color: themeColors.text,
},
packageCardTitleActive: {
  color: themeColors.text,
},
packageCardPrice: {
  marginTop: 2,
  fontSize: 12,
  color: themeColors.textSecondary,
},
packageCardPriceMuted: {
  fontStyle: "italic",
},
  });
