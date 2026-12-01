/**
 * Exact dimension → quantity helper for detailed recipes.
 * All arithmetic is BigInt over nanometres; one half-up rounding to millionth units at the end.
 * Never converts between boards, metres, kg or litres: the material's own unit decides the mode.
 */
import type { CostUnit } from "./costing";

export type LengthUnit = "mm" | "cm" | "m";
export type GeometryMode = "length" | "area" | "volume" | "board";
export const LENGTH_UNIT_LABELS: Record<LengthUnit, string> = {
  mm: "مم",
  cm: "سم",
  m: "م",
};
const NM: Record<LengthUnit, bigint> = {
  mm: 1_000_000n,
  cm: 10_000_000n,
  m: 1_000_000_000n,
};
const MAX_QTY_MICROS = 100_000_000_000n;
const MAX_DIM_NM = 100n * 1_000_000_000n; // 100 m per dimension
const MAX_PARTS = 10_000n;
const MAX_WASTE_HUNDREDTHS = 100_000n; // 1000 %

export function geometryModeFor(unit: CostUnit): GeometryMode | null {
  return unit === "linear_m"
    ? "length"
    : unit === "m2"
      ? "area"
      : unit === "m3"
        ? "volume"
        : unit === "board"
          ? "board"
          : null;
}
/** Dimensions each finished part needs (stock-board dimensions are extra for "board"). */
export const PART_DIMENSIONS: Record<GeometryMode, number> = {
  length: 1,
  area: 2,
  volume: 3,
  board: 2,
};

function normalizeDigits(raw: string) {
  return raw
    .trim()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[٫,]/g, ".");
}
/** Decimal with at most `places` fraction digits → scaled BigInt, or null. */
function parseScaled(raw: string, places: number): bigint | null {
  const v = normalizeDigits(raw);
  if (!new RegExp(`^\\d{1,9}(\\.\\d{1,${places}})?$`).test(v)) return null;
  const [w = "0", f = ""] = v.split(".");
  return (
    BigInt(w) * 10n ** BigInt(places) + BigInt(f.padEnd(places, "0") || "0")
  );
}
/** Length in nanometres; positive and ≤ 100 m. */
export function parseLengthNm(raw: string, unit: LengthUnit): bigint | null {
  const scaled = parseScaled(raw, 3);
  if (scaled === null || scaled <= 0n) return null;
  const nm = (scaled * NM[unit]) / 1000n;
  return nm > 0n && nm <= MAX_DIM_NM ? nm : null;
}
export function parseParts(raw: string): bigint | null {
  const v = normalizeDigits(raw);
  if (!/^\d{1,5}$/.test(v)) return null;
  const n = BigInt(v);
  return n >= 1n && n <= MAX_PARTS ? n : null;
}
/** Added waste percent in hundredths (0–1000 %, two decimals). Empty = invalid, explicit 0 allowed. */
export function parseWastePercent(raw: string): bigint | null {
  const p = parseScaled(raw, 2);
  return p !== null && p <= MAX_WASTE_HUNDREDTHS ? p : null;
}

export type Dim = { value: string; unit: LengthUnit };
export type GeometryInput = {
  mode: GeometryMode;
  dims: Dim[];
  parts: string;
  wastePercent: string;
  /** board mode only: actual stock board length × width supplied by the user */
  board?: [Dim, Dim];
  /** board mode only: "fraction" keeps the estimated fraction; "whole" rounds UP to whole boards */
  boardRounding?: "fraction" | "whole";
};
export type GeometryResult =
  { ok: true; micros: number } | { ok: false; error: string };

export function computeGeometryQuantity(input: GeometryInput): GeometryResult {
  const need = PART_DIMENSIONS[input.mode];
  if (input.dims.length !== need) return { ok: false, error: "أبعاد ناقصة" };
  const dims = input.dims.map((d) => parseLengthNm(d.value, d.unit));
  if (dims.some((d) => d === null))
    return {
      ok: false,
      error: "أدخل أبعادًا موجبة حتى 100 م بثلاث منازل عشرية كحد أقصى",
    };
  const parts = parseParts(input.parts);
  if (parts === null)
    return { ok: false, error: "عدد الأجزاء عدد صحيح من 1 إلى 10000" };
  const waste = parseWastePercent(input.wastePercent);
  if (waste === null)
    return { ok: false, error: "نسبة الهالك من 0 إلى 1000٪ بمنزلتين عشريتين" };
  const numer =
    (dims as bigint[]).reduce((a, b) => a * b, 1n) *
    parts *
    (10_000n + waste) *
    1_000_000n;
  let denom = 10_000n;
  if (input.mode === "board") {
    if (!input.board) return { ok: false, error: "أدخل طول وعرض اللوح الفعلي" };
    const b = input.board.map((d) => parseLengthNm(d.value, d.unit));
    if (b.some((d) => d === null))
      return { ok: false, error: "أدخل طول وعرض اللوح الفعلي بقيم موجبة" };
    denom *= (b[0] as bigint) * (b[1] as bigint);
  } else {
    denom *= 1_000_000_000n ** BigInt(need);
  }
  let micros: bigint;
  if (input.mode === "board" && input.boardRounding === "whole") {
    const unitDen = denom * 1_000_000n;
    micros = ((numer + unitDen - 1n) / unitDen) * 1_000_000n;
  } else {
    micros = (2n * numer + denom) / (2n * denom); // single half-up rounding
  }
  if (micros <= 0n)
    return { ok: false, error: "الكمية الناتجة أصغر من 0.000001 من الوحدة" };
  if (micros > MAX_QTY_MICROS)
    return { ok: false, error: "الكمية الناتجة تتجاوز الحد المسموح" };
  return { ok: true, micros: Number(micros) };
}

/** Millionth units → plain decimal string accepted by parseCostQuantity. */
export function formatQuantityMicros(micros: number): string {
  const whole = Math.floor(micros / 1_000_000);
  const frac = String(micros % 1_000_000)
    .padStart(6, "0")
    .replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : String(whole);
}
