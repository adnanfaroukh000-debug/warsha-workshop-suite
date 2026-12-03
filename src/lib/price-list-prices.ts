import { parseEgpToPiastres } from "./costing";

export const MAX_LIST_PRICE = 10_000_000_000;
export type PriceOverride = {
  company_id: string;
  item_key: number;
  price_piastres: number;
  version: number;
  updated_at: string;
  updated_by: string;
};

export function parseListPrice(raw: string): number | null {
  const value = parseEgpToPiastres(raw);
  return value !== null && value <= MAX_LIST_PRICE ? value : null;
}

export function parsePriceOverride(
  raw: unknown,
  companyId: string,
): PriceOverride {
  if (!raw || typeof raw !== "object") throw new Error("استجابة سعر غير صالحة");
  const row = raw as Record<string, unknown>;
  const price =
    typeof row["price_piastres"] === "string" &&
    /^\d+$/.test(row["price_piastres"])
      ? Number(row["price_piastres"])
      : row["price_piastres"];
  if (
    row["company_id"] !== companyId ||
    typeof row["item_key"] !== "number" ||
    !Number.isInteger(row["item_key"]) ||
    row["item_key"] < 1 ||
    row["item_key"] > 2147483647 ||
    typeof price !== "number" ||
    !Number.isSafeInteger(price) ||
    price < 0 ||
    price > MAX_LIST_PRICE ||
    typeof row["version"] !== "number" ||
    !Number.isInteger(row["version"]) ||
    row["version"] < 0 ||
    row["version"] > 2147483647 ||
    typeof row["updated_at"] !== "string" ||
    typeof row["updated_by"] !== "string"
  ) {
    throw new Error("استجابة سعر غير صالحة؛ أعد تحميل القائمة");
  }
  return {
    company_id: companyId,
    item_key: row["item_key"],
    price_piastres: price,
    version: row["version"],
    updated_at: row["updated_at"],
    updated_by: row["updated_by"],
  };
}

export const priceListKey = (companyId: string) =>
  ["price-list-prices", companyId] as const;
