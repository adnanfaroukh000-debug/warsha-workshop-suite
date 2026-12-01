import { lazy, Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app/app-shell";
import { permissions, useSession } from "@/lib/session";
import { pageHead } from "@/lib/seo";
import { translate as tr, useLanguage } from "@/lib/language";

const Offers = lazy(() => import("@/components/operations/offers"));
const Catalog = lazy(() =>
  import("@/components/price-list/material-cost-catalog").then((m) => ({
    default: m.MaterialCostCatalog,
  })),
);
export const Route = createFileRoute("/_authenticated/cost-materials")({
  head: () =>
    pageHead(
      tr("دليل تكلفة الخامات"),
      tr("أسعار وحدات الخامات المستخدمة لحساب تكلفة القطعة، دون حركات مخزون."),
    ),
  component: MaterialPage,
});
function MaterialPage() {
  useLanguage();
  const { current, status, effectiveRole, user } = useSession();
  return (
    <AppShell
      title={tr("دليل تكلفة الخامات")}
      description={tr(
        "أسعار مدخلات التصنيع فقط — ليست أرصدة مخزون أو عمليات شراء.",
      )}
    >
      {status === "ready" &&
      current &&
      permissions(effectiveRole).seeFinance ? (
        <Suspense fallback={<p>{tr("جارٍ التحميل…")}</p>}>
          <Catalog
            key={`${current.company_id}:${user?.id}:${effectiveRole}`}
            companyId={current.company_id}
          />
          {import.meta.env.MODE === "warsha-isolated" && user && (
            <Offers
              key={current.company_id + user.id}
              company={current.company_id}
              actor={user.email ?? user.id}
            />
          )}
        </Suspense>
      ) : (
        <p role="alert">{tr("التكلفة متاحة للمالك والمحاسب فقط.")}</p>
      )}
    </AppShell>
  );
}
