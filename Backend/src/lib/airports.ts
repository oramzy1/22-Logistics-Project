// Airports customers can choose for an airport schedule. Port Harcourt has one
// passenger airport (Omagwa, IATA PHC) with separate domestic and international
// terminals. Mirrored in Business-User/src/utils/airports.ts (kept in sync by a
// unit test). The airport is in Ikwerre LGA, Rivers State.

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

export const findTerminal = (id: unknown) =>
  typeof id === "string" ? PH_AIRPORTS.find((a) => a.id === id) ?? null : null;

/** IATA codes of the airports we serve, for matching flights. */
export const SERVED_IATA = [...new Set(PH_AIRPORTS.map((a) => a.iata))];
