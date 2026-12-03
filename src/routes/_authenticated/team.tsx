import { lazy, Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app/app-shell";
import { permissions, useSession } from "@/lib/session";
import { pageHead } from "@/lib/seo";
import { translate as tr, useLanguage } from "@/lib/language";

const OwnerTeam = lazy(() =>
  import("@/components/team/owner-team").then((m) => ({
    default: m.OwnerTeam,
  })),
);
const AdminTeam = lazy(() =>
  import("@/components/team/admin-team").then((m) => ({
    default: m.AdminTeam,
  })),
);
export const Route = createFileRoute("/_authenticated/team")({
  head: () => pageHead(tr("الفريق"), tr("صفحة الفريق للمالك والأدمن.")),
  component: TeamPage,
});
function TeamPage() {
  useLanguage();
  const { status, effectiveRole, current, user } = useSession();
  if (
    status !== "ready" ||
    !permissions(effectiveRole).viewTeam ||
    !current ||
    !user
  )
    return (
      <AppShell title={tr("الفريق")}>
        <p role="alert">{tr("صفحة الفريق متاحة للمالك والأدمن فقط.")}</p>
      </AppShell>
    );
  const key = `${current.company_id}:${user.id}:${effectiveRole}`;
  return (
    <Suspense
      fallback={
        <AppShell title={tr("الفريق")}>
          <p role="status">{tr("جارٍ تحميل الفريق…")}</p>
        </AppShell>
      }
    >
      {effectiveRole === "admin" ? (
        <AdminTeam key={key} company={current.company_id} user={user.id} />
      ) : (
        <OwnerTeam
          key={key}
          company={current.company_id}
          user={user.id}
          role="owner"
        />
      )}
    </Suspense>
  );
}
