/** Digits only, without leading zeros; up to hundreds of billions. */
export const amountDigits = (text: string) => text.replace(/\D/g, "").replace(/^0+/, "").slice(0, 12);

/** "1500000" -> "1,500,000" */
export const groupThousands = (digits: string) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");

const PLACES = [
  "", "", "Tens", "Hundreds",
  "Thousands", "Ten Thousands", "Hundred Thousands",
  "Millions", "Ten Millions", "Hundred Millions",
  "Billions", "Ten Billions", "Hundred Billions",
];

/** What the first digit stands for: "250000" -> "Hundred Thousands". */
export const placeName = (digits: string) => PLACES[digits.length] ?? "";
