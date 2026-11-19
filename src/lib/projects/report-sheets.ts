/** Real .xlsx export. Every user/server text is an explicit String cell (never Formula); money is numeric EGP from integer piastres; unknown is a visible text cell. */
import type { Cell, Row, SheetData } from "write-excel-file/universal";
import { piastresToDecimal } from "@/lib/money";
import { COST_UNIT_LABELS, EXPENSE_LABELS } from "@/lib/costing";
import { COST_SOURCE_LABELS, supplierLabel, type PieceReport, type ProjectRevision, type RecipeEvidence } from "./model";

export const UNKNOWN = "غير معروفة";
const MONEY_FORMAT = "#,##0.00";
export const text = (v: string): Cell => ({ type: String, value: v });
export const head = (v: string): Cell => ({ type: String, value: v, fontWeight: "bold" });
export const egp = (piastres: number | null): Cell => (piastres === null ? text(UNKNOWN) : { type: Number, value: Number(piastresToDecimal(piastres)), format: MONEY_FORMAT });
const num = (n: number, format = "0"): Cell => ({ type: Number, value: n, format });
const qty = (micros: number): Cell => num(micros / 1_000_000, "0.######");
const basisLabel = (b: string) => (b === "fictional_default" ? "سعر افتراضي أصلي خيالي غير معتمد" : b === "override" ? "سعر محفوظ للشركة" : "لم يُحدد سعر بيع");

function recipeRows(r: RecipeEvidence, heading: string): Row[] {
  const rows: Row[] = [[head(heading)], [head("الخامة"), head("الوحدة"), head("الكمية"), head("سعر الوحدة (ج.م)"), head("إصدار الخامة"), head("القيمة (ج.م)")]];
  for (const l of r.lines) rows.push([text(l.material_name), text(COST_UNIT_LABELS[l.unit]), qty(l.quantity_micros), egp(l.price_piastres), num(l.material_version), egp(Number((BigInt(l.quantity_micros) * BigInt(l.price_piastres) * 2n + 1_000_000n) / 2_000_000n))]);
  for (const [k, label] of Object.entries(EXPENSE_LABELS)) rows.push([text(label), text(""), text(""), text(""), text(""), egp(r.expenses[k as keyof typeof EXPENSE_LABELS])]);
  return rows;
}

export function projectSheet(rev: ProjectRevision, companyName: string): SheetData {
  const rows: Row[] = [
    [head("تقرير تكلفة مشروع — نسخة محفوظة ثابتة")], [text("الشركة"), text(companyName)], [text("المشروع"), text(rev.name)], [text("الإصدار"), num(rev.version)],
    [text("تاريخ الحفظ"), text(rev.created_at)], [text("المورد"), text(supplierLabel(rev.supplier_key))], [text("ملاحظات"), text(rev.notes ?? "")],
    [text("القيم ملتقطة وقت حفظ هذا الإصدار ولا تتغير بتغير الأسعار لاحقًا.")], [],
    [head("القطعة"), head("الكمية"), head("مصدر التكلفة"), head("تكلفة الوحدة (ج.م)"), head("إجمالي التكلفة (ج.م)"), head("سعر البيع للوحدة (ج.م)"), head("إجمالي البيع (ج.م)"), head("أساس سعر البيع")],
  ];
  for (const l of rev.lines) rows.push([text(l.name), num(l.quantity), text(COST_SOURCE_LABELS[l.cost_source]), egp(l.unit_cost_piastres), egp(l.line_cost_piastres), egp(l.unit_selling_piastres), egp(l.line_selling_piastres), text(basisLabel(l.selling_basis))]);
  rows.push([], [head("إجمالي التكلفة"), egp(rev.cost_total_piastres)], [text("المعروف من التكلفة"), egp(rev.cost_known_piastres)], [text("أسطر تكلفة غير معروفة"), num(rev.cost_unknown_count)],
    [head("إجمالي البيع"), egp(rev.selling_total_piastres)], [text("المعروف من البيع"), egp(rev.selling_known_piastres)], [text("أسطر بيع غير معروفة"), num(rev.selling_unknown_count)]);
  for (const l of rev.lines) if (l.evidence?.kind === "recipe") rows.push([], ...recipeRows(l.evidence, `تفاصيل ${l.name} — وصفة إصدار ${l.evidence.version} بأسعار الخامات وقت حفظ المشروع`));
    else if (l.evidence?.kind === "declared_pdf") rows.push([], [head(`${l.name} — تكلفة مستوردة من PDF`)], [text("الملف"), text(l.evidence.filename)], [text("الصفحة"), num(l.evidence.source_page)], [text("تاريخ الاستيراد"), text(l.evidence.imported_at)]);
  return rows;
}

export function pieceSheet(p: PieceReport, companyName: string): SheetData {
  const rows: Row[] = [[head("تقرير تكلفة قطعة")], [text("الشركة"), text(companyName)], [text("القطعة"), text(p.name)], [text("وقت القراءة"), text(p.observed_at)], [],
    [head("سعر البيع (ج.م)"), egp(p.selling_piastres)], [text("أساس سعر البيع"), text(basisLabel(p.selling_basis))], [text("إصدار سعر البيع"), num(p.selling_version)], []];
  if (p.recipe) rows.push([head("تكلفة التصنيع الحالية (ج.م)"), egp(p.recipe.current_total_piastres)], [text("إجمالي آخر حفظ — تاريخي (ج.م)"), egp(p.recipe.historical_total_piastres)], [text("إصدار الوصفة"), num(p.recipe.version)], [text("تاريخ حفظ الوصفة"), text(p.recipe.saved_at)], ...recipeRows(p.recipe, "التفاصيل محسوبة الآن بأسعار الخامات الحالية"));
  else rows.push([head("تكلفة التصنيع"), text("لم تُحسب بعد")]);
  rows.push([]);
  if (p.declared) rows.push([head("تكلفة مستوردة من PDF (ج.م)"), egp(p.declared.cost_piastres)], [text("الملف"), text(p.declared.filename)], [text("الصفحة"), num(p.declared.source_page)], [text("تاريخ الاستيراد"), text(p.declared.imported_at)], [text("إجمالي مُعلن، ليس تفاصيل تصنيع")]);
  else rows.push([head("تكلفة مستوردة من PDF"), text("لا توجد")]);
  return rows;
}

export async function sheetToXlsxBlob(data: SheetData, sheet: string): Promise<Blob> {
  const { default: writeXlsxFile } = await import("write-excel-file/universal");
  return writeXlsxFile(data, { sheet, rightToLeft: true, columns: [{ width: 34 }, { width: 14 }, { width: 22 }, { width: 18 }, { width: 18 }, { width: 18 }, { width: 18 }, { width: 30 }] }, { fontFamily: "Arial" }).toBlob();
}
export function safeFilename(base: string): string {
  return (base.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/^[=+\-@\s.]+/, "").trim().slice(0, 80) || "report") + ".xlsx";
}
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob); const a = document.createElement("a");
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
