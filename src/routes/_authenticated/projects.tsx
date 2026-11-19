import { lazy, Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/app/app-shell";
import { permissions, useSession } from "@/lib/session";
import { pageHead } from "@/lib/seo";

// Project data/code loads only after the verified membership + effective finance-role gate.
const ProjectsModule = lazy(() => import("@/components/projects/projects-module").then((m) => ({ default: m.ProjectsModule })));

export const Route = createFileRoute("/_authenticated/projects")({
  head: () => pageHead("مشاريع", "مشاريع داخلية بقطع وكميات ومصدر تكلفة صريح، مع إصدارات محفوظة ثابتة وتقارير قابلة للطباعة وExcel."),
  component: ProjectsPage,
});

function ProjectsPage() {
  const { status, current, effectiveRole, user } = useSession();
  const allowed = status === "ready" && current !== null && permissions(effectiveRole).seeFinance;
  return (
    <AppShell title="مشاريع" description="اجمع القطع والكميات واختر مصدر تكلفة كل قطعة صراحةً؛ المجهول لا يُحسب صفرًا.">
      {allowed && current ? (
        <Suspense fallback={<p role="status">جارٍ تحميل المشاريع…</p>}>
          <ProjectsModule key={`${current.company_id}:${user?.id}:${effectiveRole}`} companyId={current.company_id} companyName={current.company_name} />
        </Suspense>
      ) : (
        <div className="flex items-center gap-3 border border-border p-5" role="alert">
          <ShieldAlert className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          <p>صفحة المشاريع متاحة للمالك والمحاسب فقط.</p>
        </div>
      )}
    </AppShell>
  );
}
