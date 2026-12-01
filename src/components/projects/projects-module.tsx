import { useEffect, useMemo, useRef, useState } from "react";
import { ProjectFinancials } from "@/components/operations/sales";
import { Link } from "@tanstack/react-router";
import {
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  FolderOpen,
  Loader2,
  Plus,
  Printer,
  FileSpreadsheet,
  Trash2,
  Pin,
  PinOff,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  RouteLeaveGuard,
  UnsavedChangesDialog,
} from "@/components/app/unsaved-guard";
import { readPdfCatalog, pdfCatalogKey } from "@/lib/pdf-import/catalog";
import { formatDateTime } from "@/lib/format";
import { formatListPrice } from "@/lib/price-list";
import {
  type ProjectCursor,
  getProjectRevision,
  listProjectsInScope,
  previewProject,
  projectsKey,
  saveProjectRevision,
  type SaveRequest,
} from "@/lib/projects/api";
import {
  COST_SOURCES,
  COST_SOURCE_LABELS,
  SUPPLIER_OPTIONS,
  draftFromRevision,
  draftSignature,
  emptyDraft,
  isProjectId,
  supplierLabel,
  validateDraft,
  type CostSource,
  type ProjectDraft,
  type ProjectPreview,
  type ProjectRevision,
  type ProjectSummary,
  type ProjectsSearch,
} from "@/lib/projects/model";
import { readProjectTree } from "@/lib/projects/browse";
import { useSession } from "@/lib/session";
import {
  projectSheet,
  safeFilename,
  sheetToXlsxBlob,
  downloadBlob,
} from "@/lib/projects/report-sheets";
import {
  useFinanceIdentity,
  useFinanceRead,
  isAuthDenial,
  blockIdentity,
} from "@/lib/projects/identity";
import { ResolvedLines, TotalsBlock } from "./resolved-lines";
import { ProjectRollup } from "./project-rollup";
import { JotunAccountLink } from "@/components/supplier/jotun-link";
import { translate as tr, useLanguage } from "@/lib/language";
import { readOperations } from "@/lib/workshop-operations";
import { Collections } from "@/components/operations/collections";
import { ProjectPdf } from "./project-pdf";
import { listCustomers } from "@/lib/customer-preview";
import { projectPdfFile } from "@/lib/projects/preview-pdf-file";

import {
  draftStorage,
  dueThisWeek,
  isolatedProjects,
  projectStages,
  searchText,
  type SavedDraft,
} from "@/lib/projects/workspace";
import { PdfLines, RevisionDifference } from "./project-review-tools";

type Editor = {
  previous?: ProjectRevision;
  id: string;
  parentId: string | null;
  baseVersion: number;
  initial: ProjectDraft;
};
const selectCls =
  "min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm";
type Pins = { ids: string[]; toggle: (id: string) => void };

function useProjectPins(companyId: string): Pins {
  const { user } = useSession();
  const key = user ? `warsha:pinned-projects:${companyId}:${user.id}` : null;
  const [stored, setStored] = useState<{ key: string; ids: string[] }>();
  useEffect(() => {
    if (!key) return;
    let ids: string[] = [];
    try {
      const value: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
      if (Array.isArray(value)) ids = [...new Set(value.filter(isProjectId))];
    } catch {
      /* Keep pins available for the current session if storage is unavailable. */
    }
    setStored({ key, ids });
  }, [key]);
  const ids = stored && stored.key === key ? stored.ids : [];
  return {
    ids,
    toggle(id) {
      if (!key || stored?.key !== key) return;
      const next = ids.includes(id)
        ? ids.filter((item) => item !== id)
        : [id, ...ids];
      setStored({ key, ids: next });
      try {
        localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* The in-memory pins are still usable. */
      }
    },
  };
}

export function ProjectsModule({
  companyId,
  companyName,
  search,
  canEdit,
  navigate,
}: {
  companyId: string;
  companyName: string;
  search: ProjectsSearch;
  canEdit: boolean;
  navigate: (search: ProjectsSearch, afterSave?: boolean) => void;
}) {
  const [editor, setEditor] = useState<Editor | null>(null);
  const pins = useProjectPins(companyId);
  const { user } = useSession();
  useEffect(() => {
    setEditor(null);
  }, [search.project, search.tab]);
  function open(id: string) {
    navigate({ project: id });
  }
  function create(parentId: string | null = null) {
    setEditor({
      id: crypto.randomUUID(),
      parentId,
      baseVersion: 0,
      initial: {
        ...emptyDraft(),
        ...(search.customer && { customerName: search.customer }),
        ...(search.customerId && { customerId: search.customerId }),
      },
    });
  }

  if (editor && canEdit)
    return (
      <ProjectEditor
        companyId={companyId}
        projectId={editor.id}
        parentId={editor.parentId}
        baseVersion={editor.baseVersion}
        initial={editor.initial}
        {...(editor.previous && { previous: editor.previous })}
        {...(isolatedProjects &&
          !editor.baseVersion && { onSaveDraft: () => setEditor(null) })}
        onCancel={() => setEditor(null)}
        onSaved={(r) => {
          if (isolatedProjects && user && !editor.baseVersion)
            draftStorage(companyId, user.id).remove(editor.id);
          setEditor(null);
          navigate({ project: r.project_id }, true);
        }}
      />
    );
  if (search.project)
    return (
      <ProjectView
        key={search.project}
        companyId={companyId}
        companyName={companyName}
        id={search.project}
        tab={search.tab}
        canEdit={canEdit}
        onResume={setEditor}
        onOpen={open}
        onNewChild={() => create(search.project)}
        pins={pins}
        onEdit={(r) =>
          setEditor({
            id: r.project_id,
            parentId: null,
            baseVersion: r.head_version ?? r.version,
            initial: draftFromRevision(r),
            previous: r,
          })
        }
      />
    );
  return (
    <ProjectList
      {...search}
      clearCustomer={() => navigate({})}
      onResume={setEditor}
      companyId={companyId}
      parentId={null}
      onOpen={open}
      onNew={canEdit ? () => create() : undefined}
      pins={pins}
    />
  );
}

function ProjectList({
  companyId,
  parentId,
  onOpen,
  onNew,
  pins,
  onResume,
  customer,
  customerId,
  clearCustomer,
}: {
  customer?: string;
  customerId?: string;
  clearCustomer?: () => void;
  onResume: (row: SavedDraft) => void;
  companyId: string;
  parentId: string | null;
  onOpen: (id: string) => void;
  onNew: (() => void) | undefined;
  pins: Pins;
}) {
  useLanguage();
  const [input, setInput] = useState("");
  const [stage, setStage] = useState("");
  const [week, setWeek] = useState(false);
  const { user } = useSession();
  const term = searchText(input);
  const filtering = Boolean(term || stage || week || customer);
  const nested = parentId !== null;
  const key = projectsKey(companyId, "scope", parentId ?? "root");
  const q = useInfiniteQuery({
    queryKey: key,
    initialPageParam: null as ProjectCursor | null,
    queryFn: ({ signal, pageParam }) =>
      listProjectsInScope(companyId, parentId, pageParam, signal),
    getNextPageParam: (last) => last.next,
  });
  const gate = useFinanceRead(q, key, "projects");
  const searchKey = projectsKey(companyId, "tree", parentId ?? "root");
  const search = useQuery({
    queryKey: searchKey,
    enabled: filtering,
    retry: false,
    queryFn: ({ signal }) => readProjectTree(companyId, parentId, signal),
  });
  const results = useFinanceRead(search, searchKey, "projects");
  function matches(
    p: Pick<
      ProjectDraft,
      "name" | "customerName" | "customerId" | "stage" | "due"
    >,
  ) {
    const clientMatches =
      !customer ||
      (p.customerId && customerId
        ? p.customerId === customerId
        : searchText(p.customerName) === searchText(customer));
    return (
      clientMatches &&
      (!stage || p.stage === stage) &&
      (!week || dueThisWeek(p.due)) &&
      [p.name, p.customerName].some((value) => searchText(value).includes(term))
    );
  }
  const matching = results.data?.filter(matches);
  const descendants = new Set(results.data?.map((p) => p.id));
  const drafts =
    isolatedProjects &&
    user &&
    onNew &&
    gate.data &&
    !gate.denied &&
    (!filtering || results.data)
      ? draftStorage(companyId, user.id)
          .list()
          .filter(
            (row) =>
              (row.parentId === parentId ||
                (filtering &&
                  (!parentId ||
                    (row.parentId && descendants.has(row.parentId))))) &&
              matches(row.initial),
          )
      : [];
  const showPins =
    !nested && !filtering && !!gate.data && !gate.denied && pins.ids.length > 0;
  const items = filtering
    ? search.isError
      ? undefined
      : matching
    : gate.data?.pages
        .flatMap((p) => p.items)
        .filter((p) => !showPins || !pins.ids.includes(p.id));
  const sorted = items?.sort(
    (a, b) => Number(pins.ids.includes(b.id)) - Number(pins.ids.includes(a.id)),
  );
  const visibleQuery = filtering ? search : q;
  return (
    <section
      aria-label={nested ? tr("المشاريع الفرعية") : tr("المشاريع المحفوظة")}
      className="space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        {nested ? (
          <h3 className="text-lg font-bold">{tr("المشاريع الفرعية")}</h3>
        ) : (
          <p className="max-w-2xl text-sm text-muted-foreground">
            {tr(
              "كل حفظ ينشئ إصدارًا ثابتًا بالأسعار والتكاليف وقت المراجعة؛ لا يُعاد تسعير الإصدارات القديمة تلقائيًا.",
            )}
          </p>
        )}
        {onNew && (
          <Button className="min-h-11" onClick={onNew} disabled={gate.denied}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {nested ? tr("إضافة مشروع فرعي") : tr("إضافة مشروع")}
          </Button>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-2" role="search">
        <div className="min-w-36 flex-1 space-y-1">
          <Label htmlFor="projects-search">
            {tr(
              isolatedProjects
                ? "ابحث باسم المشروع أو العميل"
                : "البحث باسم المشروع",
            )}
          </Label>
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute start-3 top-3 size-4 text-muted-foreground"
            />
            <Input
              className="min-h-11 ps-10"
              id="projects-search"
              type="search"
              placeholder={tr("بحث في المشاريع")}
              maxLength={120}
              value={input}
              onChange={(e) => setInput(e.target.value)}
            />
          </div>
        </div>
        {isolatedProjects && (
          <>
            <label className="grid gap-1 text-sm">
              {tr("حالة المشروع")}
              <select
                className={selectCls}
                value={stage}
                onChange={(e) => setStage(e.target.value)}
              >
                <option value="">{tr("كل الحالات")}</option>
                {projectStages.map((s) => (
                  <option key={s} value={s}>
                    {tr(s)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex min-h-11 items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={week}
                onChange={(e) => setWeek(e.target.checked)}
              />
              {tr("تسليم هذا الأسبوع")}
            </label>
          </>
        )}
        {!!input && (
          <Button variant="outline" onClick={() => setInput("")}>
            {tr("مسح البحث")}
          </Button>
        )}
      </div>
      {customer && (
        <div>
          {tr("مشاريع العميل")} · <bdi>{customer}</bdi>{" "}
          <Button variant="ghost" onClick={clearCustomer}>
            {tr("عرض كل العملاء")}
          </Button>
        </div>
      )}
      {drafts.length > 0 && (
        <section aria-label={tr("المسودات")} className="space-y-2">
          <h3 className="font-semibold">{tr("المسودات")}</h3>
          {drafts.map((row) => (
            <div
              key={row.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3"
            >
              <span>
                <strong>{row.initial.name}</strong> · {row.initial.customerName}{" "}
                {tr(row.initial.stage ?? "")} <bdi>{row.initial.due}</bdi>
              </span>
              <Button variant="outline" onClick={() => onResume(row)}>
                {tr("استكمال المسودة")}
              </Button>
            </div>
          ))}
        </section>
      )}
      {visibleQuery.isPending && (
        <p role="status">{tr("جارٍ تحميل المشاريع…")}</p>
      )}
      {visibleQuery.isError && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 border border-border p-4 text-sm"
        >
          <span>{tr(visibleQuery.error.message)}</span>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void visibleQuery.refetch()}
          >
            {tr("إعادة المحاولة")}
          </Button>
        </div>
      )}
      {showPins && (
        <section aria-label={tr("المشاريع المثبّتة")} className="space-y-2">
          <h3 className="font-semibold">{tr("المشاريع المثبّتة")}</h3>
          <ul className="divide-y divide-border border border-border">
            {pins.ids.map((id) => (
              <PinnedProjectRow
                key={id}
                id={id}
                companyId={companyId}
                onOpen={onOpen}
                pins={pins}
              />
            ))}
          </ul>
        </section>
      )}
      {filtering && !drafts.length && items?.length === 0 && (
        <p role="status">{tr("لا توجد مشاريع مطابقة.")}</p>
      )}
      {!filtering &&
        !drafts.length &&
        !showPins &&
        items &&
        items.length === 0 && (
          <div className="flex flex-col items-center gap-3 border border-dashed border-border px-6 py-14 text-center">
            <FolderOpen className="h-8 w-8 text-brass" aria-hidden="true" />
            <p className="font-semibold">
              {nested
                ? tr("لا توجد مشاريع فرعية بعد")
                : tr("لا توجد مشاريع محفوظة بعد")}
            </p>
            {!nested && (
              <p className="text-sm text-muted-foreground">
                {tr(
                  "أنشئ مشروعًا وأضف القطع والكميات واختر مصدر تكلفة كل قطعة.",
                )}
              </p>
            )}
          </div>
        )}
      {!!sorted?.length && (
        <ul className="divide-y divide-border border border-border">
          {sorted.map((p) => (
            <ProjectListRow
              key={p.id}
              project={p}
              pins={pins}
              onOpen={onOpen}
            />
          ))}
        </ul>
      )}
      {!filtering && items && q.hasNextPage && (
        <Button
          variant="outline"
          className="min-h-11"
          disabled={q.isFetchingNextPage}
          onClick={() => void q.fetchNextPage()}
        >
          {q.isFetchingNextPage && (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          )}
          {tr("عرض مشاريع أقدم")}
        </Button>
      )}
    </section>
  );
}

type ProjectRow = Pick<
  ProjectSummary,
  | "stage"
  | "due"
  | "customerName"
  | "id"
  | "name"
  | "version"
  | "line_count"
  | "supplier_key"
  | "updated_at"
  | "cost_total_piastres"
>;

function ProjectPinButton({
  id,
  name,
  pins,
}: {
  id: string;
  name: string;
  pins: Pins;
}) {
  const pinned = pins.ids.includes(id);
  const label = pinned ? tr("إلغاء تثبيت {0}", name) : tr("تثبيت {0}", name);
  const Icon = pinned ? PinOff : Pin;
  return (
    <Button
      type="button"
      variant={pinned ? "secondary" : "ghost"}
      className="size-11 shrink-0"
      aria-label={label}
      title={label}
      aria-pressed={pinned}
      onClick={() => pins.toggle(id)}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </Button>
  );
}

function ProjectListRow({
  project: p,
  pins,
  onOpen,
}: {
  project: ProjectRow;
  pins: Pins;
  onOpen: (id: string) => void;
}) {
  return (
    <li className="flex items-center gap-1 pe-2">
      <button
        type="button"
        onClick={() => onOpen(p.id)}
        className="flex min-w-0 flex-1 flex-wrap items-center gap-x-6 gap-y-1 p-4 text-start hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring"
      >
        <span className="min-w-0 flex-1 basis-32 break-words font-semibold">
          <bdi>{p.name}</bdi>
          {(p.customerName || p.stage || p.due) && (
            <small className="block font-normal text-muted-foreground">
              {[p.customerName, p.stage && tr(p.stage), p.due]
                .filter(Boolean)
                .join(" · ")}
            </small>
          )}
        </span>
        <span className="text-xs text-muted-foreground">
          {tr("إصدار ")}
          {p.version} · {p.line_count}
          {tr(" قطعة · المورد: ")}
          {supplierLabel(p.supplier_key)} · {formatDateTime(p.updated_at)}
        </span>
        <span className="text-sm">
          {tr("التكلفة: ")}
          <bdi>
            {p.cost_total_piastres === null
              ? tr("غير مكتمل")
              : formatListPrice(p.cost_total_piastres)}
          </bdi>
        </span>
      </button>
      <ProjectPinButton id={p.id} name={p.name} pins={pins} />
    </li>
  );
}

function PinnedProjectRow({
  id,
  companyId,
  onOpen,
  pins,
}: {
  id: string;
  companyId: string;
  onOpen: (id: string) => void;
  pins: Pins;
}) {
  const key = projectsKey(companyId, "revision", id, "head");
  const query = useQuery({
    queryKey: key,
    retry: false,
    queryFn: ({ signal }) => getProjectRevision(companyId, id, null, signal),
  });
  const { data: revision, denied } = useFinanceRead(query, key, "projects");
  if (denied) return null;
  if (!revision)
    return (
      <li className="flex flex-wrap items-center gap-2 p-3 text-sm">
        {query.isPending ? (
          <span role="status">{tr("جارٍ تحميل المشروع المثبّت…")}</span>
        ) : (
          <>
            <span>{tr("تعذّر تحميل مشروع مثبّت.")}</span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void query.refetch()}
            >
              {tr("إعادة المحاولة")}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => pins.toggle(id)}>
              {tr("إلغاء التثبيت")}
            </Button>
          </>
        )}
      </li>
    );
  return (
    <ProjectListRow
      project={{
        ...revision,
        id,
        updated_at: revision.created_at,
        line_count: revision.lines.length,
      }}
      pins={pins}
      onOpen={onOpen}
    />
  );
}

function ProjectView({
  companyId,
  companyName,
  id,
  tab,
  canEdit,
  onOpen,
  onNewChild,
  onEdit,
  pins,
  onResume,
}: {
  onResume: (row: SavedDraft) => void;
  companyId: string;
  companyName: string;
  id: string;
  tab: ProjectsSearch["tab"];
  canEdit: boolean;
  onOpen: (id: string) => void;
  onNewChild: () => void;
  onEdit: (r: ProjectRevision) => void;
  pins: Pins;
}) {
  useLanguage();
  const { user: signedUser } = useSession();
  const [version, setVersion] = useState<number | null>(null);
  const q = useQuery({
    queryKey: projectsKey(companyId, "revision", id, version ?? "head"),
    queryFn: ({ signal }) => getProjectRevision(companyId, id, version, signal),
  });
  const { token, isCurrent } = useFinanceIdentity();
  const gate = useFinanceRead(
    q,
    projectsKey(companyId, "revision", id, version ?? "head"),
    "projects",
  );
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function exportFile(source: "xlsx" | "pdf") {
    const t = token;
    setExporting(true);
    setExportError(null);
    try {
      // Fresh authorized read immediately before generating the file.
      const fresh = await q.refetch();
      if (fresh.isError && isAuthDenial(fresh.error)) {
        blockIdentity(t);
        return;
      }
      const r = fresh.data;
      if (fresh.isError || !r || !isCurrent(t)) {
        if (alive.current)
          setExportError(tr("تعذّر التحقق من البيانات الآن؛ لم يُنشأ الملف."));
        return;
      }
      if (source === "pdf") {
        if (!r.pdfHash || r.pdfHash !== q.data?.pdfHash)
          throw new Error("Attachment changed");
        const file = await projectPdfFile(companyId, id, r.pdfHash);
        if (alive.current && isCurrent(t))
          downloadBlob(file, r.pdfName || file.name);
      } else {
        const blob = await sheetToXlsxBlob(
          projectSheet(r, companyName),
          tr("مشروع"),
        );
        if (alive.current && isCurrent(t))
          downloadBlob(
            blob,
            safeFilename(tr("مشروع {0} إصدار {1}", r.name, tr(r.version))),
          );
      }
    } catch {
      if (alive.current)
        setExportError(
          tr(
            source === "pdf"
              ? "تعذّر فتح الملف الأصلي من هذا المتصفح."
              : "تعذّر إنشاء ملف Excel؛ لم يُرفع أي شيء، حاول مرة أخرى.",
          ),
        );
    } finally {
      if (alive.current) setExporting(false);
    }
  }
  const r = gate.data;
  return (
    <section aria-label={tr("تفاصيل المشروع")} className="space-y-5">
      <Button asChild variant="ghost" className="min-h-11">
        {r?.parent_project_id ? (
          <Link
            to="/projects"
            search={{ project: r.parent_project_id, tab: "subprojects" }}
          >
            {tr("العودة إلى المشروع الرئيسي")}
          </Link>
        ) : (
          <Link to="/projects" search={{}}>
            {tr("العودة إلى المشاريع")}
          </Link>
        )}
      </Button>
      {q.isPending && <p role="status">{tr("جارٍ تحميل الإصدار…")}</p>}
      {gate.denied && (
        <p role="alert" className="border border-border p-4 text-sm">
          {tr(
            "لم تعد تملك صلاحية عرض بيانات المشروع؛ أُخفيت القيم وجارٍ التحقق من الجلسة.",
          )}
        </p>
      )}
      {q.isError && !gate.denied && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 border border-border p-4 text-sm"
        >
          <span>
            {gate.stale
              ? tr(
                  "تعذّر تحديث البيانات؛ المعروض آخر قراءة ناجحة {0}. التصدير والطباعة معطّلان حتى تنجح القراءة.",
                  tr(formatDateTime(new Date(gate.updatedAt).toISOString())),
                )
              : q.error.message}
          </span>
          <Button size="sm" variant="outline" onClick={() => void q.refetch()}>
            {tr("إعادة المحاولة")}
          </Button>
        </div>
      )}
      {r && (
        <>
          {isolatedProjects &&
            token &&
            signedUser &&
            !version &&
            !gate.stale && (
              <ProjectFinancials
                company={companyId}
                project={id}
                actor={signedUser.email ?? signedUser.id}
              />
            )}
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="min-w-0 break-words text-xl font-bold">
                  <bdi>{r.name}</bdi>
                </h2>
                <ProjectPinButton id={id} name={r.name} pins={pins} />
              </div>
              <p className="text-sm text-muted-foreground">
                {tr("إصدار ")}
                {r.version}
                {r.head_version && r.head_version !== r.version
                  ? tr(" (الأحدث {0})", tr(r.head_version))
                  : ""}
                {tr(" · حُفظ ")}
                {formatDateTime(r.created_at)}
                {tr(" · المورد: ")}
                {supplierLabel(r.supplier_key)}
                {canEdit && r.supplier_key === "jotun" && (
                  <>
                    {" "}
                    · <JotunAccountLink />
                  </>
                )}
              </p>
              {r.customerName && (
                <p>
                  {tr("اسم العميل")} · <bdi>{r.customerName}</bdi>
                </p>
              )}
              {r.deliverySite && (
                <p>
                  {tr("موقع تسليم المشروع")} · <bdi>{r.deliverySite}</bdi>
                </p>
              )}
              {r.stage && (
                <p>
                  {tr("حالة المشروع")} · {tr(r.stage)}
                </p>
              )}
              {r.due && (
                <p>
                  {tr("تاريخ التسليم")} · <bdi>{r.due}</bdi>
                </p>
              )}
              {r.projectType && (
                <p>
                  {tr("نوع المشروع")} · <bdi>{r.projectType}</bdi>
                </p>
              )}
              {r.pdfName && (
                <p>
                  {tr("الملف المقروء")} · <bdi>{r.pdfName}</bdi>
                </p>
              )}
              {r.notes && (
                <p className="mt-2 whitespace-pre-wrap text-sm">
                  <bdi>{r.notes}</bdi>
                </p>
              )}
            </div>
            {!tab && canEdit && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  className="min-h-11"
                  asChild
                  disabled={gate.stale}
                >
                  <Link
                    aria-disabled={gate.stale}
                    onClick={(e) => {
                      if (gate.stale) e.preventDefault();
                    }}
                    to="/reports/project/$projectId"
                    params={{ projectId: r.project_id }}
                    search={{ v: r.version }}
                  >
                    <Printer className="h-4 w-4" aria-hidden="true" />
                    {tr("طباعة / حفظ PDF")}
                  </Link>
                </Button>
                {import.meta.env.MODE === "warsha-isolated" && r.pdfHash && (
                  <Button
                    variant="outline"
                    disabled={exporting || gate.stale}
                    onClick={() => void exportFile("pdf")}
                  >
                    {tr("تنزيل PDF الأصلي")}
                  </Button>
                )}
                <Button
                  variant="outline"
                  className="min-h-11"
                  disabled={exporting || gate.stale}
                  onClick={() => void exportFile("xlsx")}
                >
                  {exporting ? (
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
                  )}
                  {tr("تنزيل Excel")}
                </Button>
                <Button
                  className="min-h-11"
                  disabled={!!r.head_version && r.head_version !== r.version}
                  onClick={() => onEdit(r)}
                >
                  {tr("تعديل كإصدار جديد")}
                </Button>
              </div>
            )}
          </div>
          <nav
            aria-label={tr("صفحات المشروع")}
            className="flex flex-wrap gap-2 border-b border-border pb-3"
          >
            <Button
              asChild
              variant={tab ? "outline" : "default"}
              className="min-h-11"
            >
              <Link
                to="/projects"
                search={{ project: id }}
                activeOptions={{ exact: true }}
                aria-current={tab ? undefined : "page"}
              >
                {tr("القطع والأسعار والتكاليف")}
              </Link>
            </Button>
            <Button
              asChild
              variant={tab ? "default" : "outline"}
              className="min-h-11"
            >
              <Link
                to="/projects"
                search={{ project: id, tab: "subprojects" }}
                activeOptions={{ exact: true }}
                aria-current={tab ? "page" : undefined}
              >
                {tr("المشاريع الفرعية")}
              </Link>
            </Button>
          </nav>
          {tab ? (
            <ProjectList
              onResume={onResume}
              companyId={companyId}
              parentId={id}
              onOpen={onOpen}
              onNew={canEdit ? onNewChild : undefined}
              pins={pins}
            />
          ) : (
            <>
              {exportError && (
                <p role="alert" className="text-sm">
                  {exportError}
                </p>
              )}
              {r.history && r.history.length > 1 && (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <Label htmlFor="rev-select">{tr("الإصدار المعروض")}</Label>
                  <select
                    id="rev-select"
                    className={`${selectCls} w-auto`}
                    value={r.version}
                    onChange={(e) =>
                      setVersion(
                        Number(e.target.value) === r.head_version
                          ? null
                          : Number(e.target.value),
                      )
                    }
                  >
                    {r.history.map((h) => (
                      <option key={h.version} value={h.version}>
                        {tr("إصدار ")}
                        {h.version} — {formatDateTime(h.created_at)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <p className="border-s-2 border-brass ps-3 text-sm text-muted-foreground">
                {tr(
                  "هذه نسخة محفوظة ثابتة: القيم ملتقطة وقت حفظ الإصدار ولا تتغير بتغيّر الأسعار لاحقًا. لإعادة التسعير راجع وأنشئ إصدارًا جديدًا.",
                )}
              </p>
              {isolatedProjects &&
                canEdit &&
                signedUser &&
                r.version === (r.head_version ?? r.version) && (
                  <Collections
                    company={companyId}
                    actor={signedUser.email ?? signedUser.id}
                    project={r.project_id}
                    customer={r.customerId ?? ""}
                    name={r.name}
                  />
                )}
              <ProjectRollup key={r.version} revision={r} stale={gate.stale} />
              <ResolvedLines
                lines={r.lines}
                caption={tr("قطع المشروع المحفوظة")}
              />
            </>
          )}
        </>
      )}
    </section>
  );
}

type Review = {
  preview: ProjectPreview;
  request: SaveRequest;
  draftSig: string;
  attempted: boolean;
};

export function ProjectEditor({
  companyId,
  projectId,
  parentId,
  baseVersion,
  initial,
  onCancel,
  onSaved,
  onSaveDraft,
  previous,
}: {
  previous?: ProjectRevision;
  onSaveDraft?: () => void;
  companyId: string;
  projectId: string;
  parentId?: string | null;
  baseVersion: number;
  initial: ProjectDraft;
  onCancel: () => void;
  onSaved: (r: ProjectRevision) => void;
}) {
  useLanguage();
  const qc = useQueryClient();
  const catalog = useQuery({
    queryKey: pdfCatalogKey(companyId),
    queryFn: ({ signal }) => readPdfCatalog(companyId, signal),
  });
  const { token, isCurrent } = useFinanceIdentity();
  const [draft, setDraft] = useState(initial);
  const sourceFile = useRef<File | null>(null);
  const { effectiveRole, user } = useSession();
  const names = useQuery({
    queryKey: ["project-customer-names", companyId, user?.id],
    enabled:
      import.meta.env.MODE === "warsha-isolated" && effectiveRole === "owner",
    queryFn: async () =>
      (await listCustomers(companyId)).map(({ id, name, sites }) => ({
        id,
        name,
        sites,
      })),
  });
  const [errors, setErrors] = useState<string[]>([]);
  const [review, setReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState<"preview" | "save" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const sig = draftSignature(draft);
  const dirty = sig !== draftSignature(initial);
  const registered = useMemo(
    () => new Set(catalog.data?.pieces.map((p) => p.key) ?? []),
    [catalog.data],
  );
  const sigRef = useRef(sig);
  sigRef.current = sig;
  // Editing is frozen while a preview/save is in flight and after an attempt with an unknown outcome, so the exact
  // captured retry (request UUID + fingerprint + payload) is preserved until the server reconciles it.
  const frozen = busy !== null || review?.attempted === true;
  const update = (fn: (d: ProjectDraft) => ProjectDraft) => {
    if (frozen) return;
    setDraft(fn);
    setMessage(null);
    // An edit after an unattempted review invalidates that proposal; a fresh request is built on next review.
    setReview((r) => (r && !r.attempted ? null : r));
  };
  const matchingCustomers = (names.data ?? []).filter(
    (c) => searchText(c.name) === searchText(draft.customerName),
  );
  const selectedCustomer =
    names.data?.find((c) => c.id === draft.customerId) ??
    (!draft.customerId && matchingCustomers.length === 1
      ? matchingCustomers[0]
      : undefined);
  const destinations = (selectedCustomer?.sites ?? []).map(
    (s) => s.name + " · " + s.address,
  );
  function customerId(name: string) {
    const found = names.data?.filter(
      (c) => searchText(c.name) === searchText(name),
    );
    return found?.length === 1 ? (found[0]?.id ?? "") : "";
  }
  async function saveDraft() {
    if (!user || !onSaveDraft || frozen || !isCurrent(token)) return;
    if (!draft.name.trim()) {
      setErrors([tr("اكتب اسم المشروع (حتى 120 حرفًا).")]);
      return;
    }
    setErrors([]);
    setBusy("save");
    try {
      if (sourceFile.current && draft.pdfHash)
        await projectPdfFile(
          companyId,
          projectId,
          draft.pdfHash,
          sourceFile.current,
        );
      if (!isCurrent(token)) return;
      draftStorage(companyId, user.id).save({
        id: projectId,
        parentId: parentId ?? null,
        baseVersion: 0,
        initial: { ...draft, name: draft.name.trim() },
      });
      onSaveDraft();
    } catch {
      setMessage(tr("تعذّر حفظ المسودة في هذا المتصفح."));
    } finally {
      if (alive.current) setBusy(null);
    }
  }
  async function runPreview() {
    const v = validateDraft(draft, registered);
    if (!v.ok) {
      setErrors(v.errors);
      return;
    }
    setErrors([]);
    setBusy("preview");
    setMessage(null);
    const t = token;
    const startSig = sig;
    try {
      const preview = await previewProject(companyId, v.lines);
      if (!alive.current || !isCurrent(t)) return;
      if (sigRef.current !== startSig) {
        setMessage(tr("تغيّرت البيانات أثناء المراجعة؛ راجع من جديد."));
        return;
      }
      setReview({
        preview,
        draftSig: startSig,
        attempted: false,
        request: {
          company: companyId,
          project: projectId,
          ...(parentId ? { parentId } : {}),
          expectedVersion: baseVersion,
          requestId: crypto.randomUUID(),
          name: v.name,
          notes: v.notes,
          supplier: draft.supplier,
          lines: v.lines,
          fingerprint: preview.fingerprint,
        },
      });
    } catch (e) {
      if (alive.current && isCurrent(t)) setMessage((e as Error).message);
    } finally {
      if (alive.current) setBusy(null);
    }
  }
  async function save() {
    if (!review || busy) return;
    if (review.draftSig !== sigRef.current) {
      if (!review.attempted) setReview(null);
      setMessage(
        tr("المراجعة لا تطابق البيانات الحالية؛ راجع من جديد قبل الحفظ."),
      );
      return;
    }
    const t = token;
    const attempt = review;
    setBusy("save");
    setMessage(null);
    try {
      if (
        import.meta.env.MODE === "warsha-isolated" &&
        sourceFile.current &&
        draft.pdfHash
      ) {
        try {
          await projectPdfFile(
            companyId,
            projectId,
            draft.pdfHash,
            sourceFile.current,
          );
        } catch {
          setMessage(
            tr(
              "تعذّر حفظ ملف PDF في المتصفح. راجع مساحة التخزين ثم أعد المحاولة.",
            ),
          );
          return;
        }
        if (!alive.current || !isCurrent(t)) return;
      }
      const rev = await saveProjectRevision(attempt.request);
      if (!alive.current || !isCurrent(t)) return;
      await qc.invalidateQueries({ queryKey: projectsKey(companyId) });
      onSaved(rev);
    } catch (e) {
      if (!alive.current || !isCurrent(t)) return;
      const code = (e as { code?: string }).code;
      if (
        code === "STALE" ||
        code === "CONFLICT" ||
        code === "FORBIDDEN" ||
        code === "NOT_AUTHENTICATED" ||
        code === "INVALID_INPUT" ||
        code === "NOT_FOUND"
      ) {
        setReview(null);
        setMessage(
          tr(
            "{0} — لم يُحفظ شيء. راجع العرض من جديد قبل الحفظ.",
            tr((e as Error).message),
          ),
        );
      } else {
        setReview({ ...attempt, attempted: true });
        setMessage(
          tr(
            "لم نتمكن من تأكيد الحفظ. إعادة المحاولة ترسل الطلب نفسه تمامًا دون تكرار الإصدار.",
          ),
        );
      }
    } finally {
      if (alive.current) setBusy(null);
    }
  }
  const pieces = catalog.data?.pieces ?? [];
  const specs = isolatedProjects ? readOperations(companyId).specs : [];
  const title = baseVersion
    ? tr("إصدار جديد بعد الإصدار {0}", tr(baseVersion))
    : parentId
      ? tr("مشروع فرعي جديد")
      : tr("مشروع جديد");
  return (
    <section
      aria-label={baseVersion ? tr("تعديل مشروع") : title}
      className="space-y-5"
    >
      <RouteLeaveGuard dirty={dirty} pending={busy === "save"} />
      <UnsavedChangesDialog
        open={confirmLeave}
        onDiscard={() => {
          setConfirmLeave(false);
          onCancel();
        }}
        onContinue={() => setConfirmLeave(false)}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">{tr(title)}</h2>
        <Button
          variant="ghost"
          className="min-h-11"
          disabled={busy === "save"}
          onClick={() => (dirty ? setConfirmLeave(true) : onCancel())}
        >
          {tr("إلغاء")}
        </Button>
      </div>
      {review?.attempted && (
        <p role="status" className="border-s-2 border-brass ps-3 text-sm">
          {tr(
            "التعديل مقفل حتى تتأكد نتيجة محاولة الحفظ السابقة؛ أعد المحاولة لإرسال الطلب نفسه تمامًا.",
          )}
        </p>
      )}
      <fieldset
        disabled={frozen}
        aria-label={tr("بيانات المشروع")}
        className="m-0 min-w-0 space-y-5 border-0 p-0"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="project-name">{tr("اسم المشروع")}</Label>
            <Input
              id="project-name"
              maxLength={120}
              value={draft.name}
              onChange={(e) => update((d) => ({ ...d, name: e.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="project-customer">{tr("اسم العميل")}</Label>
            <Input
              id="project-customer"
              list="project-customers"
              maxLength={120}
              value={draft.customerName ?? ""}
              onChange={(e) =>
                update((d) => ({
                  ...d,
                  customerName: e.target.value,
                  customerId: customerId(e.target.value),
                  deliverySite: "",
                }))
              }
            />
            <datalist id="project-customers">
              {names.data?.map((row) => (
                <option key={row.id} value={row.name} />
              ))}
            </datalist>
          </div>
          {isolatedProjects && matchingCustomers.length > 1 && (
            <label className="grid gap-1 text-sm">
              {tr("اختيار سجل العميل")}
              <select
                className={selectCls}
                value={draft.customerId ?? ""}
                onChange={(e) => {
                  const id = e.target.value;
                  update((d) => ({ ...d, customerId: id, deliverySite: "" }));
                }}
              >
                <option value="">{tr("اختر العميل")}</option>
                {matchingCustomers.map((c) => (
                  <option value={c.id} key={c.id}>
                    {c.name} · {c.sites[0]?.name || c.id}
                  </option>
                ))}
              </select>
            </label>
          )}
          {isolatedProjects &&
            (destinations.length > 0 || draft.deliverySite) && (
              <label className="grid gap-1 text-sm">
                {tr("موقع تسليم المشروع")}
                <select
                  className={selectCls}
                  value={draft.deliverySite ?? ""}
                  onChange={(e) => {
                    const deliverySite = e.target.value;
                    update((d) => ({
                      ...d,
                      deliverySite,
                      ...(selectedCustomer && {
                        customerId: selectedCustomer.id,
                      }),
                    }));
                  }}
                >
                  <option value="">{tr("غير محدد")}</option>
                  {[
                    ...new Set([
                      ...destinations,
                      ...(draft.deliverySite ? [draft.deliverySite] : []),
                    ]),
                  ].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </label>
            )}
          <div className="space-y-1.5">
            <Label htmlFor="project-type">{tr("نوع المشروع")}</Label>
            <Input
              id="project-type"
              maxLength={120}
              value={draft.projectType ?? ""}
              onChange={(e) =>
                update((d) => ({ ...d, projectType: e.target.value }))
              }
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="project-supplier">{tr("المورد")}</Label>
            <select
              id="project-supplier"
              className={selectCls}
              value={draft.supplier ?? "none"}
              onChange={(e) =>
                update((d) => ({
                  ...d,
                  supplier: e.target.value === "jotun" ? "jotun" : null,
                }))
              }
            >
              {SUPPLIER_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {tr(o.label)}
                </option>
              ))}
            </select>
          </div>
          {isolatedProjects && (
            <>
              <label className="grid gap-1 text-sm">
                {tr("حالة المشروع")}
                <select
                  className={selectCls}
                  value={draft.stage ?? ""}
                  onChange={(e) => {
                    const stage = e.currentTarget.value;
                    update((d) => ({ ...d, stage }));
                  }}
                >
                  <option value="">{tr("غير محدد")}</option>
                  {projectStages.map((s) => (
                    <option value={s} key={s}>
                      {tr(s)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="grid gap-1 text-sm">
                {tr("تاريخ التسليم")}
                <Input
                  type="date"
                  value={draft.due ?? ""}
                  onBlur={(e) => {
                    const due = e.currentTarget.value;
                    if (due !== (draft.due ?? ""))
                      update((d) => ({ ...d, due }));
                  }}
                  onChange={(e) => {
                    const due = e.currentTarget.value;
                    update((d) => ({ ...d, due }));
                  }}
                />
              </label>
            </>
          )}
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="project-notes">{tr("ملاحظات (اختياري)")}</Label>
            <Textarea
              id="project-notes"
              maxLength={2000}
              value={draft.notes}
              onChange={(e) => update((d) => ({ ...d, notes: e.target.value }))}
            />
          </div>
        </div>
        <ProjectPdf
          savedName={draft.pdfName ?? ""}
          onApply={(values, file) => {
            sourceFile.current = file;
            update((d) => ({
              ...d,
              ...values,
              ...(values.customerName && {
                customerId: customerId(values.customerName),
                ...(searchText(values.customerName) !==
                  searchText(d.customerName) && { deliverySite: "" }),
              }),
            }));
          }}
        />
        {!!draft.candidates?.length && (
          <PdfLines
            candidates={draft.candidates}
            pieces={pieces}
            draft={draft}
            update={update}
          />
        )}
        <fieldset className="space-y-3 border border-border p-3 sm:p-4">
          <legend className="px-1 text-sm font-semibold">{tr("القطع")}</legend>
          {catalog.isPending && (
            <p role="status">{tr("جارٍ تحميل دليل القطع…")}</p>
          )}
          {catalog.isError && (
            <p role="alert" className="text-sm">
              {tr("تعذّر تحميل دليل القطع؛ لا يمكن اختيار القطع الآن. ")}
              <Button
                size="sm"
                variant="outline"
                onClick={() => void catalog.refetch()}
              >
                {tr("إعادة المحاولة")}
              </Button>
            </p>
          )}
          {draft.lines.length === 0 && (
            <p className="text-sm text-muted-foreground">
              {tr("لم تُضف قطع بعد.")}
            </p>
          )}
          {draft.lines.map((l, i) => (
            <div
              key={i}
              className="grid gap-2 border-b border-border pb-3 sm:grid-cols-[1fr_7rem_14rem_auto] sm:items-end"
            >
              <div className="space-y-1">
                <Label htmlFor={`piece-${i}`}>
                  {tr("القطعة ")}
                  {i + 1}
                </Label>
                <select
                  id={`piece-${i}`}
                  className={selectCls}
                  value={l.item_key ?? ""}
                  onChange={(e) =>
                    update((d) => ({
                      ...d,
                      lines: d.lines.map((x, j) =>
                        j === i
                          ? {
                              ...x,
                              specId: "",
                              item_key: e.target.value
                                ? Number(e.target.value)
                                : null,
                            }
                          : x,
                      ),
                    }))
                  }
                >
                  <option value="">{tr("اختر قطعة")}</option>
                  {pieces.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.name}
                    </option>
                  ))}
                </select>
                {specs.some((s) => s.item === l.item_key) && (
                  <label className="grid gap-1">
                    {tr("نسخة المنتج")}
                    <select
                      className={selectCls}
                      value={l.specId ?? ""}
                      onChange={(e) => {
                        const specId = e.target.value;
                        update((d) => ({
                          ...d,
                          lines: d.lines.map((line, j) =>
                            j === i ? { ...line, specId } : line,
                          ),
                        }));
                      }}
                    >
                      <option value="">{tr("غير محدد")}</option>
                      {specs
                        .filter((s) => s.item === l.item_key)
                        .map((s) => (
                          <option value={s.id} key={s.id}>
                            {s.code} · {s.dimensions} · {s.finish}
                          </option>
                        ))}
                    </select>
                  </label>
                )}
              </div>
              <div className="space-y-1">
                <Label htmlFor={`qty-${i}`}>{tr("الكمية")}</Label>
                <Input
                  id={`qty-${i}`}
                  inputMode="numeric"
                  value={l.quantity}
                  onChange={(e) =>
                    update((d) => ({
                      ...d,
                      lines: d.lines.map((x, j) =>
                        j === i ? { ...x, quantity: e.target.value } : x,
                      ),
                    }))
                  }
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`src-${i}`}>{tr("مصدر التكلفة")}</Label>
                <select
                  id={`src-${i}`}
                  className={selectCls}
                  value={l.cost_source ?? ""}
                  onChange={(e) =>
                    update((d) => ({
                      ...d,
                      lines: d.lines.map((x, j) =>
                        j === i
                          ? {
                              ...x,
                              cost_source: (e.target.value ||
                                null) as CostSource | null,
                            }
                          : x,
                      ),
                    }))
                  }
                >
                  <option value="">{tr("اختر المصدر صراحةً")}</option>
                  {COST_SOURCES.map((s) => (
                    <option key={s} value={s}>
                      {tr(COST_SOURCE_LABELS[s])}
                    </option>
                  ))}
                </select>
              </div>
              <Button
                variant="ghost"
                className="min-h-11"
                aria-label={tr("إزالة القطعة {0} من المشروع", tr(i + 1))}
                onClick={() =>
                  update((d) => ({
                    ...d,
                    lines: d.lines.filter((_, j) => j !== i),
                  }))
                }
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          ))}
          <Button
            variant="outline"
            className="min-h-11"
            disabled={!catalog.data || draft.lines.length >= 200}
            onClick={() =>
              update((d) => ({
                ...d,
                lines: [
                  ...d.lines,
                  { item_key: null, quantity: "1", cost_source: null },
                ],
              }))
            }
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            {tr("إضافة قطعة")}
          </Button>
          <p className="text-xs text-muted-foreground">
            {tr(
              "يظهر المصدران منفصلين: «تفاصيل التصنيع المحسوبة» بأسعار الخامات الحالية، و«تكلفة مستوردة من PDF» إجمالي مُعلن. لا نختار أحدهما تلقائيًا.",
            )}
          </p>
        </fieldset>
      </fieldset>
      {errors.length > 0 && (
        <ul role="alert" className="list-disc space-y-1 ps-5 text-sm">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {message && (
        <p role="alert" className="text-sm">
          {tr(message)}
        </p>
      )}
      {onSaveDraft && !review && (
        <Button
          variant="outline"
          className="min-h-11 me-2"
          disabled={frozen}
          onClick={() => void saveDraft()}
        >
          {tr("حفظ كمسودة")}
        </Button>
      )}
      {!review && (
        <Button
          className="min-h-11"
          disabled={busy !== null || !catalog.data}
          onClick={() => void runPreview()}
        >
          {busy === "preview" && (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          )}
          {tr("مراجعة التكلفة قبل الحفظ")}
        </Button>
      )}
      {review && (
        <div
          className="space-y-4 border border-brass/40 p-3 sm:p-4"
          aria-label={tr("مراجعة قبل الحفظ")}
          role="region"
        >
          <h3 className="font-bold">{tr("المراجعة قبل الحفظ")}</h3>
          <p className="text-sm text-muted-foreground">
            {tr(
              "هذه القيم كما قرأها الخادم الآن. إذا تغيّر سعر أو خامة قبل الحفظ سيُرفض الحفظ وتُطلب مراجعة جديدة. المورد: ",
            )}
            {supplierLabel(review.request.supplier)}.
          </p>
          {previous && (
            <RevisionDifference previous={previous} next={review.preview} />
          )}
          <TotalsBlock t={review.preview} />
          <ResolvedLines
            lines={review.preview.lines}
            caption={tr("مراجعة قطع المشروع")}
          />
          <div className="flex flex-wrap gap-2">
            <Button
              className="min-h-11"
              disabled={busy !== null}
              onClick={() => void save()}
            >
              {busy === "save" && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              )}
              {review.attempted
                ? tr("إعادة محاولة الحفظ نفسه")
                : tr("حفظ الإصدار {0}", tr(baseVersion + 1))}
            </Button>
            {!review.attempted && (
              <Button
                variant="outline"
                className="min-h-11"
                disabled={busy !== null}
                onClick={() => setReview(null)}
              >
                {tr("الرجوع للتعديل")}
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
