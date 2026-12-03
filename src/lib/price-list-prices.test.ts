import { describe, expect, it } from "vitest";
import {
  parseListPrice,
  parsePriceOverride,
  priceListKey,
} from "./price-list-prices";
import { formatListPrice } from "./price-list";

describe("price-list money contract", () => {
  it("preserves zero", () => {
    expect(parseListPrice("0")).toBe(0);
  });
  it("preserves exact piastres including Arabic input", () => {
    expect(parseListPrice("125.50")).toBe(12550);
    expect(parseListPrice("١٢٥٫٥٠")).toBe(12550);
    expect(formatListPrice(12550)).toBe("125.50 ج.م");
  });
  it("accepts the inclusive 10000000000 piastre limit", () => {
    expect(parseListPrice("100000000")).toBe(10000000000);
  });
  it.each(["100000000.01", "-1", "1.001", "", "NaN", "1e3"])(
    "rejects %s",
    (value) => {
      expect(parseListPrice(value)).toBeNull();
    },
  );
  it("parses bigint strings safely and rejects invalid company/version/value", () => {
    const row = {
      company_id: "a",
      item_key: 26,
      price_piastres: "10000000000",
      version: 1,
      updated_at: "2026-11-14",
      updated_by: "user",
    };
    expect(parsePriceOverride({ ...row, item_key: 27 }, "a").item_key).toBe(27);
    expect(parsePriceOverride(row, "a").price_piastres).toBe(10000000000);
    for (const patch of [
      { company_id: "b" },
      { price_piastres: "9007199254740993" },
      { price_piastres: null },
      { version: -1 },
      { item_key: 2147483648 },
    ]) {
      expect(() => parsePriceOverride({ ...row, ...patch }, "a")).toThrow();
    }
  });
  it("isolates query keys by company", () => {
    expect(priceListKey("a")).not.toEqual(priceListKey("b"));
  });
});
