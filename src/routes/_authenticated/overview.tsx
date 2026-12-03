import { lazy, Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app/app-shell";
import { pageHead } from "@/lib/seo";
import { permissions, useSession } from "@/lib/session";
import { ROLE_LABELS } from "@/lib/warsha-types";
import { translate as tr, useLanguage } from "@/lib/language";

const OverviewData = lazy(() =>
  import("@/components/price-list/costing-overview").then((m) => ({
    default: m.CostingOverview,
  })),
);
export const Route = createFileRoute("/_authenticated/overview")({
  head: () =>
    pageHead(
      tr("نظرة عامة"),
      tr(
        "القطع المحسوبة والتكاليف المفقودة وتغيّرات الخامات في أداة مكتبي الداخلية.",
      ),
    ),
  component: Overview,
});
function Overview() {
  useLanguage();
  const { current, status, effectiveRole, user } = useSession();
  const finance =
    status === "ready" && current && permissions(effectiveRole).seeFinance;
  return (
    <AppShell
      title={finance ? tr("متابعة التكلفة") : tr("نظرة عامة")}
      description={
        finance
          ? tr("سعر البيع مستقل عن تكلفة التصنيع؛ الحساب من تفاصيل كل قطعة.")
          : ""
      }
    >
      {finance && current ? (
        <Suspense fallback={<p>{tr("جارٍ التحميل…")}</p>}>
          <OverviewData
            key={`${current.company_id}:${user?.id}:${effectiveRole}`}
            companyId={current.company_id}
          />
        </Suspense>
      ) : (
        <section className="space-y-3">
          <h2 className="font-bold">{tr("حساب الموظف")}</h2>
          <p>
            {current?.company_name
              ? tr("أهلًا بك في {0}.", current.company_name)
              : tr("أهلًا بك.")}{" "}
            {effectiveRole &&
              tr("دورك هو «{0}».", tr(ROLE_LABELS[effectiveRole]))}
          </p>
          <p className="text-sm text-muted-foreground">
            {tr("القائمة تعرض الأقسام المتاحة لصلاحيات حسابك.")}
          </p>
        </section>
      )}
    </AppShell>
  );
}
