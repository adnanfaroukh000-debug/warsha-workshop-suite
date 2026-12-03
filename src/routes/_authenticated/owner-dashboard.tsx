import { lazy, Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app/app-shell";
import { useSession } from "@/lib/session";
import { pageHead } from "@/lib/seo";
import { translate as tr, useLanguage } from "@/lib/language";

const OwnerDashboard = lazy(() =>
  import("@/components/dashboard/owner-dashboard").then((m) => ({
    default: m.OwnerDashboard,
  })),
);

export const Route = createFileRoute("/_authenticated/owner-dashboard")({
  head: () =>
    pageHead(
      tr("لوحة المالك"),
      tr("تابع المشاريع وتكاليف القطع ورصيد جوتن والفريق من مكان واحد."),
    ),
  component: OwnerDashboardPage,
});

function OwnerDashboardPage() {
  useLanguage();
  const { status, current, user, effectiveRole, isRealOwner } = useSession();
  const owner =
    status === "ready" &&
    current &&
    user &&
    isRealOwner &&
    effectiveRole === "owner";
  return (
    <AppShell
      title={tr("لوحة المالك")}
      description={tr(
        "تابع المشاريع وتكاليف القطع ورصيد جوتن والفريق من مكان واحد.",
      )}
    >
      {owner ? (
        <Suspense
          fallback={<p role="status">{tr("جارٍ تحميل لوحة المالك…")}</p>}
        >
          <OwnerDashboard
            key={`${current.company_id}:${user.id}`}
            company={current.company_id}
            user={user.id}
          />
        </Suspense>
      ) : (
        <p role="alert">{tr("لوحة المالك متاحة للمالك فقط.")}</p>
      )}
    </AppShell>
  );
}
