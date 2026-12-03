import { piastresToDecimal } from "./money";
import { currentLanguage } from "./language";

function createFormatters(locale: string) {
  const cairoDate = {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "short",
    day: "numeric",
  } as const;
  return {
    egp: new Intl.NumberFormat(locale, {
      style: "currency",
      currency: "EGP",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }),
    int: new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }),
    pct: new Intl.NumberFormat(locale, {
      style: "percent",
      maximumFractionDigits: 1,
    }),
    date: new Intl.DateTimeFormat(locale, cairoDate),
    dateTime: new Intl.DateTimeFormat(locale, {
      ...cairoDate,
      hour: "2-digit",
      minute: "2-digit",
    }),
  };
}

const formats = {
  ar: createFormatters("ar-EG-u-nu-latn"),
  en: createFormatters("en-EG"),
};

export function formatEgp(piastres: number): string {
  // Exact decimal string input: no floating-point cent drift for large integer piastres.
  return formats[currentLanguage()].egp.format(
    piastresToDecimal(piastres) as unknown as number,
  );
}

export function formatInt(n: number): string {
  return formats[currentLanguage()].int.format(n);
}

export function formatPercent(ratio: number | null): string {
  return ratio === null ? "—" : formats[currentLanguage()].pct.format(ratio);
}

/** ISO date or timestamp → Cairo calendar date. */
export function formatDate(iso: string): string {
  return formats[currentLanguage()].date.format(new Date(iso));
}

export function formatDateTime(iso: string): string {
  return formats[currentLanguage()].dateTime.format(new Date(iso));
}

/** Today in Cairo as YYYY-MM-DD (for date inputs and sale dates). */
export function todayCairo(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" });
}
