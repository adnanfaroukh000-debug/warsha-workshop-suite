import type { CostMaterial, PieceRecipe } from "./piece-cost-api";
import { EXPENSE_LABELS, type CostExpenses } from "./costing";
import { formatQuantityMicros } from "./wood-geometry";

export type DraftLine = { id: string; quantity: string; version: number };
/** Saved detailed recipes in the SAME company, excluding the target piece. */
export function copyCandidates(
  recipes: PieceRecipe[],
  companyId: string,
  targetKey: number,
) {
  return recipes.filter(
    (r) => r.company_id === companyId && r.item_key !== targetKey,
  );
}
/**
 * Copy a source recipe into a draft: material IDs, quantities and expenses only (never selling price).
 * Lines are rebased to the CURRENT material version; deleted or unit-changed materials are skipped and named.
 */
export function copyRecipeToDraft(
  source: PieceRecipe,
  materials: CostMaterial[],
  companyId: string,
) {
  if (source.company_id !== companyId)
    throw new Error("لا يمكن النسخ من شركة أخرى");
  const lines: DraftLine[] = [];
  const skipped: string[] = [];
  for (const l of source.lines) {
    const m = materials.find(
      (m) => m.id === l.material_id && m.company_id === companyId,
    );
    if (!m || m.unit !== l.unit) skipped.push(l.material_name ?? "خامة محذوفة");
    else
      lines.push({
        id: m.id,
        quantity: formatQuantityMicros(l.quantity_micros),
        version: m.version,
      });
  }
  const money = Object.fromEntries(
    (Object.keys(EXPENSE_LABELS) as (keyof CostExpenses)[]).map((k) => [
      k,
      String((source.expenses[k] ?? 0) / 100),
    ]),
  ) as Record<keyof CostExpenses, string>;
  return { lines, money, skipped };
}
