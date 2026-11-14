import { lazy, Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Printer, ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/app/app-shell";
import { Button } from "@/components/ui/button";
import { permissions, useSession } from "@/lib/session";
import { pageHead } from "@/lib/seo";

// Load reference prices/images only after the existing membership/financial gate passes.
const PriceListDocument = lazy(() => import("@/components/price-list/price-list-document").then((m) => ({ default: m.PriceListDocument })));

export const Route = createFileRoute("/_authenticated/price-list")({
  head: () => pageHead("قائمة الأسعار — Final Jotun", "قائمة أسعار Final Jotun للمالك والمحاسب، وفق الملف الأصلي."),
  component: PriceListPage,
});

function PriceListPage() {
  const { status, current, effectiveRole } = useSession();
  const allowed = status === "ready" && current !== null && permissions(effectiveRole).seeFinance;
  return (
    <AppShell title="قائمة الأسعار" actions={allowed ? <Button variant="outline" onClick={() => window.print()}><Printer className="h-4 w-4" aria-hidden="true" />طباعة</Button> : undefined}>
      {allowed ? (
        <Suspense fallback={<p role="status">جارٍ تحميل قائمة الأسعار…</p>}><PriceListDocument /></Suspense>
      ) : (
        <div className="flex items-center gap-3 border border-border p-5" role="alert">
          <ShieldAlert className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          <p>قائمة الأسعار متاحة للمالك والمحاسب فقط.</p>
        </div>
      )}
    </AppShell>
  );
}