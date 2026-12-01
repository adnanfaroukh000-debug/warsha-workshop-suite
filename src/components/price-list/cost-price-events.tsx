import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ListSearch } from "@/components/app/list-search";
import { matchesSearch } from "@/lib/projects/workspace";
import { Button } from "@/components/ui/button";
import {
  costingKey,
  listCostPriceEvents,
  listCostMaterials,
} from "@/lib/piece-cost-api";
import { PRICE_LIST, formatListPrice } from "@/lib/price-list";
import { formatDate } from "@/lib/format";
import { PdfImporter } from "./pdf-importer";
import { readPdfCatalog, pdfCatalogKey } from "@/lib/pdf-import/catalog";
import { translate as tr, useLanguage } from "@/lib/language";

export function CostPriceEvents({ companyId }: { companyId: string }) {
  useLanguage();
  const [query, setQuery] = useState("");
  const catalog = useQuery({
    queryKey: pdfCatalogKey(companyId),
    queryFn: ({ signal }) => readPdfCatalog(companyId, signal),
    retry: false,
  });
  const materials = useQuery({
    queryKey: costingKey(companyId, "materials"),
    queryFn: ({ signal }) => listCostMaterials(companyId, signal),
    retry: false,
  });
  const q = useQuery({
    queryKey: costingKey(companyId, "events"),
    queryFn: ({ signal }) => listCostPriceEvents(companyId, signal),
    retry: false,
  });
  if (q.isError)
    return (
      <div role="alert">
        {tr("تعذّر تحميل السجل")}
        <Button variant="outline" onClick={() => void q.refetch()}>
          {tr("إعادة المحاولة")}
        </Button>
      </div>
    );
  if (q.isPending) return <p role="status">{tr("جارٍ تحميل سجل الأسعار…")}</p>;
  const rows = q.data
    .map((e) => {
      const name =
        e.kind === "material"
          ? (materials.data?.find((m) => m.id === e.entity_key)?.name ??
            tr(materials.isSuccess ? "خامة محذوفة" : "اسم الخامة غير متاح"))
          : (catalog.data?.pieces.find((p) => p.key === Number(e.entity_key))
              ?.name ??
            PRICE_LIST[Number(e.entity_key) - 1]?.name ??
            tr("قطعة غير متاحة"));
      return { e, name };
    })
    .filter(({ e, name }) =>
      matchesSearch(
        query,
        name,
        formatDate(e.created_at),
        tr(e.direction === "increase" ? "زيادة" : "انخفاض"),
      ),
    );
  return (
    <div>
      <PdfImporter companyId={companyId} />
      {catalog.isError && (
        <p role="alert">
          {tr("تعذّر تحميل إيصالات الاستيراد وأسماء القطع المضافة.")}
        </p>
      )}
      {catalog.data?.batches.map((b) => (
        <p key={b.request_id} className="my-3 text-sm">
          {tr("إيصال استيراد ")}
          {b.rows.length}
          {tr(" قطعة · ")}
          {formatDate(b.created_at)}
        </p>
      ))}
      <Button
        variant="outline"
        onClick={() => void q.refetch()}
        disabled={q.isFetching}
      >
        {tr("تحديث")}
      </Button>
      <ListSearch
        label="بحث في سجل تغيّر الأسعار"
        value={query}
        onChange={setQuery}
      />
      {query && !rows.length && (
        <p role="status">{tr("لا توجد نتائج مطابقة.")}</p>
      )}
      <ul className="mt-5 divide-y divide-border">
        {rows.map(({ e, name }) => (
          <li
            id={"price-" + e.id}
            key={e.id}
            className="flex flex-wrap justify-between gap-3 py-4"
          >
            <div>
              <p className="font-medium">{name}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {e.direction === "increase" ? tr("زيادة") : tr("انخفاض")} ·{" "}
                {e.kind === "reported_cost"
                  ? tr("تكلفة مستوردة من PDF")
                  : e.kind === "selling"
                    ? tr("سعر البيع")
                    : tr("سعر الخامة")}{" "}
                · {formatDate(e.created_at)}
              </p>
            </div>
            <p className="text-sm">
              <bdi dir="ltr">{formatListPrice(e.previous_piastres)}</bdi> ←{" "}
              <bdi dir="ltr">{formatListPrice(e.new_piastres)}</bdi>
            </p>
          </li>
        ))}
      </ul>
      {!q.data.length && (
        <p className="py-10 text-center text-muted-foreground">
          {tr("لا توجد تغيّرات أسعار مسجلة بعد")}
        </p>
      )}
    </div>
  );
}
