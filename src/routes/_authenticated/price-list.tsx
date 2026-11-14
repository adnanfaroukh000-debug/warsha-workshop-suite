import { lazy, Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/app/app-shell";
import { permissions, useSession } from "@/lib/session";
import { pageHead } from "@/lib/seo";

// Load reference prices/images only after the existing membership/financial gate passes.
const PriceListTable = lazy(() => import("@/components/price-list/price-list-table").then((m) => ({ default: m.PriceListTable })));

export const Route = createFileRoute("/_authenticated/price-list")({
  head: () => pageHead("قائمة الأسعار", "أسعار المنتجات الحالية للشركة، متاحة للتعديل للمالك والمحاسب فقط."),
  component: PriceListPage,
});

function PriceListPage() {
  const { status, current, effectiveRole, user } = useSession();
  const allowed = status === "ready" && current !== null && permissions(effectiveRole).seeFinance;
  return (
    <AppShell title="قائمة الأسعار">
      {allowed && current ? (
        <Suspense fallback={<p role="status">جارٍ تحميل قائمة الأسعار…</p>}><PriceListTable key={`${current.company_id}:${user?.id}:${effectiveRole}`} companyId={current.company_id} /></Suspense>
      ) : (
        <div className="flex items-center gap-3 border border-border p-5" role="alert">
          <ShieldAlert className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          <p>قائمة الأسعار متاحة للمالك والمحاسب فقط.</p>
        </div>
      )}
    </AppShell>
  );
}