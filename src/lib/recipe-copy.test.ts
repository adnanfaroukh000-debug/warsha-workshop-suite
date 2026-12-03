import { describe, expect, it } from "vitest";
import { copyCandidates, copyRecipeToDraft } from "./recipe-copy";
import { emptyCostExpenses } from "./costing";
import type { CostMaterial, PieceRecipe } from "./piece-cost-api";
import {
  countByFilter,
  matchesCostFilter,
  parseCostFilter,
  parseNameSearch,
} from "./costing-status";

const mat = (
  id: string,
  version: number,
  unit: CostMaterial["unit"] = "m2",
  company = "a",
): CostMaterial => ({
  id,
  company_id: company,
  name: id,
  unit,
  price_piastres: 100,
  version,
  updated_at: "t",
  referenced: true,
});
const recipe = (key: number, company = "a"): PieceRecipe => ({
  company_id: company,
  item_key: key,
  version: 4,
  lines: [
    {
      material_id: "w",
      material_version: 1,
      unit: "m2",
      quantity_micros: 1_250_000,
      material_name: "wood",
    },
    {
      material_id: "gone",
      material_version: 1,
      unit: "kg",
      quantity_micros: 1,
      material_name: "glue",
    },
    {
      material_id: "u",
      material_version: 1,
      unit: "kg",
      quantity_micros: 2,
      material_name: "paint",
    },
  ],
  expenses: { ...emptyCostExpenses(), labor: 12_550 },
  snapshot_total_piastres: 1,
  current_total_piastres: 1,
  materials_changed: false,
  updated_at: "t",
});
describe("copy recipe from similar piece", () => {
  it("only offers same-company recipes other than the target", () => {
    expect(
      copyCandidates([recipe(1), recipe(2), recipe(3, "b")], "a", 1).map(
        (r) => r.item_key,
      ),
    ).toEqual([2]);
  });
  it("rebases to current material versions and skips deleted/unit-changed lines", () => {
    const r = copyRecipeToDraft(
      recipe(2),
      [mat("w", 7), mat("u", 3, "litre")],
      "a",
    );
    expect(r.lines).toEqual([{ id: "w", quantity: "1.25", version: 7 }]);
    expect(r.skipped).toEqual(["glue", "paint"]);
    expect(r.money.labor).toBe("125.5");
    expect(r.money.overhead).toBe("0");
  });
  it("refuses cross-tenant sources and other companies' materials", () => {
    expect(() =>
      copyRecipeToDraft(recipe(2, "b"), [mat("w", 1)], "a"),
    ).toThrow();
    expect(
      copyRecipeToDraft(recipe(2), [mat("w", 1, "m2", "b")], "a").lines,
    ).toEqual([]);
  });
});
describe("shared cost status", () => {
  it("PDF-declared cost never counts as calculated; unknown filters fall back to all", () => {
    expect(matchesCostFilter("calculated", undefined)).toBe(false);
    expect(matchesCostFilter("missing", undefined)).toBe(true);
    expect(matchesCostFilter("changed", { materials_changed: true })).toBe(
      true,
    );
    expect(parseCostFilter("bogus")).toBe("all");
    expect(parseCostFilter("missing")).toBe("missing");
    expect(parseNameSearch(42)).toBe("");
    expect(parseNameSearch("x".repeat(150))).toHaveLength(100);
  });
  it("counts are derived from the actual catalog keys", () => {
    expect(
      countByFilter(
        [1, 2, 3, 27],
        [
          { item_key: 1, materials_changed: true },
          { item_key: 27, materials_changed: false },
        ],
      ),
    ).toEqual({ all: 4, calculated: 2, missing: 2, changed: 1 });
  });
});
