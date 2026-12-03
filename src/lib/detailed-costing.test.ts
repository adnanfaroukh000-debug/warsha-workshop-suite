import { describe, expect, it } from "vitest";
import {
  computeDetailedCost,
  emptyCostExpenses,
  parseCostQuantity,
} from "./costing";
import { parseCostMaterial, parsePieceRecipe } from "./piece-cost-api";
describe("detailed cost contract", () => {
  it("parses six decimals without floating drift", () => {
    expect(parseCostQuantity("١٫٢٥٠٠٠١")).toBe(1250001);
  });
  it.each(["0", "-1", "1.0000001", "100000.000001", "1e2", ""])(
    "rejects quantity %s",
    (q) => expect(parseCostQuantity(q)).toBeNull(),
  );
  it("rounds each material half-up in piastres and adds per-piece expenses", () => {
    expect(
      computeDetailedCost(
        [
          { quantity_micros: 1250000, price_piastres: 12550 },
          { quantity_micros: 500000, price_piastres: 8000 },
        ],
        { ...emptyCostExpenses(), labor: 15000, packing: 2000 },
      ),
    ).toBe(36688);
    expect(
      computeDetailedCost(
        [{ quantity_micros: 500000, price_piastres: 1 }],
        emptyCostExpenses(),
      ),
    ).toBe(1);
  });
  it("explicitly saved zero is zero, unlike absent recipe", () =>
    expect(computeDetailedCost([], emptyCostExpenses())).toBe(0));
  it("rejects unsafe totals", () =>
    expect(() =>
      computeDetailedCost(
        [{ quantity_micros: 100000000000, price_piastres: 10000000000 }],
        emptyCostExpenses(),
      ),
    ).toThrow());
  it("rejects foreign company and invalid units", () => {
    const m = {
      id: "m",
      company_id: "a",
      name: "wood",
      unit: "board",
      price_piastres: "12550",
      version: 1,
      updated_at: "today",
      referenced: false,
    };
    expect(parseCostMaterial(m, "a").price_piastres).toBe(12550);
    expect(() => parseCostMaterial(m, "b")).toThrow();
    expect(() => parseCostMaterial({ ...m, unit: "fake" }, "a")).toThrow();
  });
  it("keeps current versus frozen snapshot separate", () => {
    const recipe = {
      company_id: "a",
      item_key: 1,
      version: 1,
      lines: [],
      expenses: emptyCostExpenses(),
      snapshot_total_piastres: "100",
      current_total_piastres: "200",
      materials_changed: true,
      updated_at: "today",
    };
    expect(parsePieceRecipe(recipe, "a").snapshot_total_piastres).toBe(100);
    expect(parsePieceRecipe(recipe, "a").current_total_piastres).toBe(200);
    expect(() =>
      parsePieceRecipe(
        { ...recipe, current_total_piastres: "9007199254740993" },
        "a",
      ),
    ).toThrow();
  });
});
