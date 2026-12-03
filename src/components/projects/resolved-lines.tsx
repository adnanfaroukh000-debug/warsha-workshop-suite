import {
  formatListPrice,
  formatOptionalListPrice as money,
} from "@/lib/price-list";
import {
  COST_SOURCE_LABELS,
  type ResolvedLine,
  type Totals,
} from "@/lib/projects/model";
import { translate as tr, useLanguage } from "@/lib/language";

function sellingNote(l: ResolvedLine) {
  return l.selling_basis === "fictional_default"
    ? tr("سعر افتراضي أصلي خيالي — غير معتمد")
    : l.selling_basis === "missing"
      ? tr("لم يُحدد سعر بيع")
      : tr("سعر محفوظ · إصدار {0}", tr(l.selling_version));
}
function sourceNote(l: ResolvedLine) {
  if (l.evidence?.kind === "recipe")
    return tr(
      "وصفة إصدار {0}{1}",
      tr(l.evidence.version),
      tr(
        l.evidence.materials_changed
          ? tr(" · بأسعار خامات أحدث من آخر حفظ")
          : "",
      ),
    );
  if (l.evidence?.kind === "declared_pdf")
    return tr(
      "{0} · صفحة {1}",
      l.evidence.filename,
      tr(l.evidence.source_page),
    );
  if (l.cost_source === "unknown") return tr("اختيرت صراحةً كغير معروفة");
  return l.cost_source === "recipe"
    ? tr("لا توجد تفاصيل تصنيع محفوظة")
    : tr("لا توجد تكلفة مستوردة");
}
/** Shared table for server preview and saved revisions; desktop table + stacked rows at narrow widths. */
export function ResolvedLines({
  lines,
  caption,
}: {
  lines: ResolvedLine[];
  caption: string;
}) {
  useLanguage();
  return (
    <div className="report-table-wrap overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-sm max-sm:min-w-0">
        <caption className="sr-only">{caption}</caption>
        <thead className="max-sm:hidden">
          <tr className="border-b border-border text-start text-xs text-muted-foreground">
            <th className="p-2 text-start font-semibold">{tr("القطعة")}</th>
            <th className="p-2 text-start font-semibold">{tr("الكمية")}</th>
            <th className="p-2 text-start font-semibold">
              {tr("مصدر التكلفة")}
            </th>
            <th className="p-2 text-start font-semibold">
              {tr("تكلفة الوحدة")}
            </th>
            <th className="p-2 text-start font-semibold">
              {tr("إجمالي التكلفة")}
            </th>
            <th className="p-2 text-start font-semibold">
              {tr("سعر البيع للوحدة")}
            </th>
            <th className="p-2 text-start font-semibold">
              {tr("إجمالي البيع")}
            </th>
          </tr>
        </thead>
        <tbody>
          {lines.map((l) => (
            <tr
              key={l.item_key + ":" + (l.specId ?? "")}
              className="border-b border-border align-top max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-3 max-sm:py-2"
            >
              <td className="p-2 font-semibold max-sm:col-span-2">
                <bdi>{l.name}</bdi>
                {l.specification && (
                  <small className="block">{l.specification}</small>
                )}
              </td>
              <td className="p-2">
                <span className="sm:hidden text-xs text-muted-foreground">
                  {tr("الكمية: ")}
                </span>
                {l.quantity}
              </td>
              <td className="p-2">
                <span className="block">
                  {tr(COST_SOURCE_LABELS[l.cost_source])}
                </span>
                <span className="block text-xs text-muted-foreground break-words">
                  <bdi>{sourceNote(l)}</bdi>
                </span>
              </td>
              <td className="p-2">
                <span className="sm:hidden text-xs text-muted-foreground">
                  {tr("تكلفة الوحدة: ")}
                </span>
                <bdi>{money(l.unit_cost_piastres)}</bdi>
              </td>
              <td className="p-2 font-semibold">
                <span className="sm:hidden text-xs font-normal text-muted-foreground">
                  {tr("إجمالي التكلفة: ")}
                </span>
                <bdi>{money(l.line_cost_piastres)}</bdi>
              </td>
              <td className="p-2">
                <span className="sm:hidden text-xs text-muted-foreground">
                  {tr("سعر البيع: ")}
                </span>
                <bdi>{money(l.unit_selling_piastres, tr("لم يُحدد"))}</bdi>
                <span className="block text-xs text-muted-foreground">
                  {sellingNote(l)}
                </span>
              </td>
              <td className="p-2 font-semibold">
                <span className="sm:hidden text-xs font-normal text-muted-foreground">
                  {tr("إجمالي البيع: ")}
                </span>
                <bdi>{money(l.line_selling_piastres, tr("لم يُحدد"))}</bdi>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function TotalsBlock({ t }: { t: Totals }) {
  useLanguage();
  const box = (
    label: string,
    total: number | null,
    known: number,
    unknown: number,
  ) => (
    <div className="border border-border p-3">
      <p className="text-xs text-muted-foreground">{tr(label)}</p>
      <p className="text-lg font-bold">
        <bdi>{total === null ? tr("غير مكتمل") : formatListPrice(total)}</bdi>
      </p>
      {unknown > 0 && (
        <p className="text-xs text-muted-foreground">
          {tr("المعروف: ")}
          <bdi>{formatListPrice(known)}</bdi> · {unknown}
          {tr(" سطر غير معروف — لا يُحسب كصفر")}
        </p>
      )}
    </div>
  );
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {box(
        tr("إجمالي التكلفة"),
        t.cost_total_piastres,
        t.cost_known_piastres,
        t.cost_unknown_count,
      )}
      {box(
        tr("إجمالي البيع"),
        t.selling_total_piastres,
        t.selling_known_piastres,
        t.selling_unknown_count,
      )}
    </div>
  );
}
