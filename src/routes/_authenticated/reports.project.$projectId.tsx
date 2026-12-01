import { lazy, Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/app/app-shell";
import { permissions, useSession } from "@/lib/session";
import { pageHead } from "@/lib/seo";
import { translate as tr, useLanguage } from "@/lib/language";

const ProjectReport = lazy(() =>
  import("@/components/projects/cost-report").then((m) => ({
    default: m.ProjectReport,
  })),
);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const Route = createFileRoute(
  "/_authenticated/reports/project/$projectId",
)({
  validateSearch: (s: Record<string, unknown>): { v?: number } => {
    const v = Number(s["v"]);
    return Number.isInteger(v) && v >= 1 && v < 2147483647 ? { v } : {};
  },
  head: () =>
    pageHead(
      tr("تقرير تكلفة مشروع"),
      tr("نسخة محفوظة ثابتة من مشروع داخلي للطباعة أو الحفظ PDF من المتصفح."),
    ),
  component: Page,
});

function Page() {
  useLanguage();
  const { projectId } = Route.useParams();
  const { v } = Route.useSearch();
  const { status, current, effectiveRole, user } = useSession();
  const allowed =
    status === "ready" &&
    current !== null &&
    permissions(effectiveRole).seeFinance;
  return (
    <AppShell
      title={tr("تقرير تكلفة مشروع")}
      description={tr("نسخة محفوظة ثابتة بقيم وقت الحفظ.")}
    >
      {allowed && current && UUID.test(projectId) ? (
        <Suspense fallback={<p role="status">{tr("جارٍ تحميل التقرير…")}</p>}>
          <ProjectReport
            key={`${current.company_id}:${user?.id}:${effectiveRole}`}
            companyId={current.company_id}
            companyName={current.company_name}
            projectId={projectId}
            version={v ?? null}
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
