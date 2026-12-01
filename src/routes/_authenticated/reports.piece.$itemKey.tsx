import { lazy, Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/app/app-shell";
import { permissions, useSession } from "@/lib/session";
import { pageHead } from "@/lib/seo";
import { translate as tr, useLanguage } from "@/lib/language";

const PieceReportView = lazy(() =>
  import("@/components/projects/cost-report").then((m) => ({
    default: m.PieceReportView,
  })),
);

export const Route = createFileRoute("/_authenticated/reports/piece/$itemKey")({
  head: () =>
    pageHead(
      tr("تقرير تكلفة قطعة"),
      tr(
        "سعر البيع وتكلفة التصنيع الحالية والتكلفة المستوردة من PDF لقطعة واحدة، للطباعة أو Excel.",
      ),
    ),
  component: Page,
});

function Page() {
  useLanguage();
  const { itemKey } = Route.useParams();
  const key =
    /^[1-9]\d{0,9}$/.test(itemKey) && Number(itemKey) <= 2147483647
      ? Number(itemKey)
      : null;
  const { status, current, effectiveRole, user } = useSession();
  const allowed =
    status === "ready" &&
    current !== null &&
    permissions(effectiveRole).seeFinance;
  return (
    <AppShell
      title={tr("تقرير تكلفة قطعة")}
      description={tr("قيم حالية مقروءة الآن من الخادم.")}
    >
      {allowed && current && key !== null ? (
        <Suspense fallback={<p role="status">{tr("جارٍ تحميل التقرير…")}</p>}>
          <PieceReportView
            key={`${current.company_id}:${user?.id}:${effectiveRole}`}
            companyId={current.company_id}
            companyName={current.company_name}
            itemKey={key}
          />
        </Suspense>
      ) : (
        <div
          className="flex items-center gap-3 border border-border p-5"
          role="alert"
        >
          <ShieldAlert
            className="h-5 w-5 text-muted-foreground"
            aria-hidden="true"
          />
          <p>
            {allowed
              ? tr("رابط تقرير غير صالح.")
              : tr("التقارير متاحة للمالك والمحاسب فقط.")}
          </p>
        </div>
      )}
    </AppShell>
  );
}
