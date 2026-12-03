import { externalSupabase } from "@/integrations/external/client";
import { safeError } from "@/lib/safe-errors";
import { parseAccount, parseEntry, type Direction } from "./model";

export const supplierKey = (company: string, ...rest: (string | number)[]) =>
  ["supplier-account", company, "jotun", ...rest] as const;
async function rpc(
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
) {
  let q = externalSupabase.rpc(name, args);
  if (signal) q = q.abortSignal(signal);
  const { data, error } = await q;
  if (error) throw safeError(error);
  return data as unknown;
}
export async function readAccount(
  company: string,
  before: number | null,
  signal?: AbortSignal,
) {
  return parseAccount(
    await rpc(
      "supplier_account",
      { _company: company, _supplier: "jotun", _before: before, _limit: 50 },
      signal,
    ),
    company,
  );
}
/** A captured write: the request UUID and payload never change across retries of an ambiguous outcome. */
export type LedgerWrite =
  | {
      op: "initialize";
      requestId: string;
      direction: Direction;
      amount: number;
      date: string;
      note: string | null;
    }
  | {
      op: "record";
      requestId: string;
      expected: number;
      kind: "invoice" | "payment" | "adjustment";
      reference: string | null;
      date: string;
      amount: number;
      direction: Direction | null;
      note: string | null;
      project: string | null;
    }
  | {
      op: "reverse";
      requestId: string;
      expected: number;
      entry: string;
      reason: string;
    };
export async function submitWrite(company: string, w: LedgerWrite) {
  const raw =
    w.op === "initialize"
      ? await rpc("supplier_initialize", {
          _company: company,
          _supplier: "jotun",
          _request: w.requestId,
          _direction: w.direction,
          _amount: w.amount,
          _date: w.date,
          _note: w.note,
        })
      : w.op === "record"
        ? await rpc("supplier_record", {
            _company: company,
            _supplier: "jotun",
            _request: w.requestId,
            _expected: w.expected,
            _kind: w.kind,
            _reference: w.reference,
            _date: w.date,
            _amount: w.amount,
            _direction: w.direction,
            _note: w.note,
            _project: w.project,
          })
        : await rpc("supplier_reverse", {
            _company: company,
            _supplier: "jotun",
            _request: w.requestId,
            _expected: w.expected,
            _entry: w.entry,
            _reason: w.reason,
          });
  const e = parseEntry(raw, company);
  const expectedOrdinal = w.op === "initialize" ? 1 : w.expected + 1;
  if (
    e.ordinal !== expectedOrdinal ||
    e.amount_piastres !== (w.op === "reverse" ? e.amount_piastres : w.amount)
  )
    throw new Error("لم نؤكد الحركة المحفوظة؛ حدّث الكشف قبل أي محاولة جديدة");
  return e;
}
