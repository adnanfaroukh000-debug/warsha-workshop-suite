import { formatListPrice } from "@/lib/price-list";
import { COST_SOURCE_LABELS, type ResolvedLine, type Totals } from "@/lib/projects/model";

export const money = (p: number | null, unknown = "غير معروفة") => (p === null ? unknown : formatListPrice(p));
export function sellingNote(l: ResolvedLine) {
  return l.selling_basis === "fictional_default" ? "سعر افتراضي أصلي خيالي — غير معتمد" : l.selling_basis === "missing" ? "لم يُحدد سعر بيع" : `سعر محفوظ · إصدار ${l.selling_version}`;
}
function sourceNote(l: ResolvedLine) {
  if (l.evidence?.kind === "recipe") return `وصفة إصدار ${l.evidence.version}${l.evidence.materials_changed ? " · بأسعار خامات أحدث من آخر حفظ" : ""}`;
  if (l.evidence?.kind === "declared_pdf") return `${l.evidence.filename} · صفحة ${l.evidence.source_page}`;
  if (l.cost_source === "unknown") return "اختيرت صراحةً كغير معروفة";
  return l.cost_source === "recipe" ? "لا توجد تفاصيل تصنيع محفوظة" : "لا توجد تكلفة مستوردة";
}
/** Shared table for server preview and saved revisions; desktop table + stacked rows at narrow widths. */
export function ResolvedLines({ lines, caption }: { lines: ResolvedLine[]; caption: string }) {
  return (
    <div className="report-table-wrap overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-sm max-sm:min-w-0">
        <caption className="sr-only">{caption}</caption>
        <thead className="max-sm:hidden">
          <tr className="border-b border-border text-start text-xs text-muted-foreground">
            <th className="p-2 text-start font-semibold">القطعة</th><th className="p-2 text-start font-semibold">الكمية</th><th className="p-2 text-start font-semibold">مصدر التكلفة</th>
            <th className="p-2 text-start font-semibold">تكلفة الوحدة</th><th className="p-2 text-start font-semibold">إجمالي التكلفة</th><th className="p-2 text-start font-semibold">سعر البيع للوحدة</th><th className="p-2 text-start font-semibold">إجمالي البيع</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr key={l.item_key} className="border-b border-border align-top max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-3 max-sm:py-2">
              <td className="p-2 font-semibold max-sm:col-span-2"><bdi>{l.name}</bdi></td>
              <td className="p-2"><span className="sm:hidden text-xs text-muted-foreground">الكمية: </span>{l.quantity}</td>
              <td className="p-2"><span className="block">{COST_SOURCE_LABELS[l.cost_source]}</span><span className="block text-xs text-muted-foreground break-words"><bdi>{sourceNote(l)}</bdi></span></td>
              <td className="p-2"><span className="sm:hidden text-xs text-muted-foreground">تكلفة الوحدة: </span><bdi>{money(l.unit_cost_piastres)}</bdi></td>
              <td className="p-2 font-semibold"><span className="sm:hidden text-xs font-normal text-muted-foreground">إجمالي التكلفة: </span><bdi>{money(l.line_cost_piastres)}</bdi></td>
              <td className="p-2"><span className="sm:hidden text-xs text-muted-foreground">سعر البيع: </span><bdi>{money(l.unit_selling_piastres, "لم يُحدد")}</bdi><span className="block text-xs text-muted-foreground">{sellingNote(l)}</span></td>
              <td className="p-2 font-semibold"><span className="sm:hidden text-xs font-normal text-muted-foreground">إجمالي البيع: </span><bdi>{money(l.line_selling_piastres, "لم يُحدد")}</bdi></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function TotalsBlock({ t }: { t: Totals }) {
  const box = (label: string, total: number | null, known: number, unknown: number) => (
    <div className="border border-border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-lg font-bold"><bdi>{total === null ? "غير مكتمل" : formatListPrice(total)}</bdi></p>
      {unknown > 0 && <p className="text-xs text-muted-foreground">المعروف: <bdi>{formatListPrice(known)}</bdi> · {unknown} سطر غير معروف — لا يُحسب كصفر</p>}
    </div>
  );
  return <div className="grid gap-3 sm:grid-cols-2">{box("إجمالي التكلفة", t.cost_total_piastres, t.cost_known_piastres, t.cost_unknown_count)}{box("إجمالي البيع", t.selling_total_piastres, t.selling_known_piastres, t.selling_unknown_count)}</div>;
}
