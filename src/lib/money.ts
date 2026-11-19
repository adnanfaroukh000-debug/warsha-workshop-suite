/**
 * Shared aggregate money cap (piastres) for project totals and signed supplier balances:
 * 9 trillion EGP = 13 whole digits + 2 decimals = 15 significant digits, so EGP Numbers
 * (display and numeric .xlsx cells) keep exact cents. Mirrors the SQL CHECKs/private checks.
 */
export const MAX_AGGREGATE_PIASTRES = 900_000_000_000_000;

/** Exact decimal EGP string ("-12.05") from integer piastres; never goes through p/100 floating point. */
export function piastresToDecimal(piastres: number | bigint): string {
  const v = BigInt(piastres); const neg = v < 0n; const a = neg ? -v : v;
  return `${neg ? "-" : ""}${a / 100n}.${(a % 100n).toString().padStart(2, "0")}`;
}
