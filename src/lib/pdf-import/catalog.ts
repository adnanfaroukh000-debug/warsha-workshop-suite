import { externalSupabase } from "@/integrations/external/client";
import { safeError } from "@/lib/safe-errors";
import { PRICE_LIST } from "@/lib/price-list";
export type CatalogPiece = { key: number; name: string; imageUrl?: string };
export type DeclaredCost = {
  item_key: number;
  version: number;
  cost_piastres: number;
  filename: string;
  source_page: number;
  created_at: string;
};
export type ImportReceipt = {
  company_id: string;
  request_id: string;
  rows: {
    item_key: number;
    name: string;
    selling_piastres: number;
    cost_piastres: number;
  }[];
  created_at: string;
};
export type PdfCatalog = {
  pieces: CatalogPiece[];
  declared: DeclaredCost[];
  batches: ImportReceipt[];
};
export const pdfCatalogKey = (company: string) =>
  ["pdf-piece-catalog", company] as const;
export async function readPdfCatalog(
  company: string,
  signal?: AbortSignal,
): Promise<PdfCatalog> {
  let q = externalSupabase.rpc("list_pdf_piece_catalog", { _company: company });
  if (signal) q = q.abortSignal(signal);
  const { data, error } = await q;
  if (error) throw safeError(error);
  if (
    !data ||
    data.company_id !== company ||
    !Array.isArray(data.pieces) ||
    !Array.isArray(data.declared) ||
    !Array.isArray(data.batches)
  )
    throw new Error("تعذّر تأكيد دليل القطع");
  const seen = new Set<number>();
  const pieces = data.pieces.map((r: Record<string, unknown>) => {
    if (
      r["company_id"] !== company ||
      typeof r["item_key"] !== "number" ||
      !Number.isInteger(r["item_key"]) ||
      r["item_key"] <= 26 ||
      r["item_key"] > 2147483647 ||
      typeof r["name"] !== "string" ||
      !r["name"].trim() ||
      seen.has(r["item_key"])
    )
      throw new Error("قطعة غير صالحة للشركة");
    seen.add(r["item_key"]);
    return { key: r["item_key"], name: r["name"] };
  });
  const declared = data.declared.map(
    (r: DeclaredCost & { company_id: string }) => {
      if (
        r.company_id !== company ||
        !Number.isInteger(r.item_key) ||
        r.item_key < 1 ||
        (r.item_key > 26 && !seen.has(r.item_key)) ||
        !Number.isSafeInteger(Number(r.cost_piastres)) ||
        Number(r.cost_piastres) < 0 ||
        Number(r.cost_piastres) > 10_000_000_000 ||
        !Number.isInteger(r.version) ||
        r.version < 1 ||
        typeof r.filename !== "string" ||
        !Number.isInteger(r.source_page) ||
        r.source_page < 1 ||
        r.source_page > 20 ||
        !Number.isFinite(Date.parse(r.created_at))
      )
        throw new Error("تكلفة مستوردة غير صالحة");
      return { ...r, cost_piastres: Number(r.cost_piastres) };
    },
  );
  return {
    pieces: [...PRICE_LIST.map((p, i) => ({ ...p, key: i + 1 })), ...pieces],
    declared,
    batches: data.batches.map(
      (b: { company_id: string; receipt: ImportReceipt }) => {
        if (
          b.company_id !== company ||
          b.receipt?.company_id !== company ||
          !Array.isArray(b.receipt.rows) ||
          !Number.isFinite(Date.parse(b.receipt.created_at))
        )
          throw new Error("إيصال غير صالح للشركة");
        return b.receipt;
      },
    ),
  };
}
export type ImportRow = {
  item_key: number | null;
  name: string;
  cost_piastres: number;
  selling_piastres: number;
  cost_version: number;
  selling_version: number;
  page: number;
};
export async function commitPdfImport(
  company: string,
  request: string,
  hash: string,
  filename: string,
  rows: ImportRow[],
): Promise<ImportReceipt> {
  const { data, error } = await externalSupabase.rpc(
    "commit_pdf_price_import",
    {
      _company: company,
      _request: request,
      _hash: hash,
      _filename: filename,
      _rows: rows,
    },
  );
  if (error) throw safeError(error);
  if (
    data?.company_id !== company ||
    data?.request_id !== request ||
    !Array.isArray(data.rows) ||
    data.rows.length !== rows.length
  )
    throw new Error("لم نؤكد إيصال الحفظ؛ تحقق من السجل قبل إعادة المحاولة");
  return data;
}
