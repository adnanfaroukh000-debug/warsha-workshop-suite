import { lazy, Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app/app-shell";
import { permissions, useSession } from "@/lib/session";
import { pageHead } from "@/lib/seo";
const Catalog = lazy(() =>
  import("@/components/price-list/material-cost-catalog").then((m) => ({
    default: m.MaterialCostCatalog,
  })),
);
export const Route = createFileRoute("/_authenticated/cost-materials")({
  head: () =>
    pageHead(
      "دليل تكلفة الخامات",
      "أسعار وحدات الخامات المستخدمة لحساب تكلفة القطعة، دون حركات مخزون.",
    ),
  component: MaterialPage,
});
function MaterialPage() {
  const { current, status, effectiveRole, user } = useSession();
  return (
    <AppShell
      title="دليل تكلفة الخامات"
      description="أسعار مدخلات التصنيع فقط — ليست أرصدة مخزون أو عمليات شراء."
    >
      {status === "ready" && current && permissions(effectiveRole).seeFinance ? (
        <Suspense fallback={<p>جارٍ التحميل…</p>}>
          <Catalog
            key={`${current.company_id}:${user?.id}:${effectiveRole}`}
            companyId={current.company_id}
          />
        </Suspense>
      ) : (
        <p role="alert">التكلفة متاحة للمالك والمحاسب فقط.</p>
      )}
    </AppShell>
  );
}
