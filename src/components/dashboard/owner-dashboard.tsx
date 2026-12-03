import { useState, type ReactNode } from "react";
import { ListSearch } from "@/components/app/list-search";
import { matchesSearch } from "@/lib/projects/workspace";
import { Link } from "@tanstack/react-router";
import { OwnerQueues } from "./owner-queues";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpLeft,
  Calculator,
  FolderOpen,
  RefreshCw,
  UsersRound,
  WalletCards,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { countByFilter } from "@/lib/costing-status";
import {
  formatDate,
  formatDateTime,
  formatInt,
  formatPercent,
} from "@/lib/format";
import { translate as tr, useLanguage } from "@/lib/language";
import { pdfCatalogKey, readPdfCatalog } from "@/lib/pdf-import/catalog";
import { costingKey, listPieceRecipes } from "@/lib/piece-cost-api";
import { formatListPrice } from "@/lib/price-list";
import { listProjectsInScope, projectsKey } from "@/lib/projects/api";
import { useFinanceRead } from "@/lib/projects/identity";
import { readAccount, supplierKey } from "@/lib/supplier/api";
import { balanceLabel } from "@/lib/supplier/model";
import { readTeam, teamKey } from "@/lib/team-activity";
import { listInvitations } from "@/lib/warsha-api";

function SummaryCard({
  icon: Icon,
  label,
  value,
  detail,
  action,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  detail: string;
  action: ReactNode;
}) {
  return (
    <article className="flex min-w-0 flex-col border border-border border-t-2 border-t-brass bg-card p-4 sm:p-5">
      <div className="flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-muted text-brass">
          <Icon className="size-[18px]" aria-hidden="true" />
        </span>
        <h2 className="text-sm font-semibold text-muted-foreground">{label}</h2>
      </div>
      <p className="mt-3 text-2xl font-bold tabular-nums [overflow-wrap:anywhere]">
        <bdi>{value}</bdi>
      </p>
      <p className="mt-1 flex-1 text-xs leading-relaxed text-muted-foreground">
        {detail}
      </p>
      <div className="mt-3 border-t border-border pt-2">{action}</div>
    </article>
  );
}

export function OwnerDashboard({
  company,
  user,
}: {
  company: string;
  user: string;
}) {
  useLanguage();
  const client = useQueryClient();
  const membersKey = teamKey(company, user, "owner");
  const invitationsKey = [...membersKey, "invitations"];
  const recentKey = projectsKey(company, "dashboard", "recent");
  const jotunKey = supplierKey(company, "head");
  const catalogKey = pdfCatalogKey(company);
  const recipesKey = costingKey(company, "recipes");
  const team = useQuery({
    queryKey: membersKey,
    queryFn: ({ signal }) => readTeam(company, signal),
    retry: false,
  });
  const invitations = useQuery({
    queryKey: invitationsKey,
    queryFn: () => listInvitations(company),
    retry: false,
  });
  const projects = useQuery({
    queryKey: recentKey,
    queryFn: ({ signal }) => listProjectsInScope(company, null, null, signal),
    retry: false,
  });
  const jotun = useQuery({
    queryKey: jotunKey,
    queryFn: ({ signal }) => readAccount(company, null, signal),
    retry: false,
  });
  const catalog = useQuery({
    queryKey: catalogKey,
    queryFn: ({ signal }) => readPdfCatalog(company, signal),
    retry: false,
  });
  const recipes = useQuery({
    queryKey: recipesKey,
    queryFn: ({ signal }) => listPieceRecipes(company, signal),
    retry: false,
  });

  const members = useFinanceRead(team, membersKey);
  const pending = useFinanceRead(invitations, invitationsKey);
  const projectRead = useFinanceRead(projects, recentKey);
  const accountRead = useFinanceRead(jotun, jotunKey);
  const catalogRead = useFinanceRead(catalog, catalogKey);
  const recipesRead = useFinanceRead(recipes, recipesKey);
  const sections = [
    { query: team, read: members },
    { query: invitations, read: pending },
    { query: projects, read: projectRead },
    { query: jotun, read: accountRead },
    { query: catalog, read: catalogRead },
    { query: recipes, read: recipesRead },
  ];
  const refreshing = sections.some(({ query }) => query.isFetching);
  const restricted = sections.some(({ read }) => read.denied);
  const failed = sections.some(
    ({ query, read }) => query.isError && !read.denied,
  );
  const stale = sections.flatMap(({ read }) =>
    read.stale ? [read.updatedAt] : [],
  );
  const [query, setQuery] = useState("");
  const recent = projectRead.data?.items
    .slice(0, 5)
    .filter((p) => matchesSearch(query, p.name));
  const activeMembers = members.data?.members.filter(
    (member) => member.active,
  ).length;
  const pendingCount = pending.data?.length;
  const balance = accountRead.data?.balance_piastres;
  const pieceKeys = catalogRead.data?.pieces.map((piece) => piece.key);
  const counts =
    pieceKeys && recipesRead.data
      ? countByFilter(pieceKeys, recipesRead.data)
      : undefined;
  const coverage =
    counts && counts.all > 0 ? counts.calculated / counts.all : null;

  function refreshDashboard() {
    if (import.meta.env.MODE === "warsha-isolated")
      void client.invalidateQueries({
        queryKey: projectsKey(company, "tree", "root"),
      });
    void Promise.allSettled(sections.map(({ query }) => query.refetch()));
  }

  return (
    <div className="space-y-6">
      <section aria-label={tr("ملخص العمل")} className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-bold">{tr("ملخص العمل")}</h2>
          <Button
            variant="outline"
            onClick={refreshDashboard}
            disabled={refreshing}
          >
            <RefreshCw
              className={refreshing ? "size-4 animate-spin" : "size-4"}
              aria-hidden="true"
            />
            {tr("تحديث اللوحة")}
          </Button>
        </div>
        {restricted && (
          <p
            role="status"
            className="border-s-2 border-brass bg-muted p-3 text-sm"
          >
            {tr("جارٍ التحقق من صلاحية عرض البيانات.")}
          </p>
        )}
        {failed && (
          <p
            role="status"
            className="border-s-2 border-brass bg-muted p-3 text-sm"
          >
            {stale.length
              ? tr(
                  "تعذّر تحديث بعض البيانات. أقدم قراءة معروضة من {0}.",
                  formatDateTime(new Date(Math.min(...stale)).toISOString()),
                )
              : tr("تعذّر تحميل بعض بيانات اللوحة. جرّب تحديث اللوحة.")}
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-3">
          <SummaryCard
            icon={FolderOpen}
            label={tr("المشاريع الرئيسية")}
            value={
              projectRead.data
                ? formatInt(projectRead.data.items.length) +
                  (projectRead.data.next ? "+" : "")
                : "—"
            }
            detail={tr("المشاريع المحفوظة في قائمة المشاريع الرئيسية")}
            action={
              <Button variant="link" asChild className="px-0">
                <Link to="/projects" search={{}}>
                  {tr("كل المشاريع")}
                </Link>
              </Button>
            }
          />
          <SummaryCard
            icon={WalletCards}
            label={tr("رصيد حساب جوتن")}
            value={balance != null ? formatListPrice(Math.abs(balance)) : "—"}
            detail={
              balance === undefined
                ? tr("رصيد المورد من آخر كشف متاح")
                : tr(balanceLabel(balance))
            }
            action={
              <Button variant="link" asChild className="px-0">
                <Link to="/projects/jotun-account">{tr("فتح حساب جوتن")}</Link>
              </Button>
            }
          />
          <SummaryCard
            icon={UsersRound}
            label={tr("أعضاء الفريق النشطون")}
            value={activeMembers === undefined ? "—" : formatInt(activeMembers)}
            detail={
              pendingCount === undefined
                ? tr("دعوات معلّقة")
                : tr("الدعوات المعلّقة {0}", formatInt(pendingCount))
            }
            action={
              <Button variant="link" asChild className="px-0">
                <Link to="/team">{tr("الفريق")}</Link>
              </Button>
            }
          />
        </div>
      </section>

      {import.meta.env.MODE === "warsha-isolated" && !restricted && (
        <OwnerQueues company={company} />
      )}
      <div className="grid min-w-0 items-start gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <section
          aria-labelledby="owner-recent-projects"
          className="min-w-0 border border-border bg-card"
        >
          <header className="border-b border-border px-4 py-4 sm:px-5">
            <h2 id="owner-recent-projects" className="text-lg font-bold">
              {tr("آخر المشاريع الرئيسية")}
            </h2>
            <ListSearch
              label="بحث في آخر المشاريع"
              value={query}
              onChange={setQuery}
            />
          </header>
          {projects.isPending && (
            <p role="status" className="p-4 text-sm">
              {tr("جارٍ تحميل المشاريع…")}
            </p>
          )}
          {recent?.length === 0 && (
            <p className="p-4 text-sm text-muted-foreground">
              {tr(
                query ? "لا توجد نتائج مطابقة." : "لا توجد مشاريع محفوظة بعد",
              )}
            </p>
          )}
          {recent && recent.length > 0 && (
            <ul className="divide-y divide-border">
              {recent.map((project) => (
                <li key={project.id}>
                  <Link
                    to="/projects"
                    search={{ project: project.id }}
                    className="grid gap-2 p-4 hover:bg-muted/60 focus-visible:outline-2 focus-visible:-outline-offset-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:px-5"
                  >
                    <span className="min-w-0">
                      <bdi className="block break-words font-semibold">
                        {project.name}
                      </bdi>
                      <span className="text-xs text-muted-foreground">
                        {tr(
                          project.line_count === 1
                            ? "{0} بند · {1}"
                            : "عدد البنود {0} · {1}",
                          formatInt(project.line_count),
                          formatDate(project.updated_at),
                        )}
                      </span>
                    </span>
                    <span className="flex min-w-0 items-center justify-between gap-2 text-sm sm:justify-end">
                      <bdi className="font-medium tabular-nums [overflow-wrap:anywhere]">
                        {project.cost_total_piastres === null
                          ? tr("التكلفة غير مكتملة")
                          : formatListPrice(project.cost_total_piastres)}
                      </bdi>
                      <ArrowUpLeft
                        className="size-4 shrink-0 text-brass ltr:rotate-90"
                        aria-hidden="true"
                      />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section
          aria-labelledby="owner-cost-summary"
          className="min-w-0 border border-border bg-card"
        >
          <header className="flex items-center gap-3 border-b border-border px-4 py-4 sm:px-5">
            <Calculator
              className="size-5 shrink-0 text-brass"
              aria-hidden="true"
            />
            <h2 id="owner-cost-summary" className="text-lg font-bold">
              {tr("ملخص تكاليف القطع")}
            </h2>
          </header>
          <div className="space-y-3 px-4 py-4 sm:px-5">
            {(catalog.isPending || recipes.isPending) && (
              <p role="status" className="text-sm">
                {tr("جارٍ تحميل ملخص التكلفة…")}
              </p>
            )}
            {counts && coverage !== null && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-baseline justify-between gap-1">
                  <span className="text-sm">
                    {tr(
                      "تم حساب تكلفة {0} من {1} قطعة",
                      formatInt(counts.calculated),
                      formatInt(counts.all),
                    )}
                  </span>
                  <bdi className="text-xl font-bold tabular-nums">
                    {formatPercent(coverage)}
                  </bdi>
                </div>
                <progress
                  className="block h-2 w-full overflow-hidden rounded-full accent-primary"
                  aria-label={tr("نسبة القطع التي حُسبت تكلفتها")}
                  value={counts.calculated}
                  max={counts.all}
                />
              </div>
            )}
            <nav
              aria-label={tr("متابعة تكاليف القطع")}
              className="divide-y divide-border text-sm"
            >
              <Link
                to="/price-list"
                search={{ status: "missing" }}
                className="flex min-h-11 items-center justify-between gap-2 py-2 text-primary hover:underline"
              >
                <span>{tr("القطع التي لم تُحسب بعد")}</span>
                <bdi className="shrink-0 font-semibold tabular-nums">
                  {counts ? formatInt(counts.missing) : "—"}
                </bdi>
              </Link>
              <Link
                to="/price-list"
                search={{ status: "changed" }}
                className="flex min-h-11 items-center justify-between gap-2 py-2 text-primary hover:underline"
              >
                <span>{tr("قطع تغيّرت أسعار خاماتها")}</span>
                <bdi className="shrink-0 font-semibold tabular-nums">
                  {counts ? formatInt(counts.changed) : "—"}
                </bdi>
              </Link>
            </nav>
          </div>
        </section>
      </div>
    </div>
  );
}
