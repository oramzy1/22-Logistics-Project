// Airports for airport schedules. Mirrors Backend/src/lib/airports.ts (kept in
// sync by a unit test). Port Harcourt has one passenger airport, at Omagwa,
// with separate terminals for local and international flights.

export type AirportTerminal = {
  id: string;
  iata: string;
  name: string;
  short: string;
  flights: "Local flights" | "International flights";
  lga: string;
};

export const PH_AIRPORTS: AirportTerminal[] = [
  {
    id: "PHC_DOMESTIC",
    iata: "PHC",
    name: "Port Harcourt International Airport, Omagwa (Domestic terminal)",
    short: "PHC Domestic terminal",
    flights: "Local flights",
    lga: "Ikwerre",
  },
  {
    id: "PHC_INTERNATIONAL",
    iata: "PHC",
    name: "Port Harcourt International Airport, Omagwa (International terminal)",
    short: "PHC International terminal",
    flights: "International flights",
    lga: "Ikwerre",
  },
];

export const findTerminal = (id: string | null | undefined) => PH_AIRPORTS.find((a) => a.id === id) ?? null;
