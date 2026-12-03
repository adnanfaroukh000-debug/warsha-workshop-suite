/**
 * Shared aggregate money cap (piastres) for project totals and signed supplier balances:
 * 9 trillion EGP = 13 whole digits + 2 decimals = 15 significant digits, so EGP Numbers
 * (display and numeric .xlsx cells) keep exact cents. Mirrors the SQL CHECKs/private checks.
 */
export const MAX_AGGREGATE_PIASTRES = 900_000_000_000_000;

export function parseCashCount(value: string): number | null {
  const raw = value
    .trim()
    .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))
    .replace(/[٫,]/g, ".");
  if (!/^\d{1,13}(\.\d{1,2})?$/.test(raw)) return null;
  const [whole = "", fraction = ""] = raw.split(".");
  const amount = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  return amount <= BigInt(MAX_AGGREGATE_PIASTRES) ? Number(amount) : null;
}

/** Exact decimal EGP string ("-12.05") from integer piastres; never goes through p/100 floating point. */
export function piastresToDecimal(piastres: number | bigint): string {
  const v = BigInt(piastres);
  const neg = v < 0n;
  const a = neg ? -v : v;
  return `${neg ? "-" : ""}${a / 100n}.${(a % 100n).toString().padStart(2, "0")}`;
}
