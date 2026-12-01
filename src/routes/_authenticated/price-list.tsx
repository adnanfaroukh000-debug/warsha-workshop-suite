import { lazy, Suspense } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/app/app-shell";
import { permissions, useSession } from "@/lib/session";
import { pageHead } from "@/lib/seo";
import {
  parseCostFilter,
  parseNameSearch,
  type CostFilter,
} from "@/lib/costing-status";
import { translate as tr, useLanguage } from "@/lib/language";

// Load reference prices/images only after the existing membership/financial gate passes.
const ProductSpecs = lazy(
  () => import("@/components/operations/product-specs"),
);
const PriceListTable = lazy(() =>
  import("@/components/price-list/price-list-table").then((m) => ({
    default: m.PriceListTable,
  })),
);

export const Route = createFileRoute("/_authenticated/price-list")({
  validateSearch: (
    search: Record<string, unknown>,
  ): { status?: CostFilter; q?: string } => {
    const status = parseCostFilter(search["status"]);
    const q = parseNameSearch(search["q"]);
    return { ...(status !== "all" ? { status } : {}), ...(q ? { q } : {}) };
  },
  head: () =>
    pageHead(
      tr("القطع والأسعار والتكلفة"),
      tr(
        "سعر البيع شامل الربح وتكلفة القطعة بدون الربح، محسوبة من تفاصيل الخامات والمصنعية والمصاريف.",
      ),
    ),
  component: PriceListPage,
});

function PriceListPage() {
  useLanguage();
  const { status, current, effectiveRole, user } = useSession();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const allowed =
    status === "ready" &&
    current !== null &&
    permissions(effectiveRole).seeFinance;
  return (
    <AppShell
      title={tr("القطع والأسعار والتكلفة")}
      description={tr(
        "سعر البيع مستقل عن تكلفة التصنيع؛ لا تُحسب التكلفة إلا من تفاصيل محفوظة.",
      )}
    >
      {allowed && current ? (
        <Suspense
          fallback={<p role="status">{tr("جارٍ تحميل قائمة الأسعار…")}</p>}
        >
          {import.meta.env.MODE === "warsha-isolated" && user && (
            <ProductSpecs
              company={current.company_id}
              actor={user.email ?? user.id}
            />
          )}
          <PriceListTable
            key={`${current.company_id}:${user?.id}:${effectiveRole}`}
            companyId={current.company_id}
            filter={search.status ?? "all"}
            q={search.q ?? ""}
            onSearchChange={({ q, filter }) =>
              void navigate({
                search: {
                  ...(filter !== "all" ? { status: filter } : {}),
                  ...(q ? { q: q.slice(0, 100) } : {}),
                },
                replace: true,
              })
            }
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
          <p>{tr("قائمة الأسعار متاحة للمالك والمحاسب فقط.")}</p>
        </div>
      )}
    </AppShell>
  );
}
