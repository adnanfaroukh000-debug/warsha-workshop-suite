import { Link } from "@tanstack/react-router";
import { AppShell } from "./app-shell";
import { navForRole, type SectionPath } from "./nav-items";
import { translate as tr, useLanguage } from "@/lib/language";
import { useSession } from "@/lib/session";
import { lazy, Suspense } from "react";

const FinanceRegister = lazy(() =>
  import("@/components/operations/activity").then((m) => ({
    default: m.FinanceRegister,
  })),
);
const AuditRegister = lazy(() =>
  import("@/components/operations/activity").then((m) => ({
    default: m.AuditRegister,
  })),
);
const Treasury = lazy(() => import("@/components/operations/treasury"));
const Purchases = lazy(() => import("@/components/operations/purchases"));
const Sales = lazy(() =>
  import("@/components/operations/sales").then((m) => ({ default: m.Sales })),
);
const Vendors = lazy(() => import("@/components/operations/vendors"));
const Customers = lazy(
  () => import("@/components/customers/customer-directory"),
);

type SectionLink = {
  to: "/projects/jotun-account" | "/overview" | "/price-changes" | "/audit";
  label: string;
};

export function SectionPage({ path }: { path: SectionPath }) {
  useLanguage();
  const { effectiveRole, status, current, user } = useSession();
  const section = navForRole(effectiveRole).find((item) => item.to === path);
  if (status !== "ready" || !section)
    return (
      <AppShell title={tr("مكتبي")}>
        <p role="status">
          {tr("القائمة تعرض الأقسام المتاحة لصلاحيات حسابك.")}
        </p>
      </AppShell>
    );
  const links: SectionLink[] = [];
  let note = "";
  switch (path) {
    case "/selling":
      if (import.meta.env.MODE === "warsha-isolated" && current && user)
        return (
          <AppShell title={tr(section.label)}>
            <Suspense>
              <Sales
                company={current.company_id}
                actor={user.email ?? user.id}
              />
            </Suspense>
          </AppShell>
        );
      break;
    case "/customers":
      if (import.meta.env.MODE === "warsha-isolated" && current && user) {
        return (
          <AppShell title={tr(section.label)}>
            <Suspense fallback={<p role="status">{tr("جارٍ التحميل…")}</p>}>
              <Customers
                key={current.company_id + user.id}
                company={current.company_id}
                user={user.id}
              />
            </Suspense>
          </AppShell>
        );
      }
      note = "دليل العملاء غير مفعّل حاليًا.";
      break;
    case "/suppliers":
      if (import.meta.env.MODE === "warsha-isolated" && current && user)
        return (
          <AppShell title={tr(section.label)}>
            <Suspense>
              <Vendors
                key={current.company_id + user.id}
                company={current.company_id}
                actor={user.email ?? user.id}
              />
            </Suspense>
          </AppShell>
        );
      links.push({ to: "/projects/jotun-account", label: "حساب جوتن" });
      break;
    case "/purchases":
      if (import.meta.env.MODE === "warsha-isolated" && current && user)
        return (
          <AppShell title={tr(section.label)}>
            <Suspense>
              <Purchases
                key={current.company_id + user.id}
                company={current.company_id}
                actor={user.email ?? user.id}
              />
            </Suspense>
          </AppShell>
        );
      links.push({ to: "/projects/jotun-account", label: "فواتير شراء جوتن" });
      break;
    case "/treasury":
      if (import.meta.env.MODE === "warsha-isolated" && current && user)
        return (
          <AppShell title={tr(section.label)}>
            <Suspense>
              <Treasury
                key={current.company_id + user.id}
                company={current.company_id}
                actor={user.email ?? user.id}
              />
            </Suspense>
          </AppShell>
        );
      note = "المتاح حاليًا هو سجل المدفوعات لجوتن.";
      links.push({ to: "/projects/jotun-account", label: "مدفوعات جوتن" });
      break;
    case "/administration":
      links.push({ to: "/overview", label: "نظرة عامة" });
      if (effectiveRole === "owner" || effectiveRole === "accountant")
        links.push({ to: "/price-changes", label: "سجل تغيّر الأسعار" });
      if (effectiveRole === "owner" || effectiveRole === "auditor")
        links.push({ to: "/audit", label: "سجل التدقيق" });
      break;
  }
  return (
    <AppShell title={tr(section.label)}>
      {note && <p className="mb-4 text-sm text-muted-foreground">{tr(note)}</p>}
      <div className="grid gap-3 sm:grid-cols-2">
        {links.map((link) => (
          <Link
            key={link.to}
            to={link.to}
            className="rounded-lg border border-border bg-card p-4 font-semibold hover:bg-muted focus-visible:outline-ring"
          >
            {tr(link.label)}
          </Link>
        ))}
      </div>
      {path === "/administration" &&
        import.meta.env.MODE === "warsha-isolated" &&
        current && (
          <Suspense>
            {effectiveRole === "owner" || effectiveRole === "accountant" ? (
              <FinanceRegister
                company={current.company_id}
                owner={effectiveRole === "owner"}
              />
            ) : effectiveRole === "auditor" ? (
              <AuditRegister company={current.company_id} />
            ) : effectiveRole === "admin" ? (
              <Link className="mt-4 inline-block underline" to="/team">
                {tr("الفريق")}
              </Link>
            ) : null}
          </Suspense>
        )}
    </AppShell>
  );
}
