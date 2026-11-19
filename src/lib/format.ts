const LOCALE = "ar-EG-u-nu-latn";

const egp = new Intl.NumberFormat(LOCALE, {
  style: "currency",
  currency: "EGP",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const int = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 });
const pct = new Intl.NumberFormat(LOCALE, { style: "percent", maximumFractionDigits: 1 });

import { piastresToDecimal } from "./money";

export function formatEgp(piastres: number): string {
  // Exact decimal string input: no floating-point cent drift for large integer piastres.
  return egp.format(piastresToDecimal(piastres) as unknown as number);
}

export function formatInt(n: number): string {
  return int.format(n);
}

export function formatPercent(ratio: number | null): string {
  return ratio === null ? "—" : pct.format(ratio);
}

const dateFmt = new Intl.DateTimeFormat(LOCALE, {
  timeZone: "Africa/Cairo",
  year: "numeric",
  month: "short",
  day: "numeric",
});

const dateTimeFmt = new Intl.DateTimeFormat(LOCALE, {
  timeZone: "Africa/Cairo",
  year: "numeric",
  month: "short",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

/** ISO date or timestamp → Cairo calendar date. */
export function formatDate(iso: string): string {
  return dateFmt.format(new Date(iso));
}

export function formatDateTime(iso: string): string {
  return dateTimeFmt.format(new Date(iso));
}

/** Today in Cairo as YYYY-MM-DD (for date inputs and sale dates). */
export function todayCairo(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
}
