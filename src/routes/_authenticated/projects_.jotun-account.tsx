import { lazy, Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/app/app-shell";
import { ProjectsNavigation } from "@/components/projects/projects-navigation";
import { permissions, useSession } from "@/lib/session";
import { pageHead } from "@/lib/seo";
import { translate as tr, useLanguage } from "@/lib/language";

// Ledger code/data load only after the verified membership + effective finance-role gate.
const JotunAccount = lazy(() =>
  import("@/components/supplier/jotun-account").then((m) => ({
    default: m.JotunAccount,
  })),
);

export const Route = createFileRoute("/_authenticated/projects_/jotun-account")(
  {
    head: () =>
      pageHead(
        tr("حساب جوتن"),
        tr(
          "حساب مورد داخلي لجوتن: فواتير الشراء والمدفوعات المسددة والرصيد، مع كشف قابل للطباعة وExcel.",
        ),
      ),
    component: Page,
  },
);

function Page() {
  useLanguage();
  const { status, current, effectiveRole, user } = useSession();
  const allowed =
    status === "ready" &&
    current !== null &&
    permissions(effectiveRole).seeFinance;
  return (
    <AppShell
      title={tr("حساب جوتن")}
      description={tr(
        "حساب مورد: فواتير ومدفوعات ورصيد. موجب = علينا لجوتن، سالب = رصيد لصالحنا.",
      )}
      actions={allowed && <ProjectsNavigation active="jotun" />}
    >
      {allowed && current ? (
        <Suspense fallback={<p role="status">{tr("جارٍ تحميل حساب جوتن…")}</p>}>
          <JotunAccount
            key={`${current.company_id}:${user?.id}:${effectiveRole}`}
            companyId={current.company_id}
            companyName={current.company_name}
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
          <p>{tr("حساب جوتن متاح للمالك والمحاسب فقط.")}</p>
        </div>
      )}
    </AppShell>
  );
}
