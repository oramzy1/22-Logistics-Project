// Opening hours in Nigerian time (WAT, UTC+1, no daylight saving), whatever
// timezone the server runs in. The apps check the same window on the phone.
export const OPERATING_START_HOUR = 7;
export const OPERATING_END_HOUR = 22;
const WAT_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Minutes after midnight, Nigerian time. */
export const watMinutes = (d: Date) => {
  const w = new Date(d.getTime() + WAT_MS);
  return w.getUTCHours() * 60 + w.getUTCMinutes();
};

export const withinOperatingHours = (d: Date) => {
  const m = watMinutes(d);
  return m >= OPERATING_START_HOUR * 60 && m <= OPERATING_END_HOUR * 60;
};

/** Midnight (Nigerian time) of the day `d` falls on, plus `days`, at `hour`:00. */
export const watDayAt = (d: Date, hour: number, days = 0) => {
  const w = new Date(d.getTime() + WAT_MS);
  const midnightUtc = Date.UTC(w.getUTCFullYear(), w.getUTCMonth(), w.getUTCDate()) - WAT_MS;
  return new Date(midnightUtc + days * DAY_MS + hour * 60 * 60 * 1000);
};

/** "25 Dec, 12:00 PM" in Nigerian time. */
export const formatWat = (d: Date) =>
  d.toLocaleString("en-NG", { timeZone: "Africa/Lagos", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
