import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Calculator, FlaskConical, Search, X } from "lucide-react";
import { BrandMark } from "@/components/app/brand";
import { LanguageSwitch } from "@/components/app/language-switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PRICE_LIST, formatListPrice } from "@/lib/price-list";
import { emptyCostExpenses } from "@/lib/costing";
import type { CostMaterial, PieceRecipe } from "@/lib/piece-cost-api";
import { PieceCostEditor } from "@/components/price-list/piece-cost-editor";
import { pageHead } from "@/lib/seo";
import { DEMO_SELLING_PIASTRES } from "@/lib/fictional-selling-prices";
import { FictionalPriceNotice } from "@/components/price-list/fictional-price-notice";
import { DemoNotifications } from "@/components/notifications/demo-notifications";
import { translate as tr, useLanguage } from "@/lib/language";

export const Route = createFileRoute("/demo")({
  head: () =>
    pageHead(
      tr("مكتبي — عرض التكلفة الخيالي"),
      tr(
        "عرض للقراءة فقط لأسعار بيع وتكاليف تصنيع خيالية، وليس أسعار الملف أو بيانات شركة حقيقية.",
      ),
    ),
  component: DemoPage,
});
const materials: CostMaterial[] = [
  {
    id: "demo-wood",
    company_id: "demo",
    name: "خشب توضيحي",
    unit: "m2",
    price_piastres: 12550,
    version: 1,
    updated_at: "2026-11-14",
    referenced: true,
  },
  {
    id: "demo-finish",
    company_id: "demo",
    name: "دهان توضيحي",
    unit: "litre",
    price_piastres: 8000,
    version: 1,
    updated_at: "2026-11-14",
    referenced: true,
  },
];
function syntheticRecipe(key: number): PieceRecipe | undefined {
  if (key > 18) return undefined;
  const expenses = { ...emptyCostExpenses(), labor: 15000, packing: 2000 };
  return {
    company_id: "demo",
    item_key: key,
    version: 1,
    lines: [
      {
        material_id: "demo-wood",
        material_name: tr("خشب توضيحي"),
        unit: "m2",
        material_version: 1,
        quantity_micros: 1250000,
        price_piastres: 12550,
      },
      {
        material_id: "demo-finish",
        material_name: tr("دهان توضيحي"),
        unit: "litre",
        material_version: 1,
        quantity_micros: 500000,
        price_piastres: 8000,
      },
    ],
    expenses,
    snapshot_total_piastres: 36688,
    current_total_piastres: 36688,
    materials_changed: false,
    updated_at: "2026-11-14",
  };
}
function DemoPage() {
  useLanguage();
  const [search, setSearch] = useState("");
  const [detail, setDetail] = useState<number | null>(null);
  const selling = (key: number) => DEMO_SELLING_PIASTRES[key - 1] ?? 0;
  const rows = PRICE_LIST.map((r, i) => ({ ...r, key: i + 1 })).filter((r) =>
    r.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  return (
    <div className="flex min-h-screen bg-background">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 bg-sidebar p-6 lg:block">
        <div className="flex items-center gap-3">
          <BrandMark />
          <span className="text-2xl font-bold text-sidebar-foreground">
            {tr("مكتبي")}
          </span>
        </div>
        <div className="mt-12 flex items-center gap-3 border-s-2 border-sidebar-primary py-3 ps-4 text-sm text-sidebar-accent-foreground">
          <Calculator className="h-5 w-5 text-sidebar-primary" />
          {tr("القطع والأسعار والتكلفة")}
        </div>
        <p className="mt-8 text-xs leading-relaxed text-sidebar-muted">
          {tr("أداة داخلية · بيانات خيالية للقراءة فقط")}
        </p>
      </aside>
      <div className="min-w-0 flex-1">
        <header className="flex items-center justify-between border-b border-border px-4 py-4 sm:px-8">
          <span className="font-bold">{tr("مكتبي — عرض توضيحي")}</span>
          <div className="flex flex-wrap items-center gap-2">
            <LanguageSwitch />
            <DemoNotifications />
          </div>
          <Button asChild variant="outline" size="sm">
            <Link to="/auth">{tr("تسجيل الدخول")}</Link>
          </Button>
        </header>
        <div
          role="status"
          className="banner-warm flex items-start gap-2 px-4 py-3 text-xs sm:px-8"
        >
          <FlaskConical className="h-4 w-4 shrink-0" />
          {tr(
            "كل الأسعار والتكاليف هنا خيالية، وليست أسعار الملف الأصلي أو سجلات شركة.",
          )}
        </div>
        <main className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
          <h1 className="text-2xl font-bold">
            {tr("القطع والأسعار والتكلفة")}
          </h1>
          <div className="mt-4">
            <FictionalPriceNotice />
          </div>
          <p className="mt-2 text-sm text-muted-foreground">
            {tr("سعر البيع وتكلفة التصنيع — لكل قطعة، بشكل مستقل.")}
          </p>
          <div className="my-7 grid grid-cols-3 gap-3 border-y border-border py-5">
            {[
              [tr("حُسبت تكلفتها"), 18],
              [tr("لم تُحسب بعد"), 8],
              [tr("تغيّرات الخامات"), 0],
            ].map(([label, value]) => (
              <div key={label}>
                <p className="text-xs text-muted-foreground">{tr(label)}</p>
                <p className="mt-2 text-2xl font-bold">{value}</p>
              </div>
            ))}
          </div>
          <div className="relative mb-5 sm:max-w-sm">
            <Search className="absolute start-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              className="ps-9 pe-10"
              aria-label={tr("بحث باسم المنتج")}
              placeholder={tr("بحث باسم المنتج")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <Button
                variant="ghost"
                size="icon"
                aria-label={tr("مسح البحث")}
                className="absolute end-0 top-0"
                onClick={() => setSearch("")}
              >
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
          <div className="border border-border bg-card">
            <table className="w-full table-fixed text-xs sm:text-sm">
              <colgroup>
                <col className="w-6 sm:w-10" />
                <col />
                <col className="w-24 sm:w-44" />
                <col className="w-24 sm:w-44" />
              </colgroup>
              <thead className="bg-muted text-xs text-muted-foreground">
                <tr>
                  {[
                    "#",
                    tr("القطعة"),
                    tr("سعر البيع شامل الربح"),
                    tr("تكلفة القطعة بدون الربح"),
                  ].map((l) => (
                    <th key={l} className="p-2 text-start sm:p-3">
                      {l}
                      {l === "سعر البيع شامل الربح" && (
                        <span className="mt-2 block text-xs font-semibold text-brass">
                          {tr(
                            "DEMO · أرقام خيالية للمعاينة، ليست قائمة أسعارك",
                          )}
                        </span>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} className="border-t border-border">
                    <td className="p-1.5 text-muted-foreground sm:p-3">
                      {r.key}
                    </td>
                    <th
                      scope="row"
                      className="p-1.5 text-start font-medium sm:p-3"
                    >
                      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                        <img
                          alt={r.name}
                          src={r.imageUrl}
                          width={56}
                          height={56}
                          className="h-12 w-12 shrink-0 object-contain sm:h-16 sm:w-16"
                        />
                        <bdi dir="ltr" className="max-w-full break-words">
                          {r.name}
                        </bdi>
                      </div>
                    </th>
                    <td className="p-1.5 sm:p-3">
                      <bdi dir="ltr" className="font-semibold">
                        {formatListPrice(selling(r.key))}
                      </bdi>
                    </td>
                    <td className="p-1.5 sm:p-3">
                      {syntheticRecipe(r.key) ? (
                        <bdi
                          dir="ltr"
                          className="block font-semibold text-primary"
                        >
                          {formatListPrice(36688)}
                        </bdi>
                      ) : (
                        <span className="text-muted-foreground">
                          {tr("لم تُحسب بعد")}
                        </span>
                      )}
                      <Button
                        className="mt-2 max-w-full px-1 text-xs sm:px-3"
                        variant="outline"
                        size="sm"
                        onClick={() => setDetail(r.key)}
                      >
                        {tr("التفاصيل")}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length === 0 && (
            <p role="status" className="py-6 text-center text-muted-foreground">
              {tr("لا توجد منتجات مطابقة للبحث")}
            </p>
          )}
          <p className="mt-5 text-xs text-muted-foreground">
            {tr(
              "التعديل والحفظ يتطلبان تسجيل الدخول وعضوية المالك أو المحاسب.",
            )}
          </p>
          <Button asChild variant="ghost" className="mt-4">
            <Link to="/">{tr("الرئيسية")}</Link>
          </Button>
        </main>
      </div>
      {detail !== null && (
        <PieceCostEditor
          readOnly
          companyId="demo"
          itemKey={detail}
          name={PRICE_LIST[detail - 1]?.name ?? ""}
          sellingPrice={selling(detail)}
          materials={materials}
          recipe={syntheticRecipe(detail)}
          onClose={() => setDetail(null)}
          onSaved={async () => {}}
          onRefresh={async () => {}}
        />
      )}
    </div>
  );
}
