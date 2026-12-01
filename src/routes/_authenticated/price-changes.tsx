import { lazy, Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { AppShell } from "@/components/app/app-shell";
import { permissions, useSession } from "@/lib/session";
import { pageHead } from "@/lib/seo";
import { translate as tr, useLanguage } from "@/lib/language";

const Events = lazy(() =>
  import("@/components/price-list/cost-price-events").then((m) => ({
    default: m.CostPriceEvents,
  })),
);
export const Route = createFileRoute("/_authenticated/price-changes")({
  head: () =>
    pageHead(
      tr("سجل تغيّر الأسعار"),
      tr(
        "سجل داخلي محمي لتغيّر أسعار البيع وتكلفة الخامات، دون إرسال رسائل خارجية.",
      ),
    ),
  component: EventsPage,
});
function EventsPage() {
  useLanguage();
  const { status, current, effectiveRole, user } = useSession();
  return (
    <AppShell
      title={tr("سجل تغيّر الأسعار")}
      description={tr("سجل داخلي فقط — لا تُرسل رسائل بالبريد أو واتساب.")}
    >
      {status === "ready" &&
      current &&
      permissions(effectiveRole).seeFinance ? (
        <Suspense fallback={<p>{tr("جارٍ التحميل…")}</p>}>
          <Events
            key={`${current.company_id}:${user?.id}:${effectiveRole}`}
            companyId={current.company_id}
          />
        </Suspense>
      ) : (
        <p role="alert">{tr("سجل الأسعار متاح للمالك والمحاسب فقط.")}</p>
      )}
    </AppShell>
  );
}
