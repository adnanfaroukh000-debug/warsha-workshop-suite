import { describe, expect, it } from "vitest";
import { unzipSync, strFromU8 } from "fflate";
import { MAX_AGGREGATE_PIASTRES, piastresToDecimal } from "./money";
import { formatEgp } from "./format";
import { formatListPrice } from "./price-list";
import { setLanguage } from "./language";
import { egp, sheetToXlsxBlob, text } from "./projects/report-sheets";
import { summarize } from "./projects/model";
import { parseAccount } from "./supplier/model";

const NEAR = [
  899_999_999_999_901,
  899_999_999_999_985,
  899_999_999_999_990,
  899_999_999_999_999,
  MAX_AGGREGATE_PIASTRES,
];
const exact = (p: number) => piastresToDecimal(p);

describe("aggregate money cap and exact cents", () => {
  it("cap is 9 trillion EGP (900000000000000 piastres)", () =>
    expect(MAX_AGGREGATE_PIASTRES).toBe(900_000_000_000_000));
  it("exact decimal strings, negatives and zero", () => {
    expect(piastresToDecimal(9007199254740990)).toBe("90071992547409.90");
    expect(piastresToDecimal(-5)).toBe("-0.05");
    expect(piastresToDecimal(0)).toBe("0.00");
    expect(NEAR.map(exact)).toEqual([
      "8999999999999.01",
      "8999999999999.85",
      "8999999999999.90",
      "8999999999999.99",
      "9000000000000.00",
    ]);
  });
  it("display formatters keep exact cents near the cap", () => {
    for (const p of NEAR) {
      const cents = exact(p).slice(-2);
      expect(formatListPrice(p)).toContain(
        cents === "00" ? "9,000,000,000,000" : `.${cents}`,
      );
      expect(
        formatEgp(p)
          .replace(/,/g, "")
          .match(/\d+\.\d\d/)![0],
      ).toBe(exact(p));
      expect(
        formatEgp(-p)
          .replace(/,/g, "")
          .match(/\d+\.\d\d/)![0],
      ).toBe(exact(p));
    }
    expect(formatListPrice(0)).toBe("0 ج.م");
  });
  it("English prices retain the same Egyptian-pound amounts and exact cents", () => {
    setLanguage("en");
    try {
      const piastres = 899_999_999_999_999;
      expect(formatListPrice(piastres)).toBe("EGP 8,999,999,999,999.99");
      expect(
        formatEgp(piastres)
          .replace(/,/g, "")
          .match(/\d+\.\d\d/)?.[0],
      ).toBe(exact(piastres));
      expect(egp(null)).toMatchObject({ value: "Unknown" });
    } finally {
      setLanguage("ar");
    }
  });
  it("project totals: cap accepted, cap+1 rejected; unknown stays null", () => {
    const at = (sell: number, qty: number, cost: number | null = null) => ({
      unit_selling_piastres: sell,
      unit_cost_piastres: cost,
      quantity: qty,
    });
    const capRows = Array.from({ length: 9 }, () => at(10_000_000_000, 10_000));
    const t = summarize(capRows);
    expect(t.selling_total_piastres).toBe(MAX_AGGREGATE_PIASTRES);
    expect(t.cost_total_piastres).toBeNull();
    expect(t.cost_unknown_count).toBe(9);
    expect(() => summarize([...capRows, at(1, 1)])).toThrow();
    expect(summarize([at(0, 1, 0)]).cost_total_piastres).toBe(0);
  });
  it("signed balance parser accepts ±cap and rejects beyond", () => {
    const acc = (b: number) => ({
      company_id: "c",
      supplier_key: "jotun",
      initialized: true,
      balance_piastres: b,
      version: 1,
      opening_date: "2026-11-01",
      entries: [],
      has_more: false,
      observed_at: "2026-11-19T00:00:00Z",
      today: "2026-11-19",
    });
    expect(
      parseAccount(acc(MAX_AGGREGATE_PIASTRES), "c").balance_piastres,
    ).toBe(MAX_AGGREGATE_PIASTRES);
    expect(
      parseAccount(acc(-MAX_AGGREGATE_PIASTRES), "c").balance_piastres,
    ).toBe(-MAX_AGGREGATE_PIASTRES);
    expect(() => parseAccount(acc(MAX_AGGREGATE_PIASTRES + 1), "c")).toThrow();
    expect(() => parseAccount(acc(-MAX_AGGREGATE_PIASTRES - 1), "c")).toThrow();
    expect(parseAccount(acc(0), "c").balance_piastres).toBe(0);
  });
  it("real xlsx: near-cap amounts are exact numeric cells, unknown is text, no formulas", async () => {
    const blob = await sheetToXlsxBlob(
      [
        ...NEAR.map((p) => [egp(p)]),
        [egp(-NEAR[2]!)],
        [egp(0)],
        [egp(null)],
        [text('=HYPERLINK("x")')],
      ],
      "s",
    );
    const files = unzipSync(
      new Uint8Array(
        await new Promise<ArrayBuffer>((ok, no) => {
          const r = new FileReader();
          r.onload = () => ok(r.result as ArrayBuffer);
          r.onerror = no;
          r.readAsArrayBuffer(blob);
        }),
      ),
    );
    const sheet = strFromU8(files["xl/worksheets/sheet1.xml"]!);
    const values = [
      ...sheet.matchAll(/<c [^>]*?(?:t="(\w+)")?[^>]*>(?:<v>([^<]*)<\/v>)?/g),
    ];
    const nums = [
      ...sheet.matchAll(/<c (?![^>]*t=")[^>]*><v>([^<]*)<\/v>/g),
    ].map((m) => m[1]);
    expect(nums).toEqual([
      "8999999999999.01",
      "8999999999999.85",
      "8999999999999.9",
      "8999999999999.99",
      "9000000000000",
      "-8999999999999.9",
      "0",
    ]);
    expect(values.length).toBeGreaterThan(0);
    expect(sheet).not.toMatch(/<f>/);
    expect(Object.keys(files).some((f) => f.includes("externalLink"))).toBe(
      false,
    );
  });
});
