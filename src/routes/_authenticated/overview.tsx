import { lazy, Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app/app-shell";
import { pageHead } from "@/lib/seo";
import { permissions, useSession } from "@/lib/session";
const OverviewData = lazy(() =>
  import("@/components/price-list/costing-overview").then((m) => ({ default: m.CostingOverview })),
);
export const Route = createFileRoute("/_authenticated/overview")({
  head: () =>
    pageHead(
      "متابعة التكلفة",
      "القطع المحسوبة والتكاليف المفقودة وتغيّرات الخامات في أداة ورشة الداخلية.",
    ),
  component: Overview,
});
function Overview() {
  const { current, status, effectiveRole, user } = useSession();
  return (
    <AppShell
      title="متابعة التكلفة"
      description="سعر البيع مستقل عن تكلفة التصنيع؛ الحساب من تفاصيل كل قطعة."
    >
      {status === "ready" && current && permissions(effectiveRole).seeFinance ? (
        <Suspense fallback={<p>جارٍ التحميل…</p>}>
          <OverviewData
            key={`${current.company_id}:${user?.id}:${effectiveRole}`}
            companyId={current.company_id}
          />
        </Suspense>
      ) : (
        <section className="space-y-3">
          <h2 className="font-bold">حساب الموظف</h2>
          <p>أهلًا {current?.company_name ? `بك في ${current.company_name}` : "بك"}. عضويتك نشطة بدور {effectiveRole === "factory" ? "عامل مصنع" : "أمين مخزن"}.</p>
          <p className="text-sm text-muted-foreground">الأسعار والتكاليف وإدارة الفريق غير متاحة لهذا الدور. لا توجد عمليات عمل مفعّلة لهذا الحساب في أداة التكلفة الحالية.</p>
        </section>
      )}
    </AppShell>
  );
}
