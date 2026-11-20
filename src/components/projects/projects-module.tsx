import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { FolderOpen, Loader2, Plus, Printer, FileSpreadsheet, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { RouteLeaveGuard, UnsavedChangesDialog } from "@/components/app/unsaved-guard";
import { readPdfCatalog, pdfCatalogKey } from "@/lib/pdf-import/catalog";
import { formatDateTime } from "@/lib/format";
import { formatListPrice } from "@/lib/price-list";
import { type ProjectCursor, getProjectRevision, listProjects, previewProject, projectsKey, saveProjectRevision, type SaveRequest } from "@/lib/projects/api";
import { COST_SOURCES, COST_SOURCE_LABELS, SUPPLIER_OPTIONS, draftFromRevision, draftSignature, emptyDraft, supplierLabel, validateDraft, type CostSource, type ProjectDraft, type ProjectPreview, type ProjectRevision } from "@/lib/projects/model";
import { projectSheet, safeFilename, sheetToXlsxBlob, downloadBlob } from "@/lib/projects/report-sheets";
import { useFinanceIdentity, useFinanceRead, isAuthDenial, blockIdentity } from "@/lib/projects/identity";
import { ResolvedLines, TotalsBlock } from "./resolved-lines";
import { JotunAccountLink } from "@/components/supplier/jotun-link";

type Mode = { kind: "list" } | { kind: "view"; id: string; version: number | null } | { kind: "edit"; id: string; baseVersion: number; initial: ProjectDraft };
const selectCls = "min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm";

export function ProjectsModule({ companyId, companyName }: { companyId: string; companyName: string }) {
  const [mode, setMode] = useState<Mode>({ kind: "list" });
  if (mode.kind === "edit") return <ProjectEditor companyId={companyId} projectId={mode.id} baseVersion={mode.baseVersion} initial={mode.initial} onCancel={() => setMode(mode.baseVersion ? { kind: "view", id: mode.id, version: null } : { kind: "list" })} onSaved={(r) => setMode({ kind: "view", id: r.project_id, version: null })} />;
  if (mode.kind === "view") return <ProjectView companyId={companyId} companyName={companyName} id={mode.id} version={mode.version} onVersion={(v) => setMode({ ...mode, version: v })} onBack={() => setMode({ kind: "list" })} onEdit={(r) => setMode({ kind: "edit", id: r.project_id, baseVersion: r.head_version ?? r.version, initial: draftFromRevision(r) })} />;
  return <ProjectList companyId={companyId} onOpen={(id) => setMode({ kind: "view", id, version: null })} onNew={() => setMode({ kind: "edit", id: crypto.randomUUID(), baseVersion: 0, initial: emptyDraft() })} />;
}

function ProjectList({ companyId, onOpen, onNew }: { companyId: string; onOpen: (id: string) => void; onNew: () => void }) {
  const q = useInfiniteQuery({
    queryKey: projectsKey(companyId, "list"), initialPageParam: null as ProjectCursor | null,
    queryFn: ({ signal, pageParam }) => listProjects(companyId, pageParam, signal), getNextPageParam: (last) => last.next,
  });
  const gate = useFinanceRead(q, projectsKey(companyId, "list"));
  const items = gate.data?.pages.flatMap((p) => p.items);
  return (
    <section aria-label="المشاريع المحفوظة" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-muted-foreground">كل حفظ ينشئ إصدارًا ثابتًا بالأسعار والتكاليف وقت المراجعة؛ لا يُعاد تسعير الإصدارات القديمة تلقائيًا.</p>
        <Button className="min-h-11" onClick={onNew}><Plus className="h-4 w-4" aria-hidden="true" />مشروع جديد</Button>
      </div>
      {q.isPending && <p role="status">جارٍ تحميل المشاريع…</p>}
      {q.isError && <div role="alert" className="flex flex-wrap items-center gap-3 border border-border p-4 text-sm"><span>{q.error.message}</span><Button size="sm" variant="outline" onClick={() => void q.refetch()}>إعادة المحاولة</Button></div>}
      {items && items.length === 0 && (
        <div className="flex flex-col items-center gap-3 border border-dashed border-border px-6 py-14 text-center">
          <FolderOpen className="h-8 w-8 text-brass" aria-hidden="true" />
          <p className="font-semibold">لا توجد مشاريع محفوظة بعد</p>
          <p className="text-sm text-muted-foreground">أنشئ مشروعًا وأضف القطع والكميات واختر مصدر تكلفة كل قطعة.</p>
        </div>
      )}
      {items && items.length > 0 && (
        <ul className="divide-y divide-border border border-border">
          {items.map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => onOpen(p.id)} className="flex w-full flex-wrap items-center gap-x-6 gap-y-1 p-4 text-start hover:bg-muted/50 focus-visible:outline-2 focus-visible:outline-ring">
                <span className="min-w-0 flex-1 font-semibold"><bdi>{p.name}</bdi></span>
                <span className="text-xs text-muted-foreground">إصدار {p.version} · {p.line_count} قطعة · المورد: {supplierLabel(p.supplier_key)} · {formatDateTime(p.updated_at)}</span>
                <span className="text-sm">التكلفة: <bdi>{p.cost_total_piastres === null ? "غير مكتمل" : formatListPrice(p.cost_total_piastres)}</bdi></span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {q.hasNextPage && <Button variant="outline" className="min-h-11" disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>{q.isFetchingNextPage && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}عرض مشاريع أقدم</Button>}
    </section>
  );
}

function ProjectView({ companyId, companyName, id, version, onVersion, onBack, onEdit }: { companyId: string; companyName: string; id: string; version: number | null; onVersion: (v: number | null) => void; onBack: () => void; onEdit: (r: ProjectRevision) => void }) {
  const q = useQuery({ queryKey: projectsKey(companyId, "revision", id, version ?? "head"), queryFn: ({ signal }) => getProjectRevision(companyId, id, version, signal) });
  const { token, isCurrent } = useFinanceIdentity();
  const gate = useFinanceRead(q, projectsKey(companyId, "revision", id, version ?? "head"));
  const [exporting, setExporting] = useState(false); const [exportError, setExportError] = useState<string | null>(null);
  const alive = useRef(true); useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  async function exportXlsx() {
    const t = token; setExporting(true); setExportError(null);
    try {
      // Fresh authorized read immediately before generating the file.
      const fresh = await q.refetch();
      if (fresh.isError && isAuthDenial(fresh.error)) { blockIdentity(t); return; }
      const r = fresh.data; if (fresh.isError || !r || !isCurrent(t)) { if (alive.current) setExportError("تعذّر التحقق من البيانات الآن؛ لم يُنشأ الملف."); return; }
      const blob = await sheetToXlsxBlob(projectSheet(r, companyName), "مشروع"); if (alive.current && isCurrent(t)) downloadBlob(blob, safeFilename(`مشروع ${r.name} إصدار ${r.version}`)); }
    catch { if (alive.current) setExportError("تعذّر إنشاء ملف Excel؛ لم يُرفع أي شيء، حاول مرة أخرى."); }
    finally { if (alive.current) setExporting(false); }
  }
  const r = gate.data;
  return (
    <section aria-label="تفاصيل المشروع" className="space-y-5">
      <Button variant="ghost" className="min-h-11" onClick={onBack}>العودة إلى المشاريع</Button>
      {q.isPending && <p role="status">جارٍ تحميل الإصدار…</p>}
      {gate.denied && <p role="alert" className="border border-border p-4 text-sm">لم تعد تملك صلاحية عرض بيانات المشروع؛ أُخفيت القيم وجارٍ التحقق من الجلسة.</p>}
      {q.isError && !gate.denied && <div role="alert" className="flex flex-wrap items-center gap-3 border border-border p-4 text-sm"><span>{gate.stale ? `تعذّر تحديث البيانات؛ المعروض آخر قراءة ناجحة ${formatDateTime(new Date(gate.updatedAt).toISOString())}. التصدير والطباعة معطّلان حتى تنجح القراءة.` : q.error.message}</span><Button size="sm" variant="outline" onClick={() => void q.refetch()}>إعادة المحاولة</Button></div>}
      {r && (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-xl font-bold"><bdi>{r.name}</bdi></h2>
              <p className="text-sm text-muted-foreground">إصدار {r.version}{r.head_version && r.head_version !== r.version ? ` (الأحدث ${r.head_version})` : ""} · حُفظ {formatDateTime(r.created_at)} · المورد: {supplierLabel(r.supplier_key)}{r.supplier_key === "jotun" && <> · <JotunAccountLink /></>}</p>
              {r.notes && <p className="mt-2 whitespace-pre-wrap text-sm"><bdi>{r.notes}</bdi></p>}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" className="min-h-11" asChild disabled={gate.stale}><Link aria-disabled={gate.stale} onClick={(e) => { if (gate.stale) e.preventDefault(); }} to="/reports/project/$projectId" params={{ projectId: r.project_id }} search={{ v: r.version }}><Printer className="h-4 w-4" aria-hidden="true" />طباعة / حفظ PDF</Link></Button>
              <Button variant="outline" className="min-h-11" disabled={exporting || gate.stale} onClick={() => void exportXlsx()}>{exporting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />}تنزيل Excel</Button>
              <Button className="min-h-11" onClick={() => onEdit(r)}>تعديل كإصدار جديد</Button>
            </div>
          </div>
          {exportError && <p role="alert" className="text-sm">{exportError}</p>}
          {r.history && r.history.length > 1 && (
            <div className="flex flex-wrap items-center gap-2 text-sm"><Label htmlFor="rev-select">الإصدار المعروض</Label>
              <select id="rev-select" className={`${selectCls} w-auto`} value={r.version} onChange={(e) => onVersion(Number(e.target.value) === r.head_version ? null : Number(e.target.value))}>
                {r.history.map((h) => <option key={h.version} value={h.version}>إصدار {h.version} — {formatDateTime(h.created_at)}</option>)}
              </select></div>
          )}
          <p className="border-s-2 border-brass ps-3 text-sm text-muted-foreground">هذه نسخة محفوظة ثابتة: القيم ملتقطة وقت حفظ الإصدار ولا تتغير بتغيّر الأسعار لاحقًا. لإعادة التسعير راجع وأنشئ إصدارًا جديدًا.</p>
          <TotalsBlock t={r} />
          <ResolvedLines lines={r.lines} caption="قطع المشروع المحفوظة" />
        </>
      )}
    </section>
  );
}

type Review = { preview: ProjectPreview; request: SaveRequest; draftSig: string; attempted: boolean };

export function ProjectEditor({ companyId, projectId, baseVersion, initial, onCancel, onSaved }: { companyId: string; projectId: string; baseVersion: number; initial: ProjectDraft; onCancel: () => void; onSaved: (r: ProjectRevision) => void }) {
  const qc = useQueryClient();
  const catalog = useQuery({ queryKey: pdfCatalogKey(companyId), queryFn: ({ signal }) => readPdfCatalog(companyId, signal) });
  const { token, isCurrent } = useFinanceIdentity();
  const [draft, setDraft] = useState(initial);
  const [errors, setErrors] = useState<string[]>([]);
  const [review, setReview] = useState<Review | null>(null);
  const [busy, setBusy] = useState<"preview" | "save" | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const alive = useRef(true); useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const sig = draftSignature(draft);
  const dirty = sig !== draftSignature(initial);
  const registered = useMemo(() => new Set(catalog.data?.pieces.map((p) => p.key) ?? []), [catalog.data]);
  const sigRef = useRef(sig); sigRef.current = sig;
  // Editing is frozen while a preview/save is in flight and after an attempt with an unknown outcome, so the exact
  // captured retry (request UUID + fingerprint + payload) is preserved until the server reconciles it.
  const frozen = busy !== null || review?.attempted === true;
  const update = (fn: (d: ProjectDraft) => ProjectDraft) => {
    if (frozen) return;
    setDraft(fn); setMessage(null);
    // An edit after an unattempted review invalidates that proposal; a fresh request is built on next review.
    setReview((r) => (r && !r.attempted ? null : r));
  };
  async function runPreview() {
    const v = validateDraft(draft, registered); if (!v.ok) { setErrors(v.errors); return; }
    setErrors([]); setBusy("preview"); setMessage(null); const t = token; const startSig = sig;
    try {
      const preview = await previewProject(companyId, v.lines);
      if (!alive.current || !isCurrent(t)) return;
      if (sigRef.current !== startSig) { setMessage("تغيّرت البيانات أثناء المراجعة؛ راجع من جديد."); return; }
      setReview({ preview, draftSig: startSig, attempted: false, request: { company: companyId, project: projectId, expectedVersion: baseVersion, requestId: crypto.randomUUID(), name: v.name, notes: v.notes, supplier: draft.supplier, lines: v.lines, fingerprint: preview.fingerprint } });
    } catch (e) { if (alive.current && isCurrent(t)) setMessage((e as Error).message); }
    finally { if (alive.current) setBusy(null); }
  }
  async function save() {
    if (!review || busy) return;
    if (review.draftSig !== sigRef.current) { if (!review.attempted) setReview(null); setMessage("المراجعة لا تطابق البيانات الحالية؛ راجع من جديد قبل الحفظ."); return; }
    const t = token; const attempt = review; setBusy("save"); setMessage(null);
    try {
      const rev = await saveProjectRevision(attempt.request);
      if (!alive.current || !isCurrent(t)) return;
      await qc.invalidateQueries({ queryKey: projectsKey(companyId) });
      onSaved(rev);
    } catch (e) {
      if (!alive.current || !isCurrent(t)) return;
      const code = (e as { code?: string }).code;
      if (code === "STALE" || code === "CONFLICT" || code === "FORBIDDEN" || code === "NOT_AUTHENTICATED" || code === "INVALID_INPUT") {
        setReview(null); setMessage(`${(e as Error).message} — لم يُحفظ شيء. راجع العرض من جديد قبل الحفظ.`);
      } else { setReview({ ...attempt, attempted: true }); setMessage("لم نتمكن من تأكيد الحفظ. إعادة المحاولة ترسل الطلب نفسه تمامًا دون تكرار الإصدار."); }
    } finally { if (alive.current) setBusy(null); }
  }
  const pieces = catalog.data?.pieces ?? [];
  return (
    <section aria-label={baseVersion ? "تعديل مشروع" : "مشروع جديد"} className="space-y-5">
      <RouteLeaveGuard dirty={dirty} pending={busy === "save"} />
      <UnsavedChangesDialog open={confirmLeave} onDiscard={() => { setConfirmLeave(false); onCancel(); }} onContinue={() => setConfirmLeave(false)} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-bold">{baseVersion ? `إصدار جديد بعد الإصدار ${baseVersion}` : "مشروع جديد"}</h2>
        <Button variant="ghost" className="min-h-11" disabled={busy === "save"} onClick={() => (dirty ? setConfirmLeave(true) : onCancel())}>إلغاء</Button>
      </div>
      {review?.attempted && <p role="status" className="border-s-2 border-brass ps-3 text-sm">التعديل مقفل حتى تتأكد نتيجة محاولة الحفظ السابقة؛ أعد المحاولة لإرسال الطلب نفسه تمامًا.</p>}
      <fieldset disabled={frozen} aria-label="بيانات المشروع" className="m-0 min-w-0 space-y-5 border-0 p-0">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5"><Label htmlFor="project-name">اسم المشروع</Label><Input id="project-name" maxLength={120} value={draft.name} onChange={(e) => update((d) => ({ ...d, name: e.target.value }))} /></div>
        <div className="space-y-1.5"><Label htmlFor="project-supplier">المورد</Label>
          <select id="project-supplier" className={selectCls} value={draft.supplier ?? "none"} onChange={(e) => update((d) => ({ ...d, supplier: e.target.value === "jotun" ? "jotun" : null }))}>
            {SUPPLIER_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select></div>
        <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="project-notes">ملاحظات (اختياري)</Label><Textarea id="project-notes" maxLength={2000} value={draft.notes} onChange={(e) => update((d) => ({ ...d, notes: e.target.value }))} /></div>
      </div>
      <fieldset className="space-y-3 border border-border p-3 sm:p-4">
        <legend className="px-1 text-sm font-semibold">القطع</legend>
        {catalog.isPending && <p role="status">جارٍ تحميل دليل القطع…</p>}
        {catalog.isError && <p role="alert" className="text-sm">تعذّر تحميل دليل القطع؛ لا يمكن اختيار القطع الآن. <Button size="sm" variant="outline" onClick={() => void catalog.refetch()}>إعادة المحاولة</Button></p>}
        {draft.lines.length === 0 && <p className="text-sm text-muted-foreground">لم تُضف قطع بعد.</p>}
        {draft.lines.map((l, i) => (
          <div key={i} className="grid gap-2 border-b border-border pb-3 sm:grid-cols-[1fr_7rem_14rem_auto] sm:items-end">
            <div className="space-y-1"><Label htmlFor={`piece-${i}`}>القطعة {i + 1}</Label>
              <select id={`piece-${i}`} className={selectCls} value={l.item_key ?? ""} onChange={(e) => update((d) => ({ ...d, lines: d.lines.map((x, j) => (j === i ? { ...x, item_key: e.target.value ? Number(e.target.value) : null } : x)) }))}>
                <option value="">اختر قطعة</option>
                {pieces.map((p) => <option key={p.key} value={p.key}>{p.name}</option>)}
              </select></div>
            <div className="space-y-1"><Label htmlFor={`qty-${i}`}>الكمية</Label><Input id={`qty-${i}`} inputMode="numeric" value={l.quantity} onChange={(e) => update((d) => ({ ...d, lines: d.lines.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)) }))} /></div>
            <div className="space-y-1"><Label htmlFor={`src-${i}`}>مصدر التكلفة</Label>
              <select id={`src-${i}`} className={selectCls} value={l.cost_source ?? ""} onChange={(e) => update((d) => ({ ...d, lines: d.lines.map((x, j) => (j === i ? { ...x, cost_source: (e.target.value || null) as CostSource | null } : x)) }))}>
                <option value="">اختر المصدر صراحةً</option>
                {COST_SOURCES.map((s) => <option key={s} value={s}>{COST_SOURCE_LABELS[s]}</option>)}
              </select></div>
            <Button variant="ghost" className="min-h-11" aria-label={`إزالة القطعة ${i + 1} من المشروع`} onClick={() => update((d) => ({ ...d, lines: d.lines.filter((_, j) => j !== i) }))}><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
          </div>
        ))}
        <Button variant="outline" className="min-h-11" disabled={!catalog.data || draft.lines.length >= 200} onClick={() => update((d) => ({ ...d, lines: [...d.lines, { item_key: null, quantity: "1", cost_source: null }] }))}><Plus className="h-4 w-4" aria-hidden="true" />إضافة قطعة</Button>
        <p className="text-xs text-muted-foreground">يظهر المصدران منفصلين: «تفاصيل التصنيع المحسوبة» بأسعار الخامات الحالية، و«تكلفة مستوردة من PDF» إجمالي مُعلن. لا نختار أحدهما تلقائيًا.</p>
      </fieldset>
      </fieldset>
      {errors.length > 0 && <ul role="alert" className="list-disc space-y-1 ps-5 text-sm">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      {message && <p role="alert" className="text-sm">{message}</p>}
      {!review && <Button className="min-h-11" disabled={busy !== null || !catalog.data} onClick={() => void runPreview()}>{busy === "preview" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}مراجعة التكلفة قبل الحفظ</Button>}
      {review && (
        <div className="space-y-4 border border-brass/40 p-3 sm:p-4" aria-label="مراجعة قبل الحفظ" role="region">
          <h3 className="font-bold">المراجعة قبل الحفظ</h3>
          <p className="text-sm text-muted-foreground">هذه القيم كما قرأها الخادم الآن. إذا تغيّر سعر أو خامة قبل الحفظ سيُرفض الحفظ وتُطلب مراجعة جديدة. المورد: {supplierLabel(review.request.supplier)}.</p>
          <TotalsBlock t={review.preview} />
          <ResolvedLines lines={review.preview.lines} caption="مراجعة قطع المشروع" />
          <div className="flex flex-wrap gap-2">
            <Button className="min-h-11" disabled={busy !== null} onClick={() => void save()}>{busy === "save" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{review.attempted ? "إعادة محاولة الحفظ نفسه" : `حفظ الإصدار ${baseVersion + 1}`}</Button>
            {!review.attempted && <Button variant="outline" className="min-h-11" disabled={busy !== null} onClick={() => setReview(null)}>الرجوع للتعديل</Button>}
          </div>
        </div>
      )}
    </section>
  );
}
