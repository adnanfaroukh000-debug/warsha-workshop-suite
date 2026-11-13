/**
 * Piece-costing math. All money is integer piastres (1 EGP = 100 piastres)
 * so totals never drift with floating point. Quantities are whole units in this trial.
 */

export type MaterialLine = {
  /** quantity of the material used for ONE piece (whole units) */
  qtyPerPiece: number;
  /** cost of one unit of the material, in piastres */
  unitCostPiastres: number;
};

export type PieceCostInput = {
  materials: MaterialLine[];
  laborPiastres: number;
  packagingPiastres: number;
  transportPiastres: number;
  otherOverheadPiastres: number;
  sellingPricePiastres: number;
};

export type PieceCostResult = {
  materialsPiastres: number;
  laborPiastres: number;
  overheadPiastres: number;
  unitCostPiastres: number;
  sellingPricePiastres: number;
  /** expected (not realized) profit per piece = price − unit cost */
  expectedProfitPiastres: number;
  /** profit ÷ revenue; null when price is 0 */
  marginRatio: number | null;
};

function assertWhole(n: number, label: string) {
  if (!Number.isInteger(n) || n < 0) throw new Error(`${label} must be a non-negative integer`);
}

export function computePieceCost(input: PieceCostInput): PieceCostResult {
  let materials = 0;
  for (const line of input.materials) {
    assertWhole(line.qtyPerPiece, "qtyPerPiece");
    assertWhole(line.unitCostPiastres, "unitCostPiastres");
    materials += line.qtyPerPiece * line.unitCostPiastres;
  }
  assertWhole(input.laborPiastres, "laborPiastres");
  assertWhole(input.packagingPiastres, "packagingPiastres");
  assertWhole(input.transportPiastres, "transportPiastres");
  assertWhole(input.otherOverheadPiastres, "otherOverheadPiastres");
  assertWhole(input.sellingPricePiastres, "sellingPricePiastres");

  const overhead = input.packagingPiastres + input.transportPiastres + input.otherOverheadPiastres;
  const unitCost = materials + input.laborPiastres + overhead;
  const profit = input.sellingPricePiastres - unitCost;
  return {
    materialsPiastres: materials,
    laborPiastres: input.laborPiastres,
    overheadPiastres: overhead,
    unitCostPiastres: unitCost,
    sellingPricePiastres: input.sellingPricePiastres,
    expectedProfitPiastres: profit,
    marginRatio: input.sellingPricePiastres > 0 ? profit / input.sellingPricePiastres : null,
  };
}

/**
 * Share of a value pool for a quantity (weighted-average costing).
 * Taking the whole remaining stock returns the whole remaining value, so no piastre is lost.
 * Mirrors public._pool_share in the database draft.
 */
export function poolShare(valuePiastres: number, qty: number, stock: number): number {
  if (stock <= 0 || qty <= 0) return 0;
  if (qty >= stock) return valuePiastres;
  return Math.round((valuePiastres * qty) / stock);
}

/**
 * Parse a user-typed EGP amount ("12", "12.5", "١٢٫٥٠") into integer piastres.
 * Returns null for empty/invalid input or more than 2 decimals.
 */
export function parseEgpToPiastres(raw: string): number | null {
  const normalized = raw
    .trim()
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[٫,]/g, ".");
  if (!/^\d{1,9}(\.\d{1,2})?$/.test(normalized)) return null;
  const [whole, frac = ""] = normalized.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

/** Parse a whole-unit quantity; null if not a non-negative integer. */
export function parseWholeQty(raw: string): number | null {
  const normalized = raw.trim().replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  if (!/^\d{1,7}$/.test(normalized)) return null;
  return Number(normalized);
}
