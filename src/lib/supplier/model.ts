/** Internal Jotun supplier account: strict parsing + client-side validation. The server derives every signed movement. */
import { MAX_AGGREGATE_PIASTRES } from "@/lib/money";
/** Signed balance bound (±), shared aggregate cap. */
export const MAX_BALANCE = MAX_AGGREGATE_PIASTRES;
export const MAX_AMOUNT = 10_000_000_000;
export type EntryKind =
  "opening" | "invoice" | "payment" | "adjustment" | "reversal";
export const KIND_LABELS: Record<EntryKind, string> = {
  opening: "رصيد افتتاحي",
  invoice: "فاتورة شراء",
  payment: "دفعة مسددة",
  adjustment: "تسوية افتتاحية",
  reversal: "عكس حركة",
};
export type Direction = "owed" | "credit";
export type LedgerEntry = {
  id: string;
  ordinal: number;
  kind: EntryKind;
  reference: string | null;
  document_date: string;
  amount_piastres: number;
  delta_piastres: number;
  balance_after_piastres: number;
  note: string | null;
  reverses_id: string | null;
  reversed_by: string | null;
  project_id: string | null;
  created_at: string;
  replayed?: boolean;
};
export type SupplierAccount = {
  company_id: string;
  initialized: boolean;
  balance_piastres: number | null;
  version: number;
  opening_date: string | null;
  entries: LedgerEntry[];
  has_more: boolean;
  observed_at: string;
  today: string;
};

const bad = () => new Error("بيانات حساب المورد غير صالحة");
const obj = (v: unknown) => {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw bad();
  return v as Record<string, unknown>;
};
const int = (v: unknown, min: number, max: number) => {
  if (typeof v !== "number" || !Number.isSafeInteger(v) || v < min || v > max)
    throw bad();
  return v;
};
const str = (v: unknown, max: number) => {
  if (typeof v !== "string" || v.length > max) throw bad();
  return v;
};
const optStr = (v: unknown, max: number) => (v === null ? null : str(v, max));
const ISO = /^\d{4}-\d{2}-\d{2}$/;
export function isIsoDate(s: string) {
  if (!ISO.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export type StatementPeriod = { from: string; to: string };

export function entriesInPeriod(
  entries: LedgerEntry[],
  period: StatementPeriod,
) {
  return entries.filter(
    ({ document_date }) =>
      (!period.from || document_date >= period.from) &&
      (!period.to || document_date <= period.to),
  );
}
const day = (v: unknown) => {
  const s = str(v, 10);
  if (!isIsoDate(s)) throw bad();
  return s;
};
const KINDS: EntryKind[] = [
  "opening",
  "invoice",
  "payment",
  "adjustment",
  "reversal",
];

export function parseEntry(v: unknown, company: string): LedgerEntry {
  const r = obj(v);
  if (r["company_id"] !== company || r["supplier_key"] !== "jotun")
    throw new Error("بيانات شركة غير صالحة");
  const kind = r["kind"];
  if (!KINDS.includes(kind as EntryKind)) throw bad();
  const amount = int(r["amount_piastres"], 0, MAX_AMOUNT);
  const delta = int(r["delta_piastres"], -MAX_AMOUNT, MAX_AMOUNT);
  if (Math.abs(delta) !== amount) throw bad();
  if ((kind === "invoice" && delta <= 0) || (kind === "payment" && delta >= 0))
    throw bad();
  const reverses = optStr(r["reverses_id"], 64);
  if ((kind === "reversal") !== (reverses !== null)) throw bad();
  return {
    id: str(r["id"], 64),
    ordinal: int(r["ordinal"], 1, 2147483646),
    kind: kind as EntryKind,
    reference: optStr(r["reference"], 80),
    document_date: day(r["document_date"]),
    amount_piastres: amount,
    delta_piastres: delta,
    balance_after_piastres: int(
      r["balance_after_piastres"],
      -MAX_BALANCE,
      MAX_BALANCE,
    ),
    note: optStr(r["note"], 500),
    reverses_id: reverses,
    reversed_by: r["reversed_by"] == null ? null : str(r["reversed_by"], 64),
    project_id: optStr(r["project_id"], 64),
    created_at: str(r["created_at"], 64),
    ...(typeof r["replayed"] === "boolean" ? { replayed: r["replayed"] } : {}),
  };
}
export function parseAccount(v: unknown, company: string): SupplierAccount {
  const r = obj(v);
  if (
    r["company_id"] !== company ||
    r["supplier_key"] !== "jotun" ||
    typeof r["initialized"] !== "boolean" ||
    typeof r["has_more"] !== "boolean"
  )
    throw new Error("بيانات شركة غير صالحة");
  const initialized = r["initialized"];
  const balance =
    r["balance_piastres"] === null
      ? null
      : int(r["balance_piastres"], -MAX_BALANCE, MAX_BALANCE);
  if (initialized !== (balance !== null)) throw bad(); // missing account is unknown, never 0
  if (!Array.isArray(r["entries"]) || r["entries"].length > 100) throw bad();
  const entries = r["entries"].map((e) => parseEntry(e, company));
  for (let i = 1; i < entries.length; i++)
    if (entries[i]!.ordinal >= entries[i - 1]!.ordinal) throw bad();
  const version = int(r["version"], 0, 2147483646);
  if (!initialized && (version !== 0 || entries.length)) throw bad();
  if (
    initialized &&
    entries[0] &&
    entries[0].ordinal === version &&
    entries[0].balance_after_piastres !== balance
  )
    throw bad();
  return {
    company_id: company,
    initialized,
    balance_piastres: balance,
    version,
    opening_date: r["opening_date"] === null ? null : day(r["opening_date"]),
    entries,
    has_more: r["has_more"],
    observed_at: str(r["observed_at"], 64),
    today: day(r["today"]),
  };
}
export function balanceLabel(b: number | null) {
  return b === null
    ? "غير مُهيأ — الرصيد غير معروف"
    : b > 0
      ? "علينا لجوتن"
      : b < 0
        ? "رصيد لصالحنا لدى جوتن"
        : "لا رصيد (صفر)";
}
export function dateError(
  s: string,
  min: string | null,
  today: string,
): string | null {
  if (!isIsoDate(s)) return "اكتب تاريخًا صحيحًا.";
  if (s < "2000-01-01" || s > today) return "التاريخ بين 2000-01-01 واليوم.";
  if (min && s < min) return `التاريخ لا يسبق تاريخ الرصيد الافتتاحي (${min}).`;
  return null;
}

/** An older page must be strictly below the boundary, strictly descending, and share no IDs with loaded rows. */
export function olderPageFits(
  loaded: LedgerEntry[],
  page: LedgerEntry[],
  boundary: number,
): boolean {
  const ids = new Set(loaded.map((e) => e.id));
  let prev = boundary;
  for (const e of page) {
    if (!(e.ordinal < prev) || ids.has(e.id)) return false;
    ids.add(e.id);
    prev = e.ordinal;
  }
  return true;
}
