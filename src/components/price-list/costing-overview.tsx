import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
  Calculator,
  ClipboardList,
  RefreshCw,
  ChevronLeft,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  costingKey,
  listCostMaterials,
  listPieceRecipes,
} from "@/lib/piece-cost-api";
import { FictionalPriceNotice } from "./fictional-price-notice";
import { readPdfCatalog, pdfCatalogKey } from "@/lib/pdf-import/catalog";
import { COST_FILTER_LABELS, countByFilter } from "@/lib/costing-status";
import { translate as tr, useLanguage } from "@/lib/language";

export function CostingOverview({ companyId }: { companyId: string }) {
  useLanguage();
  const catalog = useQuery({
    queryKey: pdfCatalogKey(companyId),
    queryFn: ({ signal }) => readPdfCatalog(companyId, signal),
    retry: false,
  });
  const q = useQuery({
    queryKey: costingKey(companyId, "recipes"),
    queryFn: ({ signal }) => listPieceRecipes(companyId, signal),
    retry: false,
  });
  const materials = useQuery({
    queryKey: costingKey(companyId, "materials"),
    queryFn: ({ signal }) => listCostMaterials(companyId, signal),
    retry: false,
  });
  if (q.isError || catalog.isError)
    return (
      <div role="alert" className="space-y-3">
        <p>
          {tr(
            "تعذّر تحميل تكاليف القطع أو دليلها. لا توجد أرقام بديلة عن بياناتك.",
          )}
        </p>
        <Button
          variant="outline"
          onClick={() => {
            void q.refetch();
            void catalog.refetch();
          }}
        >
          {tr("إعادة المحاولة")}
        </Button>
      </div>
    );
  if (q.isPending || catalog.isPending)
    return <p role="status">{tr("جارٍ تحميل ملخص التكلفة…")}</p>;
  const counts = countByFilter(
    catalog.data.pieces.map((p) => p.key),
    q.data,
  );
  const stats = [
    { filter: "calculated" as const, icon: Calculator },
    { filter: "missing" as const, icon: ClipboardList },
    { filter: "changed" as const, icon: RefreshCw },
  ];
  const noMaterials = materials.isSuccess && materials.data.length === 0;
  const noRecipes = q.data.length === 0;
  return (
    <>
      <div className="mb-5">
        <FictionalPriceNotice />
      </div>
      {(noMaterials || noRecipes) && (
        <section
          aria-label={tr("الخطوات التالية")}
          className="mb-6 border-s-2 border-brass bg-card p-5"
        >
          <h2 className="mb-3 font-semibold">{tr("ابدأ من هنا")}</h2>
          <ol className="space-y-3 text-sm">
            {noMaterials && (
              <li className="flex flex-wrap items-center gap-2">
                <span>{tr("1. أضف خامات بأسعار وحداتها الفعلية.")}</span>
                <Link
                  to="/cost-materials"
                  className="inline-flex min-h-10 items-center font-semibold text-primary underline-offset-4 hover:underline"
                >
                  {tr("دليل تكلفة الخامات")}
                </Link>
              </li>
            )}
            {noRecipes && (
              <li className="flex flex-wrap items-center gap-2">
                <span>
                  {noMaterials ? "2." : "1."}
                  {tr(" احسب تكلفة أول قطعة من تفاصيل الخامات والمصنعية.")}
                </span>
                <Link
                  to="/price-list"
                  search={{ status: "missing" }}
                  className="inline-flex min-h-10 items-center font-semibold text-primary underline-offset-4 hover:underline"
                >
                  {tr("القطع التي لم تُحسب بعد")}
                </Link>
              </li>
            )}
          </ol>
        </section>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        {stats.map((s) => (
          <Link
            key={s.filter}
            to="/price-list"
            search={{ status: s.filter }}
            aria-label={tr(
              "{0}: {1} — عرض القطع",
              tr(COST_FILTER_LABELS[s.filter]),
              tr(counts[s.filter]),
            )}
            className="group block border-t-2 border-brass bg-card p-5 transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <s.icon className="mb-5 h-5 w-5 text-brass" />
            <p className="text-sm text-muted-foreground">
              {tr(COST_FILTER_LABELS[s.filter])}
            </p>
            <p className="mt-2 text-3xl font-bold">{counts[s.filter]}</p>
            <span className="mt-3 inline-flex items-center gap-1 text-xs text-primary">
              {tr("عرض القطع ")}
              <ChevronLeft className="h-3 w-3" />
            </span>
          </Link>
        ))}
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        {tr(
          "«حُسبت» تعني تفاصيل تصنيع محفوظة؛ التكلفة المستوردة من PDF إجمالي مستقل لا يُحتسب هنا.",
        )}
      </p>
      <div className="mt-8 flex flex-wrap gap-3">
        <Button asChild>
          <Link to="/price-list">{tr("القطع والأسعار والتكلفة")}</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/cost-materials">{tr("دليل تكلفة الخامات")}</Link>
        </Button>
      </div>
    </>
  );
}
