/** Real .xlsx export. Every user/server text is an explicit String cell (never Formula); money is numeric EGP from integer piastres; unknown is a visible text cell. */
import type { Cell, Row, SheetData } from "write-excel-file/universal";
import { piastresToDecimal } from "@/lib/money";
import { COST_UNIT_LABELS, EXPENSE_LABELS } from "@/lib/costing";
import {
  COST_SOURCE_LABELS,
  supplierLabel,
  type PieceReport,
  type ProjectRevision,
  type RecipeEvidence,
} from "./model";
import { currentLanguage, translate as tr } from "@/lib/language";

export const UNKNOWN = "غير معروفة";
const MONEY_FORMAT = "#,##0.00";
export const text = (v: string): Cell => ({ type: String, value: v });
export const head = (v: string): Cell => ({
  type: String,
  value: v,
  fontWeight: "bold",
});
export const egp = (piastres: number | null): Cell =>
  piastres === null
    ? text(tr(UNKNOWN))
    : {
        type: Number,
        value: Number(piastresToDecimal(piastres)),
        format: MONEY_FORMAT,
      };
const num = (n: number, format = "0"): Cell => ({
  type: Number,
  value: n,
  format,
});
const qty = (micros: number): Cell => num(micros / 1_000_000, "0.######");
const basisLabel = (b: string) =>
  b === "fictional_default"
    ? tr("سعر افتراضي أصلي خيالي غير معتمد")
    : b === "override"
      ? tr("سعر محفوظ للشركة")
      : tr("لم يُحدد سعر بيع");

function recipeRows(r: RecipeEvidence, heading: string): Row[] {
  const rows: Row[] = [
    [head(heading)],
    [
      head(tr("الخامة")),
      head(tr("الوحدة")),
      head(tr("الكمية")),
      head(tr("سعر الوحدة (ج.م)")),
      head(tr("إصدار الخامة")),
      head(tr("القيمة (ج.م)")),
    ],
  ];
  for (const l of r.lines)
    rows.push([
      text(l.material_name),
      text(tr(COST_UNIT_LABELS[l.unit])),
      qty(l.quantity_micros),
      egp(l.price_piastres),
      num(l.material_version),
      egp(
        Number(
          (BigInt(l.quantity_micros) * BigInt(l.price_piastres) * 2n +
            1_000_000n) /
            2_000_000n,
        ),
      ),
    ]);
  for (const [k, label] of Object.entries(EXPENSE_LABELS))
    rows.push([
      text(tr(label)),
      text(""),
      text(""),
      text(""),
      text(""),
      egp(r.expenses[k as keyof typeof EXPENSE_LABELS]),
    ]);
  return rows;
}

export function projectSheet(
  rev: ProjectRevision,
  companyName: string,
): SheetData {
  const rows: Row[] = [
    [head(tr("تقرير تكلفة مشروع — نسخة محفوظة ثابتة"))],
    [text(tr("الشركة")), text(companyName)],
    [text(tr("المشروع")), text(rev.name)],
    [text(tr("الإصدار")), num(rev.version)],
    [text(tr("تاريخ الحفظ")), text(rev.created_at)],
    [text(tr("المورد")), text(tr(supplierLabel(rev.supplier_key)))],
    [text(tr("ملاحظات")), text(rev.notes ?? "")],
    ...(rev.customerName
      ? [[text(tr("اسم العميل")), text(rev.customerName)]]
      : []),
    ...(rev.projectType
      ? [[text(tr("نوع المشروع")), text(rev.projectType)]]
      : []),
    [
      text(
        tr("القيم ملتقطة وقت حفظ هذا الإصدار ولا تتغير بتغير الأسعار لاحقًا."),
      ),
    ],
    [],
    [
      head(tr("القطعة")),
      head(tr("الكمية")),
      head(tr("مصدر التكلفة")),
      head(tr("تكلفة الوحدة (ج.م)")),
      head(tr("إجمالي التكلفة (ج.م)")),
      head(tr("سعر البيع للوحدة (ج.م)")),
      head(tr("إجمالي البيع (ج.م)")),
      head(tr("أساس سعر البيع")),
    ],
  ];
  for (const l of rev.lines)
    rows.push([
      text([l.name, l.specification].filter(Boolean).join(" · ")),
      num(l.quantity),
      text(tr(COST_SOURCE_LABELS[l.cost_source])),
      egp(l.unit_cost_piastres),
      egp(l.line_cost_piastres),
      egp(l.unit_selling_piastres),
      egp(l.line_selling_piastres),
      text(basisLabel(l.selling_basis)),
    ]);
  rows.push(
    [],
    [head(tr("إجمالي التكلفة")), egp(rev.cost_total_piastres)],
    [text(tr("المعروف من التكلفة")), egp(rev.cost_known_piastres)],
    [text(tr("أسطر تكلفة غير معروفة")), num(rev.cost_unknown_count)],
    [head(tr("إجمالي البيع")), egp(rev.selling_total_piastres)],
    [text(tr("المعروف من البيع")), egp(rev.selling_known_piastres)],
    [text(tr("أسطر بيع غير معروفة")), num(rev.selling_unknown_count)],
  );
  for (const l of rev.lines)
    if (l.evidence?.kind === "recipe")
      rows.push(
        [],
        ...recipeRows(
          l.evidence,
          tr(
            "تفاصيل {0} — وصفة إصدار {1} بأسعار الخامات وقت حفظ المشروع",
            l.name,
            l.evidence.version,
          ),
        ),
      );
    else if (l.evidence?.kind === "declared_pdf")
      rows.push(
        [],
        [head(tr("{0} — تكلفة مستوردة من PDF", l.name))],
        [text(tr("الملف")), text(l.evidence.filename)],
        [text(tr("الصفحة")), num(l.evidence.source_page)],
        [text(tr("تاريخ الاستيراد")), text(l.evidence.imported_at)],
      );
  return rows;
}

export function pieceSheet(p: PieceReport, companyName: string): SheetData {
  const rows: Row[] = [
    [head(tr("تقرير تكلفة قطعة"))],
    [text(tr("الشركة")), text(companyName)],
    [text(tr("القطعة")), text(p.name)],
    [text(tr("وقت القراءة")), text(p.observed_at)],
    [],
    [head(tr("سعر البيع (ج.م)")), egp(p.selling_piastres)],
    [text(tr("أساس سعر البيع")), text(basisLabel(p.selling_basis))],
    [text(tr("إصدار سعر البيع")), num(p.selling_version)],
    [],
  ];
  if (p.recipe)
    rows.push(
      [
        head(tr("تكلفة التصنيع الحالية (ج.م)")),
        egp(p.recipe.current_total_piastres),
      ],
      [
        text(tr("إجمالي آخر حفظ — تاريخي (ج.م)")),
        egp(p.recipe.historical_total_piastres),
      ],
      [text(tr("إصدار الوصفة")), num(p.recipe.version)],
      [text(tr("تاريخ حفظ الوصفة")), text(p.recipe.saved_at)],
      ...recipeRows(
        p.recipe,
        tr("التفاصيل محسوبة الآن بأسعار الخامات الحالية"),
      ),
    );
  else rows.push([head(tr("تكلفة التصنيع")), text(tr("لم تُحسب بعد"))]);
  rows.push([]);
  if (p.declared)
    rows.push(
      [head(tr("تكلفة مستوردة من PDF (ج.م)")), egp(p.declared.cost_piastres)],
      [text(tr("الملف")), text(p.declared.filename)],
      [text(tr("الصفحة")), num(p.declared.source_page)],
      [text(tr("تاريخ الاستيراد")), text(p.declared.imported_at)],
      [text(tr("إجمالي مُعلن، ليس تفاصيل تصنيع"))],
    );
  else rows.push([head(tr("تكلفة مستوردة من PDF")), text(tr("لا توجد"))]);
  return rows;
}

export async function sheetToXlsxBlob(
  data: SheetData,
  sheet: string,
): Promise<Blob> {
  const rightToLeft = currentLanguage() === "ar";
  const { default: writeXlsxFile } = await import("write-excel-file/universal");
  return writeXlsxFile(
    data,
    {
      sheet,
      rightToLeft,
      columns: [
        { width: 34 },
        { width: 14 },
        { width: 22 },
        { width: 18 },
        { width: 18 },
        { width: 18 },
        { width: 18 },
        { width: 30 },
      ],
    },
    { fontFamily: "Arial" },
  ).toBlob();
}
export function safeFilename(base: string): string {
  return (
    (Array.from(base, (ch) =>
      ch.charCodeAt(0) < 32 || /[\\/:*?"<>|]/.test(ch) ? " " : ch,
    )
      .join("")
      .replace(/^[=+\-@\s.]+/, "")
      .trim()
      .slice(0, 80) || "report") + ".xlsx"
  );
}
export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
