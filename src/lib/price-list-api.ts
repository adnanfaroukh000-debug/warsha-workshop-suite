import { safeError } from "./safe-errors";
import { externalSupabase } from "@/integrations/external/client";
import { parsePriceOverride, type PriceOverride } from "./price-list-prices";

function checkError(error: { message: string; hint?: string | null } | null) {
  if (!error) return;
  throw safeError(error);
}

export async function listPriceOverrides(
  companyId: string,
  signal?: AbortSignal,
): Promise<PriceOverride[]> {
  let query = externalSupabase.rpc("list_price_list_prices", {
    _company: companyId,
  });
  if (signal) query = query.abortSignal(signal);
  const { data, error } = await query;
  checkError(error);
  if (!Array.isArray(data)) throw new Error("تعذّر قراءة قائمة الأسعار");
  const rows = data.map((row: unknown) => parsePriceOverride(row, companyId));
  if (new Set(rows.map((r) => r.item_key)).size !== rows.length)
    throw new Error("استجابة أسعار مكررة");
  if (
    Array.from({ length: 26 }, (_, i) => i + 1).some(
      (k) => !rows.some((r) => r.item_key === k),
    )
  )
    throw new Error("تعذّر قراءة جميع الأسعار؛ أعد المحاولة");
  return rows;
}

export async function saveListPrice(
  companyId: string,
  itemKey: number,
  price: number,
  version: number,
) {
  const { data, error } = await externalSupabase.rpc("set_price_list_price", {
    _company: companyId,
    _item_key: itemKey,
    _price: price,
    _expected_version: version,
  });
  checkError(error);
  const row = parsePriceOverride(data, companyId);
  if (
    row.item_key !== itemKey ||
    row.price_piastres !== price ||
    row.version !== version + 1
  ) {
    throw new Error("تعذّر تأكيد السعر المحفوظ؛ أعد تحميل القائمة");
  }
  return row;
}
