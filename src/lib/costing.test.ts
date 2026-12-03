import { describe, expect, it } from "vitest";
import {
  computePieceCost,
  parseEgpToPiastres,
  parseWholeQty,
  poolShare,
} from "./costing";

describe("computePieceCost", () => {
  it("unit cost = materials + labor + overhead; profit = price − cost; margin = profit / revenue", () => {
    // Mirror frame: 3 m beech @ 95, 1 L lacquer @ 210, 1 gold leaf @ 150; labor 150; overhead 30+20+10; price 1100
    const r = computePieceCost({
      materials: [
        { qtyPerPiece: 3, unitCostPiastres: 9500 },
        { qtyPerPiece: 1, unitCostPiastres: 21000 },
        { qtyPerPiece: 1, unitCostPiastres: 15000 },
      ],
      laborPiastres: 15000,
      packagingPiastres: 3000,
      transportPiastres: 2000,
      otherOverheadPiastres: 1000,
      sellingPricePiastres: 110000,
    });
    expect(r.materialsPiastres).toBe(64500);
    expect(r.overheadPiastres).toBe(6000);
    expect(r.unitCostPiastres).toBe(85500);
    expect(r.expectedProfitPiastres).toBe(24500);
    expect(r.marginRatio).toBeCloseTo(24500 / 110000, 10);
  });

  it("reports a loss and no margin when price is zero", () => {
    const r = computePieceCost({
      materials: [{ qtyPerPiece: 2, unitCostPiastres: 500 }],
      laborPiastres: 0,
      packagingPiastres: 0,
      transportPiastres: 0,
      otherOverheadPiastres: 0,
      sellingPricePiastres: 0,
    });
    expect(r.expectedProfitPiastres).toBe(-1000);
    expect(r.marginRatio).toBeNull();
  });

  it("rejects fractional quantities (whole units only in this trial)", () => {
    expect(() =>
      computePieceCost({
        materials: [{ qtyPerPiece: 1.5, unitCostPiastres: 100 }],
        laborPiastres: 0,
        packagingPiastres: 0,
        transportPiastres: 0,
        otherOverheadPiastres: 0,
        sellingPricePiastres: 0,
      }),
    ).toThrow();
  });
});

describe("poolShare (weighted average)", () => {
  it("takes the exact remaining value when the whole stock is used", () => {
    expect(poolShare(1000, 3, 3)).toBe(1000);
  });
  it("splits proportionally without losing piastres across issues", () => {
    const first = poolShare(1000, 1, 3); // 333
    const second = poolShare(1000 - first, 2, 2); // remaining 667
    expect(first + second).toBe(1000);
  });
});

describe("input parsing", () => {
  it("parses EGP amounts into piastres, including Arabic digits", () => {
    expect(parseEgpToPiastres("12")).toBe(1200);
    expect(parseEgpToPiastres("12.5")).toBe(1250);
    expect(parseEgpToPiastres("١٢٫٧٥")).toBe(1275);
    expect(parseEgpToPiastres("1.234")).toBeNull();
    expect(parseEgpToPiastres("-5")).toBeNull();
    expect(parseEgpToPiastres("")).toBeNull();
  });
  it("accepts only whole quantities", () => {
    expect(parseWholeQty("4")).toBe(4);
    expect(parseWholeQty("2.5")).toBeNull();
  });
});
