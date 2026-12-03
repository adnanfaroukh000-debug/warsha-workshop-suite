import { describe, expect, it } from "vitest";
import {
  computeGeometryQuantity,
  formatQuantityMicros,
  geometryModeFor,
} from "./wood-geometry";
import { parseCostQuantity } from "./costing";

const d = (value: string, unit: "mm" | "cm" | "m" = "cm") => ({ value, unit });
describe("wood dimensions helper", () => {
  it("maps only geometric units; kg/litre/piece stay manual", () => {
    expect(geometryModeFor("linear_m")).toBe("length");
    expect(geometryModeFor("m2")).toBe("area");
    expect(geometryModeFor("m3")).toBe("volume");
    expect(geometryModeFor("board")).toBe("board");
    expect(geometryModeFor("kg")).toBeNull();
    expect(geometryModeFor("litre")).toBeNull();
    expect(geometryModeFor("piece")).toBeNull();
  });
  it("area 120cm × 45cm × 2 parts + 10% waste = 1.188 m²", () => {
    const r = computeGeometryQuantity({
      mode: "area",
      dims: [d("120"), d("45")],
      parts: "2",
      wastePercent: "10",
    });
    expect(r).toEqual({ ok: true, micros: 1_188_000 });
  });
  it("accepts Arabic digits and decimal separator with mixed units", () => {
    const r = computeGeometryQuantity({
      mode: "area",
      dims: [d("١٢٠٫٥"), d("٤٥٠", "mm")],
      parts: "١",
      wastePercent: "٠",
    });
    expect(r).toEqual({ ok: true, micros: 542_250 });
  });
  it("length in mm and volume in m", () => {
    expect(
      computeGeometryQuantity({
        mode: "length",
        dims: [d("2500", "mm")],
        parts: "3",
        wastePercent: "0",
      }),
    ).toEqual({ ok: true, micros: 7_500_000 });
    expect(
      computeGeometryQuantity({
        mode: "volume",
        dims: [d("2", "m"), d("0.3", "m"), d("1.8", "cm")],
        parts: "1",
        wastePercent: "5",
      }),
    ).toEqual({ ok: true, micros: 11_340 });
  });
  it("rounds once, half-up, at the millionth", () => {
    // 1mm × 1mm × 1 = 0.000001 m² exactly; 0.7mm×1mm = 0.0000007 → 1 micro
    expect(
      computeGeometryQuantity({
        mode: "area",
        dims: [d("0.7", "mm"), d("1", "mm")],
        parts: "1",
        wastePercent: "0",
      }),
    ).toEqual({ ok: true, micros: 1 });
    expect(
      computeGeometryQuantity({
        mode: "area",
        dims: [d("0.4", "mm"), d("1", "mm")],
        parts: "1",
        wastePercent: "0",
      }).ok,
    ).toBe(false);
  });
  it("board needs actual stock dimensions and never invents a sheet size", () => {
    expect(
      computeGeometryQuantity({
        mode: "board",
        dims: [d("122"), d("61")],
        parts: "1",
        wastePercent: "0",
      }).ok,
    ).toBe(false);
    const board: [ReturnType<typeof d>, ReturnType<typeof d>] = [
      d("244"),
      d("122"),
    ];
    expect(
      computeGeometryQuantity({
        mode: "board",
        dims: [d("122"), d("61")],
        parts: "1",
        wastePercent: "0",
        board,
      }),
    ).toEqual({ ok: true, micros: 250_000 });
    expect(
      computeGeometryQuantity({
        mode: "board",
        dims: [d("122"), d("61")],
        parts: "5",
        wastePercent: "0",
        board,
        boardRounding: "whole",
      }),
    ).toEqual({ ok: true, micros: 2_000_000 });
  });
  it("rejects zero, negative, empty, oversize and limits", () => {
    for (const v of ["0", "-5", "", "abc", "1.2345", "10001"]) {
      expect(
        computeGeometryQuantity({
          mode: "length",
          dims: [d(v)],
          parts: "1",
          wastePercent: "0",
        }).ok,
      ).toBe(false);
    }
    expect(
      computeGeometryQuantity({
        mode: "length",
        dims: [d("1")],
        parts: "0",
        wastePercent: "0",
      }).ok,
    ).toBe(false);
    expect(
      computeGeometryQuantity({
        mode: "length",
        dims: [d("1")],
        parts: "1",
        wastePercent: "",
      }).ok,
    ).toBe(false);
    expect(
      computeGeometryQuantity({
        mode: "length",
        dims: [d("1")],
        parts: "1",
        wastePercent: "1000.01",
      }).ok,
    ).toBe(false);
    expect(
      computeGeometryQuantity({
        mode: "volume",
        dims: [d("100", "m"), d("100", "m"), d("100", "m")],
        parts: "10000",
        wastePercent: "0",
      }).ok,
    ).toBe(false);
  });
  it("is computed from its own inputs so applying twice does not compound waste", () => {
    const input = {
      mode: "length" as const,
      dims: [d("100")],
      parts: "1",
      wastePercent: "10",
    };
    const a = computeGeometryQuantity(input);
    const b = computeGeometryQuantity(input);
    expect(a).toEqual(b);
    expect(a).toEqual({ ok: true, micros: 1_100_000 });
  });
  it("formatted result round-trips through the recipe quantity parser", () => {
    for (const m of [1, 542_250, 1_188_000, 7_500_000, 123_456_789])
      expect(parseCostQuantity(formatQuantityMicros(m))).toBe(m);
  });
});
