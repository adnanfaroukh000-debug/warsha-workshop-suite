import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { costingKey, listCostPriceEvents, listCostMaterials } from "@/lib/piece-cost-api";
import { PRICE_LIST, formatListPrice } from "@/lib/price-list";
import { formatDate } from "@/lib/format";
import { PdfImporter } from "./pdf-importer";
import { readPdfCatalog, pdfCatalogKey } from "@/lib/pdf-import/catalog";
export function CostPriceEvents({ companyId }: { companyId: string }) {
  const catalog = useQuery({queryKey:pdfCatalogKey(companyId),queryFn:({signal})=>readPdfCatalog(companyId,signal),retry:false});
  const materials = useQuery({ queryKey: costingKey(companyId, "materials"), queryFn: ({ signal }) => listCostMaterials(companyId, signal), retry: false });
  const q = useQuery({
    queryKey: costingKey(companyId, "events"),
    queryFn: ({ signal }) => listCostPriceEvents(companyId, signal),
    retry: false,
  });
  if (q.isError)
    return (
      <div role="alert">
        تعذّر تحميل السجل
        <Button variant="outline" onClick={() => void q.refetch()}>
          إعادة المحاولة
        </Button>
      </div>
    );
  if (q.isPending) return <p role="status">جارٍ تحميل سجل الأسعار…</p>;
  return (
    <div>
      <PdfImporter companyId={companyId}/>
      {catalog.isError && <p role="alert">تعذّر تحميل إيصالات الاستيراد وأسماء القطع المضافة.</p>}
      {catalog.data?.batches.map(b=><p key={b.request_id} className="my-3 text-sm">إيصال استيراد {b.rows.length} قطعة · {formatDate(b.created_at)}</p>)}
      <Button variant="outline" onClick={() => void q.refetch()} disabled={q.isFetching}>
        تحديث
      </Button>
      <ul className="mt-5 divide-y divide-border">
        {q.data.map((e) => (
          <li key={e.id} className="flex flex-wrap justify-between gap-3 py-4">
            <div>
              <p className="font-medium">
                {e.kind !== "material"
                  ? (catalog.data?.pieces.find(p=>p.key===Number(e.entity_key))?.name ?? PRICE_LIST[Number(e.entity_key)-1]?.name ?? "قطعة غير متاحة")
                  : materials.data?.find(m => m.id === e.entity_key)?.name ?? (materials.isSuccess ? "خامة محذوفة" : "اسم الخامة غير متاح" )}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {e.direction === "increase" ? "زيادة" : "انخفاض"} · {e.kind==="reported_cost"?"تكلفة مستوردة من PDF":e.kind==="selling"?"سعر البيع":"سعر الخامة"} · {formatDate(e.created_at)}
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
        <p className="py-10 text-center text-muted-foreground">لا توجد تغيّرات أسعار مسجلة بعد</p>
      )}
    </div>
  );
}
