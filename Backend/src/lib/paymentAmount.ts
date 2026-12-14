// Paystack amounts are integers in kobo. Every charge must be initialised with
// toKobo(), and every "paid" transition must check the amount Paystack actually
// collected with isPaidInFull() before marking anything PAID.

export const toKobo = (naira: number) => Math.round(naira * 100);

export type PaystackTxn = { status?: string; amount?: number | string; currency?: string } | null | undefined;

/** True when Paystack reports a successful NGN charge of at least the expected amount. */
export function isPaidInFull(txn: PaystackTxn, expectedNaira: number): boolean {
  if (!txn || txn.status !== "success") return false;
  if (txn.currency && txn.currency !== "NGN") return false;
  const paid = Number(txn.amount);
  return Number.isFinite(paid) && paid >= toKobo(expectedNaira);
}

export const describeShortfall = (txn: PaystackTxn, expectedNaira: number) =>
  `paid ${Number(txn?.amount ?? 0)} ${txn?.currency ?? "?"} kobo, expected ${toKobo(expectedNaira)} NGN kobo`;
