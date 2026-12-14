"use strict";
// Human-readable labels for booking service details.
// Keep in sync with Driver/src/utils/tripLabels.ts, Business-User/src/utils/tripLabels.ts
// and ADMIN/src/lib/tripLabels.ts (separate packages, no shared module).
Object.defineProperty(exports, "__esModule", { value: true });
exports.isMultiDayTrip = exports.isAirportTrip = exports.multiDayTripLabel = exports.airportServiceLabel = exports.MULTI_DAY_LABEL = exports.AIRPORT_SERVICE_LABEL = void 0;
exports.serviceSummary = serviceSummary;
exports.AIRPORT_SERVICE_LABEL = {
    AIRPORT_PICKUP: "Airport Pickup",
    AIRPORT_DROPOFF: "Airport Drop-off",
    AIRPORT_ROUND_TRIP: "Airport Round Trip",
};
exports.MULTI_DAY_LABEL = {
    INTRA_STATE: "Intra-State",
    INTER_STATE: "Inter-State",
};
const airportServiceLabel = (v) => { var _a; return v ? (_a = exports.AIRPORT_SERVICE_LABEL[v]) !== null && _a !== void 0 ? _a : v : ""; };
exports.airportServiceLabel = airportServiceLabel;
const multiDayTripLabel = (v) => { var _a; return v ? (_a = exports.MULTI_DAY_LABEL[v]) !== null && _a !== void 0 ? _a : v : ""; };
exports.multiDayTripLabel = multiDayTripLabel;
const isAirportTrip = (b) => b.packageType === "Airport Schedule" || !!b.airportService;
exports.isAirportTrip = isAirportTrip;
const isMultiDayTrip = (b) => b.packageType === "Multi-day" || !!b.multiDayTripType;
exports.isMultiDayTrip = isMultiDayTrip;
/** One-line summary, e.g. "Airport Round Trip", "Multi-day · Inter-State · 3 Days", "6 Hours". */
function serviceSummary(b) {
    var _a;
    if ((0, exports.isAirportTrip)(b))
        return (0, exports.airportServiceLabel)(b.airportService) || "Airport Schedule";
    if ((0, exports.isMultiDayTrip)(b)) {
        return ["Multi-day", (0, exports.multiDayTripLabel)(b.multiDayTripType), b.duration]
            .filter(Boolean)
            .join(" · ");
    }
    return (_a = b.packageType) !== null && _a !== void 0 ? _a : "Ride";
}
