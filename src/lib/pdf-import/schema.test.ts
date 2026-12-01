import { describe, it, expect } from "vitest";
import {
  parseImportMoney,
  validateExtraction,
  sameOriginRequest,
  PDF_LIMITS,
} from "./schema";
describe("PDF extraction boundaries", () => {
  it.each([
    ["٠", 0],
    ["١٬٢٣٤٫٥٠", 123450],
    ["۱۲٫۵۰", 1250],
    ["12,50", 1250],
    ["100000000", 10000000000],
  ])("exact money %s", (raw, value) =>
    expect(parseImportMoney(String(raw))).toBe(value),
  );
  it.each([
    "",
    "-1",
    "NaN",
    "Infinity",
    "1.001",
    "1e3",
    "100000000.01",
    "١٢٬٣٤",
    "1,000",
    "<script>0</script>",
  ])("blocks ambiguous/unsafe amount %s", (raw) =>
    expect(parseImportMoney(raw)).toBeNull(),
  );
  const row = {
    name: "Fictional piece",
    cost: null,
    selling: "0",
    page: 1,
    warnings: [],
  };
  const data = {
    currency: "EGP",
    headers_clear: true,
    warnings: [],
    rows: [row],
  };
  it("missing cost stays null while zero selling remains explicit", () =>
    expect(validateExtraction(data, 1).rows[0]).toEqual(row));
  it("column uncertainty is retained, not swapped", () =>
    expect(
      validateExtraction(
        { ...data, headers_clear: false, warnings: ["ambiguous"] },
        1,
      ).headers_clear,
    ).toBe(false));
  it("untrusted instructions are inert strings; extra tool output rejected", () => {
    expect(
      validateExtraction(
        { ...data, rows: [{ ...row, name: "<script>fetch()</script>" }] },
        1,
      ).rows[0]?.name,
    ).toBe("<script>fetch()</script>");
    expect(() => validateExtraction({ ...data, tool: "fetch" }, 1)).toThrow();
  });
  it("enforces 150 rows and real source pages", () => {
    expect(PDF_LIMITS.bytes).toBe(8388608);
    expect(() =>
      validateExtraction({ ...data, rows: Array(151).fill(row) }, 1),
    ).toThrow();
    expect(() =>
      validateExtraction({ ...data, rows: [{ ...row, page: 2 }] }, 1),
    ).toThrow();
  });
  it("rejects cross-origin and missing Fetch Metadata", () => {
    const req = (origin: string, site: string) =>
      new Request("https://app.example/api/pdf-analysis", {
        headers: { origin, "sec-fetch-site": site },
      });
    expect(sameOriginRequest(req("https://app.example", "same-origin"))).toBe(
      true,
    );
    expect(sameOriginRequest(req("https://evil.example", "cross-site"))).toBe(
      false,
    );
    expect(sameOriginRequest(req("https://app.example", ""))).toBe(false);
  });
});
