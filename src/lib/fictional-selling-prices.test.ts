import { describe, expect, it } from "vitest";
import { DEMO_SELLING_PIASTRES } from "./fictional-selling-prices";

describe("user-approved illustrative selling prices", () => {
  it("uses 76200 piastres for the first source item", () => {
    expect(DEMO_SELLING_PIASTRES[0]).toBe(76200);
  });
  it("preserves all 26 specified values in source order, including items 21/22", () => {
    expect([...DEMO_SELLING_PIASTRES]).toEqual(
      [
        762, 774, 786, 798, 810, 822, 834, 846, 858, 870, 882, 894, 906, 918,
        930, 942, 954, 966, 978, 990, 1002, 1014, 1026, 1038, 1050, 1062,
      ].map((value) => value * 100),
    );
    expect(DEMO_SELLING_PIASTRES.every((value) => value > 0)).toBe(true);
  });
});
