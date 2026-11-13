const LOCALE = "ar-EG-u-nu-latn";

const egp = new Intl.NumberFormat(LOCALE, {
  style: "currency",
  currency: "EGP",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const int = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 0 });
const pct = new Intl.NumberFormat(LOCALE, { style: "percent", maximumFractionDigits: 1 });

export function formatEgp(piastres: number): string {
  return egp.format(piastres / 100);
}

export function formatInt(n: number): string {
  return int.format(n);
}

export function formatPercent(ratio: number | null): string {
  return ratio === null ? "—" : pct.format(ratio);
}
