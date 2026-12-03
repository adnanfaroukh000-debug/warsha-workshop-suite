/** One shared definition of a piece's detailed-cost status (overview, table and cards). */
export const COST_FILTERS = [
  "all",
  "calculated",
  "missing",
  "changed",
] as const;
export type CostFilter = (typeof COST_FILTERS)[number];
export const COST_FILTER_LABELS: Record<CostFilter, string> = {
  all: "كل القطع",
  calculated: "قطع حُسبت تكلفتها",
  missing: "قطع لم تُحسب بعد",
  changed: "قطع تغيّرت خاماتها منذ الحفظ",
};
export function parseCostFilter(value: unknown): CostFilter {
  return typeof value === "string" &&
    (COST_FILTERS as readonly string[]).includes(value)
    ? (value as CostFilter)
    : "all";
}
/** A PDF-declared total is NOT a detailed calculation: only saved recipes count as calculated. */
export function matchesCostFilter(
  filter: CostFilter,
  recipe: { materials_changed: boolean } | undefined,
): boolean {
  if (filter === "calculated") return !!recipe;
  if (filter === "missing") return !recipe;
  if (filter === "changed") return !!recipe?.materials_changed;
  return true;
}
export function countByFilter(
  keys: number[],
  recipes: { item_key: number; materials_changed: boolean }[],
) {
  const byKey = new Map(recipes.map((r) => [r.item_key, r]));
  const counts = { all: 0, calculated: 0, missing: 0, changed: 0 } as Record<
    CostFilter,
    number
  >;
  for (const k of keys)
    for (const f of COST_FILTERS)
      if (matchesCostFilter(f, byKey.get(k))) counts[f]++;
  return counts;
}
export function parseNameSearch(value: unknown): string {
  return typeof value === "string" ? value.slice(0, 100) : "";
}
