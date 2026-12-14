"use strict";
// Paystack amounts are integers in kobo. Every charge must be initialised with
// toKobo(), and every "paid" transition must check the amount Paystack actually
// collected with isPaidInFull() before marking anything PAID.
Object.defineProperty(exports, "__esModule", { value: true });
exports.describeShortfall = exports.toKobo = void 0;
exports.isPaidInFull = isPaidInFull;
const toKobo = (naira) => Math.round(naira * 100);
exports.toKobo = toKobo;
/** True when Paystack reports a successful NGN charge of at least the expected amount. */
function isPaidInFull(txn, expectedNaira) {
    if (!txn || txn.status !== "success")
        return false;
    if (txn.currency && txn.currency !== "NGN")
        return false;
    const paid = Number(txn.amount);
    return Number.isFinite(paid) && paid >= (0, exports.toKobo)(expectedNaira);
}
const describeShortfall = (txn, expectedNaira) => { var _a, _b; return `paid ${Number((_a = txn === null || txn === void 0 ? void 0 : txn.amount) !== null && _a !== void 0 ? _a : 0)} ${(_b = txn === null || txn === void 0 ? void 0 : txn.currency) !== null && _b !== void 0 ? _b : "?"} kobo, expected ${(0, exports.toKobo)(expectedNaira)} NGN kobo`; };
exports.describeShortfall = describeShortfall;
