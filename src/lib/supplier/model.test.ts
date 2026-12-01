import { describe, expect, it } from "vitest";
import {
  balanceLabel,
  dateError,
  entriesInPeriod,
  parseAccount,
  parseEntry,
} from "./model";
import { statementSheet } from "./sheet";
const C = "c";
const entry = (o: Record<string, unknown> = {}) => ({
  company_id: C,
  supplier_key: "jotun",
  id: "e1",
  ordinal: 1,
  kind: "opening",
  reference: null,
  document_date: "2026-11-01",
  amount_piastres: 20000,
  delta_piastres: -20000,
  balance_after_piastres: -20000,
  note: null,
  reverses_id: null,
  reversed_by: null,
  project_id: null,
  created_at: "2026-11-19T00:00:00Z",
  ...o,
});
describe("supplier account parsing", () => {
  it("missing account is unknown (null), never zero", () => {
    const a = parseAccount(
      {
        company_id: C,
        supplier_key: "jotun",
        initialized: false,
        balance_piastres: null,
        version: 0,
        opening_date: null,
        entries: [],
        has_more: false,
        observed_at: "t",
        today: "2026-11-19",
      },
      C,
    );
    expect(a.balance_piastres).toBeNull();
    expect(balanceLabel(a.balance_piastres)).toMatch("غير معروف");
    expect(() =>
      parseAccount(
        {
          company_id: C,
          supplier_key: "jotun",
          initialized: false,
          balance_piastres: 0,
          version: 0,
          opening_date: null,
          entries: [],
          has_more: false,
          observed_at: "t",
          today: "2026-11-19",
        },
        C,
      ),
    ).toThrow();
  });
  it("explicit zero and signed labels", () => {
    expect(balanceLabel(0)).toMatch("صفر");
    expect(balanceLabel(5)).toBe("علينا لجوتن");
    expect(balanceLabel(-5)).toBe("رصيد لصالحنا لدى جوتن");
  });
  it("rejects wrong tenant, sign mismatches and inconsistent head balance", () => {
    expect(() => parseEntry(entry({ company_id: "x" }), C)).toThrow();
    expect(() =>
      parseEntry(
        entry({ kind: "invoice", reference: "I", delta_piastres: -20000 }),
        C,
      ),
    ).toThrow();
    expect(() =>
      parseEntry(entry({ kind: "payment", delta_piastres: 20000 }), C),
    ).toThrow();
    expect(() => parseEntry(entry({ delta_piastres: -1 }), C)).toThrow();
    expect(() =>
      parseAccount(
        {
          company_id: C,
          supplier_key: "jotun",
          initialized: true,
          balance_piastres: 1,
          version: 1,
          opening_date: "2026-11-01",
          entries: [entry()],
          has_more: false,
          observed_at: "t",
          today: "2026-11-19",
        },
        C,
      ),
    ).toThrow();
  });
  it("date bounds include the opening boundary and today", () => {
    expect(dateError("2026-10-31", "2026-11-01", "2026-11-19")).toMatch(
      "الافتتاحي",
    );
    expect(dateError("2026-11-20", "2026-11-01", "2026-11-19")).not.toBeNull();
    expect(dateError("2026-02-30", null, "2026-11-19")).not.toBeNull();
    expect(dateError("2026-11-01", "2026-11-01", "2026-11-19")).toBeNull();
  });
  it("statement export keeps user text as String cells, never formulas", () => {
    const acc = parseAccount(
      {
        company_id: C,
        supplier_key: "jotun",
        initialized: true,
        balance_piastres: -20000,
        version: 1,
        opening_date: "2026-11-01",
        entries: [entry({ note: "=HYPERLINK(1)" })],
        has_more: false,
        observed_at: "t",
        today: "2026-11-19",
      },
      C,
    );
    const cells = statementSheet(acc, acc.entries, "=cmd")
      .flat()
      .filter(Boolean) as { type?: unknown; value?: unknown }[];
    for (const c of cells)
      if (typeof c.value === "string") expect(c.type).toBe(String);
    expect(cells.some((c) => c.value === -200)).toBe(true);
  });
  it("filters inclusive document dates independently of posting order and retains ledger balances", () => {
    const first = parseEntry(entry(), C);
    const second = parseEntry(
      entry({ id: "e2", ordinal: 2, document_date: "2026-11-03" }),
      C,
    );
    const third = parseEntry(
      entry({ id: "e3", ordinal: 3, document_date: "2026-11-02" }),
      C,
    );
    const entries = [third, second, first];
    expect(
      entriesInPeriod(entries, { from: "2026-11-02", to: "2026-11-03" }),
    ).toEqual([third, second]);
    expect(entriesInPeriod(entries, { from: "", to: "2026-11-01" })).toEqual([
      first,
    ]);
    expect(entriesInPeriod(entries, { from: "2026-11-03", to: "" })).toEqual([
      second,
    ]);
  });
});
