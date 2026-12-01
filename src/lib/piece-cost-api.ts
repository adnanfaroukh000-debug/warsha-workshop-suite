import { externalSupabase } from "@/integrations/external/client";
import { safeError } from "./safe-errors";
import {
  COST_UNITS,
  EXPENSE_LABELS,
  type CostUnit,
  type CostExpenses,
} from "./costing";

export type CostMaterial = {
  id: string;
  company_id: string;
  name: string;
  unit: CostUnit;
  price_piastres: number;
  version: number;
  updated_at: string;
  referenced: boolean;
  /** Optional supplier metadata (Phase C). `undefined` = backend does not report it yet. Not evidence of a purchase. */
  supplier_key?: "jotun" | null;
};
export type RecipeLine = {
  material_id: string;
  material_version: number;
  quantity_micros: number;
  unit: CostUnit;
  material_name?: string;
  price_piastres?: number;
};
export type PieceRecipe = {
  company_id: string;
  item_key: number;
  version: number;
  lines: RecipeLine[];
  expenses: CostExpenses;
  snapshot_total_piastres: number;
  current_total_piastres: number;
  materials_changed: boolean;
  updated_at: string;
};
export type PriceEvent = {
  id: number;
  company_id: string;
  kind: "selling" | "material" | "reported_cost";
  entity_key: string;
  previous_piastres: number;
  new_piastres: number;
  direction: "increase" | "decrease";
  created_at: string;
};
export const costingKey = (company: string, section: string) =>
  ["piece-costing", company, section] as const;
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error("تعذّر تأكيد بيانات التكلفة");
  return value as Record<string, unknown>;
}
function integer(value: unknown, max = 10_000_000_000, min = 0): number {
  const n =
    typeof value === "string" && /^\d+$/.test(value) ? Number(value) : value;
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < min || n > max)
    throw new Error("قيمة تكلفة غير صالحة");
  return n;
}
function text(value: unknown): string {
  if (typeof value !== "string") throw new Error("بيانات تكلفة غير صالحة");
  return value;
}
function unit(value: unknown): CostUnit {
  if (!COST_UNITS.includes(value as CostUnit))
    throw new Error("وحدة غير صالحة");
  return value as CostUnit;
}
export function parseCostMaterial(
  value: unknown,
  company: string,
): CostMaterial {
  const r = object(value);
  if (r["company_id"] !== company || typeof r["referenced"] !== "boolean")
    throw new Error("بيانات شركة غير صالحة");
  return {
    id: text(r["id"]),
    company_id: company,
    name: text(r["name"]),
    unit: unit(r["unit"]),
    price_piastres: integer(r["price_piastres"]),
    version: integer(r["version"], 2147483647, 1),
    updated_at: text(r["updated_at"]),
    referenced: r["referenced"],
    ...(Object.hasOwn(r, "supplier_key")
      ? { supplier_key: supplierKey(r["supplier_key"]) }
      : {}),
  };
}
function supplierKey(v: unknown): "jotun" | null {
  if (v === null) return null;
  if (v === "jotun") return "jotun";
  throw new Error("بيانات مورد غير صالحة");
}
export function parsePieceRecipe(value: unknown, company: string): PieceRecipe {
  const r = object(value);
  if (
    r["company_id"] !== company ||
    !Array.isArray(r["lines"]) ||
    typeof r["materials_changed"] !== "boolean"
  )
    throw new Error("بيانات وصفة غير صالحة");
  const e = object(r["expenses"]);
  const expenses = Object.fromEntries(
    Object.keys(EXPENSE_LABELS).map((key) => [key, integer(e[key])]),
  ) as CostExpenses;
  const lines = r["lines"].map((value) => {
    const l = object(value);
    return {
      material_id: text(l["material_id"]),
      material_name: text(l["material_name"]),
      unit: unit(l["unit"]),
      material_version: integer(l["material_version"], 2147483647, 1),
      quantity_micros: integer(l["quantity_micros"], 100_000_000_000, 1),
      price_piastres: integer(l["price_piastres"]),
    };
  });
  return {
    company_id: company,
    item_key: integer(r["item_key"], 2147483647, 1),
    version: integer(r["version"], 2147483647, 1),
    lines,
    expenses,
    snapshot_total_piastres: integer(r["snapshot_total_piastres"]),
    current_total_piastres: integer(r["current_total_piastres"]),
    materials_changed: r["materials_changed"],
    updated_at: text(r["updated_at"]),
  };
}
async function rpc(
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal,
): Promise<unknown> {
  let q = externalSupabase.rpc(name, args);
  if (signal) q = q.abortSignal(signal);
  const { data, error } = await q;
  if (error) throw safeError(error);
  return data;
}
export async function listCostMaterials(
  company: string,
  signal?: AbortSignal,
): Promise<CostMaterial[]> {
  const data = await rpc("list_cost_materials", { _company: company }, signal);
  if (!Array.isArray(data)) throw new Error("تعذّر تحميل الخامات");
  return data.map((r) => parseCostMaterial(r, company));
}
export async function listPieceRecipes(
  company: string,
  signal?: AbortSignal,
): Promise<PieceRecipe[]> {
  const data = await rpc("list_piece_costs", { _company: company }, signal);
  if (!Array.isArray(data)) throw new Error("تعذّر تحميل التكاليف");
  const rows = data.map((r) => parsePieceRecipe(r, company));
  if (new Set(rows.map((r) => r.item_key)).size !== rows.length)
    throw new Error("بيانات وصفة مكررة");
  return rows;
}
/**
 * Saves a material. `supplier` is passed only when the user changed the supplier link: then the extended
 * `set_cost_material_supplier` wrapper runs (one version step). Otherwise the unchanged legacy RPC runs,
 * which preserves any existing link server-side.
 */
export async function saveCostMaterial(
  company: string,
  id: string,
  name: string,
  u: CostUnit,
  price: number,
  version: number,
  supplier?: "jotun" | null,
): Promise<CostMaterial> {
  const args = {
    _company: company,
    _id: id,
    _name: name,
    _unit: u,
    _price: price,
    _expected_version: version,
  };
  const row = parseCostMaterial(
    supplier === undefined
      ? await rpc("set_cost_material", args)
      : await rpc("set_cost_material_supplier", {
          ...args,
          _supplier: supplier,
        }),
    company,
  );
  if (
    row.id !== id ||
    row.price_piastres !== price ||
    row.version !== version + 1 ||
    (supplier !== undefined && row.supplier_key !== supplier)
  )
    throw new Error("تعذّر تأكيد الخامة المحفوظة");
  return row;
}
export async function savePieceRecipe(
  company: string,
  key: number,
  version: number,
  lines: RecipeLine[],
  expenses: CostExpenses,
): Promise<PieceRecipe> {
  const row = parsePieceRecipe(
    await rpc("set_piece_cost", {
      _company: company,
      _item_key: key,
      _expected_version: version,
      _lines: lines.map(
        ({ material_id, material_version, quantity_micros, unit }) => ({
          material_id,
          material_version,
          quantity_micros,
          unit,
        }),
      ),
      _expenses: expenses,
    }),
    company,
  );
  if (row.item_key !== key || row.version !== version + 1)
    throw new Error("تعذّر تأكيد التكلفة المحفوظة");
  return row;
}
export async function deleteCostMaterial(
  company: string,
  id: string,
  version: number,
): Promise<void> {
  const result = object(
    await rpc("delete_cost_material", {
      _company: company,
      _id: id,
      _expected_version: version,
    }),
  );
  if (
    result["company_id"] !== company ||
    result["id"] !== id ||
    result["deleted"] !== true
  )
    throw new Error("تعذّر تأكيد حذف الخامة؛ حدّث القائمة قبل المحاولة مجددًا");
}
export async function listCostPriceEvents(
  company: string,
  signal?: AbortSignal,
): Promise<PriceEvent[]> {
  const data = await rpc(
    "list_cost_price_events",
    { _company: company },
    signal,
  );
  if (!Array.isArray(data)) throw new Error("تعذّر تحميل سجل الأسعار");
  return data.map((value) => {
    const r = object(value);
    if (
      r["company_id"] !== company ||
      !["selling", "material", "reported_cost"].includes(String(r["kind"])) ||
      !["increase", "decrease"].includes(String(r["direction"]))
    )
      throw new Error("سجل سعر غير صالح");
    return {
      id: integer(r["id"], Number.MAX_SAFE_INTEGER, 1),
      company_id: company,
      kind: r["kind"] as PriceEvent["kind"],
      entity_key: text(r["entity_key"]),
      previous_piastres: integer(r["previous_piastres"]),
      new_piastres: integer(r["new_piastres"]),
      direction: r["direction"] as PriceEvent["direction"],
      created_at: text(r["created_at"]),
    };
  });
}
