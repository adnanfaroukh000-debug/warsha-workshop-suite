import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { costingKey, listCostPriceEvents } from "@/lib/piece-cost-api";
import { PRICE_LIST, formatListPrice } from "@/lib/price-list";
import { formatDate } from "@/lib/format";
export function CostPriceEvents({ companyId }: { companyId: string }) {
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
      <Button variant="outline" onClick={() => void q.refetch()} disabled={q.isFetching}>
        تحديث
      </Button>
      <ul className="mt-5 divide-y divide-border">
        {q.data.map((e) => (
          <li key={e.id} className="flex flex-wrap justify-between gap-3 py-4">
            <div>
              <p className="font-medium">
                {e.kind === "selling"
                  ? (PRICE_LIST[Number(e.entity_key) - 1]?.name ?? "سعر بيع")
                  : "تكلفة خامة"}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {e.direction === "increase" ? "زيادة" : "انخفاض"} · {formatDate(e.created_at)}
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
