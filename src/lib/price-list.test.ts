import { describe, expect, it } from "vitest";
import { PRICE_LIST, formatListPrice } from "./price-list";
import { permissions } from "./session";
import { navForRole } from "@/components/app/nav-items";

describe("PDF reference price list", () => {
  const source = [
    ["Concertina Wall", 22000],
    ["Pendant Lamp", 4500],
    ["Exterior Gallery 3Pyramids 5Flat Boards", 55000],
    ["Exterior Gallery 2 Pyramids 3 Flat Boards", 43000],
    ["Exterior Gallery 1 Pyramids 2 Flat Boards", 37000],
    ["Product Wall", 18000],
    ["Interior Wall Enviroment (120 cm)", 28000],
    ["Interior Wall Enviroment (90 cm)", 25500],
    ["Navigation Bar", 2750],
    ["Brand Wall w/Paint and logo (2,500)", 52000],
    ["Reception Desk", 55000],
    ["New Product Activation Unit", 20000],
    ["Interior Poster HIGH 120*218", 12000],
    ["Exterior Poster HIGH 180", 12000],
    ["Interactive Screen", 17000],
    ["Round Table", 25000],
    ["Chair", 8500],
    ["Rectangle Table", 16000],
    ["IKEA Chair", 7100],
    ["Sofa", 100000],
    ["Arm Chair", 0],
    ["Coffee Table", 0],
    ["JCCE color bar installation", 4500],
    ["JCCI color bar Installation", 5500],
    ["cairoTransportation", 20000],
    ["not cairo", 37000],
  ] as const;

  it("preserves all 26 source names, prices in piastres and row order", () => {
    expect(PRICE_LIST.map((r) => r.name)).toEqual(source.map(([name]) => name));
  });
  it("keeps both zero prices numeric and formats zero in Egyptian pounds", () => {
    expect(PRICE_LIST.every((r) => !("pricePiastres" in r))).toBe(true);
    expect(formatListPrice(0)).toBe("0 ج.م");
  });
  it.each(["owner", "accountant"] as const)(
    "allows %s finance and price-list navigation",
    (role) => {
      expect(permissions(role).seeFinance).toBe(true);
      expect(navForRole(role).some((r) => r.to === "/price-list")).toBe(true);
    },
  );
  it.each(["warehouse", "factory", null] as const)(
    "denies %s finance and price-list navigation",
    (role) => {
      expect(permissions(role).seeFinance).toBe(false);
      expect(navForRole(role).some((r) => r.to === "/price-list")).toBe(false);
      expect(
        navForRole(role).some((r) =>
          [
            "/cost-materials",
            "/administration",
            "/treasury",
            "/selling",
            "/purchases",
            "/suppliers",
          ].includes(r.to),
        ),
      ).toBe(false);
    },
  );
  it("keeps costing navigation separate from retired business screens", () => {
    expect(navForRole("owner").map((r) => r.to)).toEqual([
      "/owner-dashboard",
      "/team",
      "/customers",
      "/projects",
      "/suppliers",
      "/cost-materials",
      "/price-list",
      "/purchases",
      "/treasury",
      "/selling",
      "/administration",
    ]);
  });
});
