import { lazy, Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/app/app-shell";
import { ProjectsNavigation } from "@/components/projects/projects-navigation";
import { isProjectId, type ProjectsSearch } from "@/lib/projects/model";
import { permissions, useSession } from "@/lib/session";
import { pageHead } from "@/lib/seo";
import { translate as tr, useLanguage } from "@/lib/language";

// Project data/code loads only after the verified membership + effective finance-role gate.
const ProjectsModule = lazy(() =>
  import("@/components/projects/projects-module").then((m) => ({
    default: m.ProjectsModule,
  })),
);

export const Route = createFileRoute("/_authenticated/projects")({
  head: () =>
    pageHead(
      tr("مشاريع"),
      tr(
        "مشاريع داخلية بقطع وكميات ومصدر تكلفة صريح، مع إصدارات محفوظة ثابتة وتقارير قابلة للطباعة وExcel.",
      ),
    ),
  validateSearch: (search: Record<string, unknown>): ProjectsSearch => {
    const { project, tab, customer, customerId } = search;
    if (!isProjectId(project))
      return typeof customer === "string" &&
        customer.trim() &&
        customer.length <= 120
        ? {
            customer: customer.trim(),
            ...(typeof customerId === "string" && {
              customerId: customerId.slice(0, 64),
            }),
          }
        : {};
    const id = project.toLowerCase();
    return tab === "subprojects" ? { project: id, tab } : { project: id };
  },
  component: ProjectsPage,
});

function ProjectsPage() {
  useLanguage();
  const { status, current, effectiveRole, user } = useSession();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const rights = permissions(effectiveRole);
  const allowed = status === "ready" && current !== null && rights.seeProjects;
  return (
    <AppShell
      title={tr("مشاريع")}
      description={
        rights.seeFinance
          ? tr(
              "اجمع القطع والكميات واختر مصدر تكلفة كل قطعة صراحةً؛ المجهول لا يُحسب صفرًا.",
            )
          : tr("متابعة المشاريع للقراءة فقط")
      }
      actions={
        allowed && (
          <ProjectsNavigation active="projects" showJotun={rights.seeFinance} />
        )
      }
    >
      {allowed && current ? (
        <Suspense fallback={<p role="status">{tr("جارٍ تحميل المشاريع…")}</p>}>
          <ProjectsModule
            key={`${current.company_id}:${user?.id}:${effectiveRole}`}
            companyId={current.company_id}
            companyName={current.company_name}
            search={search}
            canEdit={rights.seeFinance}
            navigate={(next, afterSave = false) => {
              void navigate({ search: next, ignoreBlocker: afterSave });
            }}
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
          <p>{tr("صفحة المشاريع متاحة للمالك والمدير والمحاسب فقط.")}</p>
        </div>
      )}
    </AppShell>
  );
}
