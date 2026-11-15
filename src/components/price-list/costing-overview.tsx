import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Calculator, ClipboardList, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { costingKey, listPieceRecipes } from "@/lib/piece-cost-api";
import { FictionalPriceNotice } from "./fictional-price-notice";
import { readPdfCatalog, pdfCatalogKey } from "@/lib/pdf-import/catalog";
export function CostingOverview({ companyId }: { companyId: string }) {
  const catalog=useQuery({queryKey:pdfCatalogKey(companyId),queryFn:({signal})=>readPdfCatalog(companyId,signal),retry:false});
  const q = useQuery({
    queryKey: costingKey(companyId, "recipes"),
    queryFn: ({ signal }) => listPieceRecipes(companyId, signal),
    retry: false,
  });
  if (q.isError || catalog.isError)
    return (
      <div role="alert" className="space-y-3">
        <p>تعذّر تحميل تكاليف القطع أو دليلها. لا توجد أرقام بديلة عن بياناتك.</p>
        <Button variant="outline" onClick={() => {void q.refetch();void catalog.refetch();}}>
          إعادة المحاولة
        </Button>
      </div>
    );
  if (q.isPending || catalog.isPending) return <p role="status">جارٍ تحميل ملخص التكلفة…</p>;
  const stats = [
    { label: "قطع حُسبت تكلفتها", value: q.data.length, icon: Calculator },
    { label: "قطع لم تُحسب بعد", value: Math.max(0,catalog.data.pieces.length - q.data.length), icon: ClipboardList },
    {
      label: "قطع تغيّرت خاماتها منذ الحفظ",
      value: q.data.filter((r) => r.materials_changed).length,
      icon: RefreshCw,
    },
  ];
  return (
    <>
      <div className="mb-5"><FictionalPriceNotice /></div>
      <div className="grid gap-4 sm:grid-cols-3">
        {stats.map((s) => (
          <div key={s.label} className="border-t-2 border-brass bg-card p-5">
            <s.icon className="mb-5 h-5 w-5 text-brass" />
            <p className="text-sm text-muted-foreground">{s.label}</p>
            <p className="mt-2 text-3xl font-bold">{s.value}</p>
          </div>
        ))}
      </div>
      <div className="mt-8 flex flex-wrap gap-3">
        <Button asChild>
          <Link to="/price-list">القطع والأسعار والتكلفة</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/cost-materials">دليل تكلفة الخامات</Link>
        </Button>
      </div>
    </>
  );
}
