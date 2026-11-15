import { lazy, Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app/app-shell";
import { useSession } from "@/lib/session";
import { pageHead } from "@/lib/seo";
const OwnerTeam = lazy(() => import("@/components/team/owner-team").then(m => ({ default: m.OwnerTeam })));
export const Route = createFileRoute("/_authenticated/team")({
  head: () => pageHead("الفريق والصلاحيات", "إدارة الموظفين والدعوات وآخر نشاط مسجل للمالك فقط."),
  component: TeamPage,
});
function TeamPage() {
  const { status, effectiveRole, current, user } = useSession();
  if (status !== "ready" || effectiveRole !== "owner" || !current || !user)
    return <AppShell title="الفريق والصلاحيات"><p role="alert">إدارة الفريق متاحة للمالك فقط.</p></AppShell>;
  return <Suspense fallback={<AppShell title="الفريق والصلاحيات"><p role="status">جارٍ تحميل الفريق…</p></AppShell>}><OwnerTeam key={`${current.company_id}:${user.id}:${effectiveRole}`} company={current.company_id} user={user.id} role={effectiveRole} /></Suspense>;
}