import { describe, expect, it } from "vitest";
import {
  MAX_TOTAL,
  parseQuantity,
  parseResolvedLine,
  sumProjectTotals,
  summarize,
  validateDraft,
} from "./model";
import { egp, projectSheet, safeFilename, text } from "./report-sheets";

const line = (o: Record<string, unknown> = {}) => ({
  item_key: 1,
  name: "قطعة",
  quantity: 2,
  cost_source: "unknown",
  unit_cost_piastres: null,
  line_cost_piastres: null,
  cost_evidence: null,
  available_sources: { recipe: false, declared_pdf: false },
  unit_selling_piastres: 76200,
  line_selling_piastres: 152400,
  selling_version: 0,
  selling_basis: "fictional_default",
  ...o,
});
describe("project totals", () => {
  it("combines project revisions without dropping unknown amounts or exceeding the cap", () => {
    const main = summarize([
      { unit_cost_piastres: null, unit_selling_piastres: 21001, quantity: 3 },
    ]);
    const child = summarize([
      { unit_cost_piastres: 12550, unit_selling_piastres: 21001, quantity: 1 },
    ]);
    expect(sumProjectTotals([main, child])).toEqual({
      cost_known_piastres: 12550,
      cost_unknown_count: 1,
      cost_total_piastres: null,
      selling_known_piastres: 84004,
      selling_unknown_count: 0,
      selling_total_piastres: 84004,
    });
    const capped = {
      ...main,
      selling_known_piastres: MAX_TOTAL,
      selling_total_piastres: MAX_TOTAL,
    };
    expect(sumProjectTotals([capped, child])).toBeNull();
  });
  it("unknown cost makes the total null; explicit zero stays known", () => {
    const t = summarize([
      { unit_cost_piastres: null, unit_selling_piastres: 100, quantity: 2 },
      { unit_cost_piastres: 0, unit_selling_piastres: 50, quantity: 3 },
    ]);
    expect(t).toEqual({
      cost_known_piastres: 0,
      cost_unknown_count: 1,
      cost_total_piastres: null,
      selling_known_piastres: 350,
      selling_unknown_count: 0,
      selling_total_piastres: 350,
    });
  });
  it("rejects totals above the safe-integer cap", () => {
    expect(() =>
      summarize([
        {
          unit_cost_piastres: 10_000_000_000,
          unit_selling_piastres: null,
          quantity: 100_000,
        },
        {
          unit_cost_piastres: 10_000_000_000,
          unit_selling_piastres: null,
          quantity: 100_000,
        },
        ...Array(10).fill({
          unit_cost_piastres: 10_000_000_000,
          unit_selling_piastres: null,
          quantity: 100_000,
        }),
      ]),
    ).toThrow();
  });
  it("line totals must equal unit × quantity and unknown must not carry evidence", () => {
    expect(() =>
      parseResolvedLine(line({ line_selling_piastres: 1 })),
    ).toThrow();
    expect(parseResolvedLine(line()).line_cost_piastres).toBeNull();
  });
});
describe("draft validation", () => {
  const reg = new Set([1, 27]);
  it("requires an explicit cost source, registered piece and positive integer quantity", () => {
    const r = validateDraft(
      {
        name: " مشروع ",
        notes: "",
        supplier: "jotun",
        lines: [
          { item_key: 1, quantity: "0", cost_source: null },
          { item_key: 99, quantity: "1", cost_source: "recipe" },
        ],
      },
      reg,
    );
    expect(r.ok).toBe(false);
    const ok = validateDraft(
      {
        name: " مشروع ",
        notes: "",
        supplier: null,
        lines: [{ item_key: 27, quantity: "٣", cost_source: "declared_pdf" }],
      },
      reg,
    );
    expect(ok).toEqual({
      ok: true,
      name: "مشروع",
      notes: null,
      lines: [{ item_key: 27, quantity: 3, cost_source: "declared_pdf" }],
    });
  });
  it("quantity bounds", () => {
    expect(parseQuantity("100000")).toBe(100000);
    expect(parseQuantity("100001")).toBeNull();
    expect(parseQuantity("1.5")).toBeNull();
  });
});
describe("xlsx cells", () => {
  it("user text is always a String cell, never a formula; unknown is text not zero", () => {
    expect(text('=HYPERLINK("http://x")')).toEqual({
      type: String,
      value: '=HYPERLINK("http://x")',
    });
    expect(egp(null)).toEqual({ type: String, value: "غير معروفة" });
    expect(egp(0)).toMatchObject({ type: Number, value: 0 });
    const rev = {
      company_id: "c",
      project_id: "p",
      version: 1,
      name: "=1+1",
      notes: "@cmd",
      supplier_key: "jotun" as const,
      fingerprint: "a".repeat(64),
      created_at: "2026-11-19T00:00:00Z",
      actor_id: "u",
      lines: [parseResolvedLine(line({ name: "+SUM(A1)" }))],
      cost_known_piastres: 0,
      cost_unknown_count: 1,
      cost_total_piastres: null,
      selling_known_piastres: 152400,
      selling_unknown_count: 0,
      selling_total_piastres: 152400,
    };
    const cells = projectSheet(rev, "شركة").flat().filter(Boolean) as {
      type?: unknown;
      value?: unknown;
    }[];
    expect(cells.some((c) => c.type === "Formula")).toBe(false);
    for (const c of cells)
      if (typeof c.value === "string") expect(c.type).toBe(String);
  });
  it("filenames strip path and leading formula characters", () =>
    expect(safeFilename("=../a/b")).toBe("a b.xlsx"));
});
