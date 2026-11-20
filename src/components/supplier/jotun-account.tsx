import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileSpreadsheet, Loader2, Printer, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RouteLeaveGuard } from "@/components/app/unsaved-guard";
import { formatDateTime } from "@/lib/format";
import { formatListPrice } from "@/lib/price-list";
import { parseListPrice } from "@/lib/price-list-prices";
import { listProjects, projectsKey } from "@/lib/projects/api";
import { readAccount, submitWrite, supplierKey, type LedgerWrite } from "@/lib/supplier/api";
import { KIND_LABELS, balanceLabel, dateError, type Direction, type LedgerEntry, type SupplierAccount } from "@/lib/supplier/model";
import { statementSheet } from "@/lib/supplier/sheet";
import { downloadBlob, safeFilename, sheetToXlsxBlob } from "@/lib/projects/report-sheets";
import { useFinanceIdentity, useFinanceRead } from "@/lib/projects/identity";

const sel = "min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm";
const signed = (p: number) => (p > 0 ? "+" : p < 0 ? "−" : "") + formatListPrice(Math.abs(p));
const FINAL = new Set(["CONFLICT", "INVALID_INPUT", "FORBIDDEN", "IMMUTABLE", "NOT_AUTHENTICATED"]);

/** Single captured write with explicit confirm; ambiguous outcomes retry the identical request only. */
function useLedgerWrite(company: string, onDone: (e: LedgerEntry) => void) {
  const qc = useQueryClient(); const { token, isCurrent } = useFinanceIdentity();
  const [captured, setCaptured] = useState<LedgerWrite | null>(null);
  const [attempted, setAttempted] = useState(false); const [busy, setBusy] = useState(false); const [message, setMessage] = useState<string | null>(null);
  const alive = useRef(true); const flight = useRef(false); useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  async function run() {
    if (!captured || flight.current) return; flight.current = true; const t = token; setBusy(true); setMessage(null);
    try {
      setAttempted(true); const e = await submitWrite(company, captured);
      if (!alive.current || !isCurrent(t)) return;
      // Acknowledged: stay busy/locked (no new draft or review) until the statement refetch and reset finish.
      await qc.refetchQueries({ queryKey: supplierKey(company) });
      if (!alive.current || !isCurrent(t)) return;
      const refreshFailed = qc.getQueryState(supplierKey(company, "head"))?.status === "error";
      onDone(e); setCaptured(null); setAttempted(false);
      setMessage(e.replayed ? "سبق تسجيل هذه الحركة؛ لم تُكرَّر." : refreshFailed ? "تم التسجيل لكن تعذّر تحديث الكشف؛ أعد تحميل الكشف قبل تسجيل حركة جديدة." : "تم التسجيل.");
    } catch (err) {
      if (!alive.current || !isCurrent(t)) return;
      const code = (err as { code?: string }).code;
      if (code && FINAL.has(code)) { setCaptured(null); setAttempted(false); setMessage(`${(err as Error).message} — لم يُسجَّل شيء. حدّث الكشف وراجع من جديد.`); void qc.invalidateQueries({ queryKey: supplierKey(company) }); }
      else setMessage("لم نتمكن من تأكيد التسجيل. أعد المحاولة: يُرسل الطلب نفسه تمامًا ولا تتكرر الحركة.");
    } finally { flight.current = false; if (alive.current) setBusy(false); }
  }
  return { captured, attempted, busy, message, setMessage, capture: (w: LedgerWrite) => { if (flight.current || captured) return; setCaptured(w); setAttempted(false); setMessage(null); }, cancel: () => { if (!attempted && !busy) setCaptured(null); }, run };
}

function Confirm({ w, lines }: { w: ReturnType<typeof useLedgerWrite>; lines: string[] }) {
  if (!w.captured) return null;
  return (
    <div role="region" aria-label="تأكيد قبل التسجيل" className="space-y-2 border border-brass/50 p-3 text-sm">
      <p className="font-semibold">راجع قبل التسجيل — الحركات المسجلة لا تُعدَّل ولا تُحذف</p>
      <ul className="list-disc ps-5">{lines.map((l) => <li key={l}><bdi>{l}</bdi></li>)}</ul>
      <div className="flex flex-wrap gap-2">
        <Button className="min-h-11" disabled={w.busy} onClick={() => void w.run()}>{w.busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{w.attempted ? "إعادة محاولة الطلب نفسه" : "تأكيد التسجيل"}</Button>
        {!w.attempted && <Button variant="outline" className="min-h-11" disabled={w.busy} onClick={w.cancel}>الرجوع للتعديل</Button>}
      </div>
    </div>
  );
}

export function JotunAccount({ companyId, companyName }: { companyId: string; companyName: string }) {
  const q = useQuery({ queryKey: supplierKey(companyId, "head"), queryFn: ({ signal }) => readAccount(companyId, null, signal) });
  const [older, setOlder] = useState<LedgerEntry[]>([]); const [loadingOlder, setLoadingOlder] = useState(false); const [olderError, setOlderError] = useState(false);
  const [moreAvailable, setMoreAvailable] = useState<boolean | null>(null);
  const { token, isCurrent } = useFinanceIdentity();
  const head = useRef<{ version: number | undefined; gen: number; abort: AbortController | null }>({ version: undefined, gen: 0, abort: null });
  head.current.version = q.data?.version;
  useEffect(() => { head.current.gen++; head.current.abort?.abort(); head.current.abort = null; setOlder([]); setMoreAvailable(null); setLoadingOlder(false); }, [q.data?.version]);
  const gate = useFinanceRead(q, supplierKey(companyId, "head"));
  if (q.isPending) return <p role="status">جارٍ تحميل حساب جوتن…</p>;
  if (gate.denied) return <p role="alert" className="border border-border p-4 text-sm">لم تعد تملك صلاحية عرض حساب جوتن؛ أُخفيت القيم وجارٍ التحقق من الجلسة.</p>;
  // A transient refresh failure keeps the last good statement (and any unresolved captured write) mounted, dated, with exports off.
  if (q.isError && !gate.data) return <div role="alert" className="flex flex-wrap items-center gap-3 border border-border p-4 text-sm"><span>{q.error.message}</span><Button size="sm" variant="outline" onClick={() => void q.refetch()}>إعادة المحاولة</Button></div>;
  const loaded = gate.data;
  if (!loaded) return <p role="status">جارٍ تحميل حساب جوتن…</p>;
  const acc: SupplierAccount = loaded;
  const entries = [...acc.entries, ...older];
  const hasMore = moreAvailable ?? acc.has_more;
  async function loadOlder() {
    const last = entries[entries.length - 1]; if (!last || loadingOlder) return; const t = token; const v = acc.version; const gen = head.current.gen;
    const ac = new AbortController(); head.current.abort = ac; setLoadingOlder(true); setOlderError(false);
    const current = () => isCurrent(t) && head.current.gen === gen && head.current.version === v && !ac.signal.aborted;
    try {
      const page = await readAccount(companyId, last.ordinal, ac.signal); if (!current()) return;
      if (page.version !== v) { void q.refetch(); return; }
      if (!olderPageFits(entries, page.entries, last.ordinal)) { setOlderError(true); return; }
      setOlder((o) => [...o, ...page.entries]); setMoreAvailable(page.has_more);
    } catch { if (current()) setOlderError(true); } finally { if (head.current.gen === gen) { setLoadingOlder(false); head.current.abort = null; } }
  }
  return (
    <div className="print-report space-y-6">
      {gate.stale && <div role="alert" className="print:hidden flex flex-wrap items-center gap-3 border border-border p-3 text-sm"><span>تعذّر تحديث الكشف؛ المعروض آخر قراءة ناجحة {formatDateTime(new Date(gate.updatedAt).toISOString())}. الطباعة والتصدير معطّلان حتى تنجح القراءة.</span><Button size="sm" variant="outline" onClick={() => void q.refetch()}>إعادة المحاولة</Button></div>}
      <p className="print:hidden border-s-2 border-brass ps-3 text-sm text-muted-foreground">سجل داخلي لحساب المورد جوتن فقط: فواتير الشراء والمدفوعات المسددة والرصيد. لا يرتبط بأي حساب رسمي لجوتن ولا ينفّذ تحويلات بنكية، ولا يغيّر أسعار الخامات أو تكاليف المشاريع.</p>
      {!acc.initialized ? <OpeningForm companyId={companyId} acc={acc} /> : (
        <>
          <BalanceCard acc={acc} />
          <EntryForm companyId={companyId} acc={acc} />
          <Statement companyId={companyId} companyName={companyName} acc={acc} entries={entries} stale={gate.stale} />
          {hasMore && <Button variant="outline" className="print:hidden min-h-11" disabled={loadingOlder} onClick={() => void loadOlder()}>{loadingOlder && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}عرض حركات أقدم</Button>}
          {olderError && <p role="alert" className="text-sm">تعذّر تحميل الحركات الأقدم؛ حاول مرة أخرى.</p>}
        </>
      )}
    </div>
  );
}

/** An older page must be strictly below the boundary, strictly descending, and share no IDs with loaded rows. */
export function olderPageFits(loaded: LedgerEntry[], page: LedgerEntry[], boundary: number): boolean {
  const ids = new Set(loaded.map((e) => e.id)); let prev = boundary;
  for (const e of page) { if (!(e.ordinal < prev) || ids.has(e.id)) return false; ids.add(e.id); prev = e.ordinal; }
  return true;
}

function BalanceCard({ acc }: { acc: SupplierAccount }) {
  const b = acc.balance_piastres!;
  return (
    <section aria-label="الرصيد الحالي" className="border border-border p-4">
      <p className="text-xs text-muted-foreground">الرصيد الحالي · إصدار {acc.version} · منذ {acc.opening_date}</p>
      <p className="text-2xl font-bold"><bdi>{formatListPrice(Math.abs(b))}</bdi></p>
      <p className="text-sm font-semibold">{balanceLabel(b)}</p>
      <p className="text-xs text-muted-foreground">قُرئ {formatDateTime(acc.observed_at)}</p>
    </section>
  );
}

function OpeningForm({ companyId, acc }: { companyId: string; acc: SupplierAccount }) {
  const [direction, setDirection] = useState<Direction>("owed"); const [amount, setAmount] = useState(""); const [date, setDate] = useState(""); const [note, setNote] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const w = useLedgerWrite(companyId, () => { setAmount(""); setDate(""); setNote(""); });
  const dirty = amount !== "" || date !== "" || note !== "";
  const locked = !!w.captured || w.busy;
  function review() {
    if (locked) return;
    const e: string[] = []; const p = parseListPrice(amount); const de = dateError(date, null, acc.today);
    if (p === null) e.push("اكتب المبلغ بالجنيه (صفر مسموح)."); if (de) e.push(de); if (note.trim().length > 500) e.push("الملاحظة حتى 500 حرف.");
    setErrors(e); if (e.length || p === null) return;
    w.capture({ op: "initialize", requestId: crypto.randomUUID(), direction: p === 0 ? "owed" : direction, amount: p, date, note: note.trim() || null });
  }
  const c = w.captured?.op === "initialize" ? w.captured : null;
  return (
    <section aria-label="الرصيد الافتتاحي" className="space-y-4 border border-border p-4">
      <RouteLeaveGuard dirty={dirty && !w.busy} pending={w.busy || w.attempted} />
      <h2 className="text-lg font-bold">لم يُهيأ الحساب بعد</h2>
      <p className="text-sm text-muted-foreground">الرصيد غير معروف حتى تسجّل رصيدًا افتتاحيًا. يُسجَّل مرة واحدة فقط ولا يُعاد تهيئته؛ التصحيح لاحقًا يكون بتسوية افتتاحية موضحة. الرصيد يمثل بداية يوم التاريخ المختار، فلا تسجّل بعده فواتير أو مدفوعات سبق احتسابها فيه.</p>
      <fieldset disabled={locked} className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1 sm:col-span-2"><span className="text-sm font-medium">الاتجاه</span>
          <div className="flex flex-wrap gap-4" role="radiogroup" aria-label="اتجاه الرصيد الافتتاحي">
            <label className="flex items-center gap-2 text-sm"><input type="radio" name="dir" checked={direction === "owed"} onChange={() => setDirection("owed")} />علينا لجوتن</label>
            <label className="flex items-center gap-2 text-sm"><input type="radio" name="dir" checked={direction === "credit"} onChange={() => setDirection("credit")} />رصيد لصالحنا لدى جوتن</label>
          </div></div>
        <div className="space-y-1"><Label htmlFor="open-amount">المبلغ (ج.م)</Label><Input id="open-amount" inputMode="decimal" dir="ltr" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="open-date">تاريخ الرصيد</Label><Input id="open-date" type="date" dir="ltr" max={acc.today} value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="space-y-1 sm:col-span-2"><Label htmlFor="open-note">ملاحظة (اختياري)</Label><Textarea id="open-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></div>
      </fieldset>
      {errors.length > 0 && <ul role="alert" className="list-disc ps-5 text-sm">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      {w.message && <p role="alert" className="text-sm">{w.message}</p>}
      {!c ? <Button className="min-h-11" disabled={locked} onClick={review}>مراجعة الرصيد الافتتاحي</Button>
        : <Confirm w={w} lines={[`${c.amount === 0 ? "لا رصيد (صفر)" : c.direction === "owed" ? "علينا لجوتن" : "رصيد لصالحنا لدى جوتن"}: ${formatListPrice(c.amount)}`, `التاريخ: ${c.date}`, ...(c.note ? [`ملاحظة: ${c.note}`] : [])]} />}
    </section>
  );
}

type Kind = "invoice" | "payment" | "adjustment";
function EntryForm({ companyId, acc }: { companyId: string; acc: SupplierAccount }) {
  const [kind, setKind] = useState<Kind>("invoice"); const [reference, setReference] = useState(""); const [date, setDate] = useState(""); const [amount, setAmount] = useState("");
  const [direction, setDirection] = useState<Direction | null>(null); const [note, setNote] = useState(""); const [project, setProject] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const projects = useQuery({ queryKey: projectsKey(companyId, "list", "first-page"), queryFn: ({ signal }) => listProjects(companyId, null, signal).then((r) => r.items), retry: false });
  const reset = () => { setReference(""); setDate(""); setAmount(""); setDirection(null); setNote(""); setProject(""); };
  const w = useLedgerWrite(companyId, reset);
  const dirty = reference !== "" || date !== "" || amount !== "" || note !== "" || project !== "" || direction !== null;
  const locked = !!w.captured || w.busy;
  function review() {
    if (locked) return;
    const e: string[] = []; const p = parseListPrice(amount); const de = dateError(date, acc.opening_date, acc.today);
    if (p === null || p === 0) e.push("اكتب مبلغًا موجبًا بالجنيه كما في المستند."); if (de) e.push(de);
    if (kind === "invoice" && !reference.trim()) e.push("رقم الفاتورة مطلوب."); if (reference.trim().length > 80) e.push("المرجع حتى 80 حرفًا.");
    if (kind === "adjustment" && !direction) e.push("اختر اتجاه التسوية صراحةً."); if (kind === "adjustment" && note.trim().length < 3) e.push("سبب التسوية مطلوب.");
    if (note.trim().length > 500) e.push("الملاحظة حتى 500 حرف.");
    setErrors(e); if (e.length || p === null) return;
    w.capture({ op: "record", requestId: crypto.randomUUID(), expected: acc.version, kind, reference: reference.trim() || null, date, amount: p, direction: kind === "adjustment" ? direction : null, note: note.trim() || null, project: kind !== "adjustment" && project ? project : null });
  }
  const c = w.captured?.op === "record" ? w.captured : null;
  const effect = (k: Kind, d: Direction | null) => (k === "invoice" ? "تزيد ما علينا" : k === "payment" ? "تُنقص ما علينا (قد تُنشئ رصيدًا لصالحنا)" : d === "credit" ? "تُنقص ما علينا" : "تزيد ما علينا");
  return (
    <section aria-label="تسجيل حركة" className="print:hidden space-y-4 border border-border p-4">
      <RouteLeaveGuard dirty={dirty && !w.busy} pending={w.busy || w.attempted} />
      <h2 className="text-lg font-bold">تسجيل حركة</h2>
      <fieldset disabled={locked} className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1"><Label htmlFor="entry-kind">النوع</Label>
          <select id="entry-kind" className={sel} value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
            <option value="invoice">فاتورة شراء</option><option value="payment">دفعة مسددة بالفعل</option><option value="adjustment">تسوية افتتاحية (تصحيح الرصيد الافتتاحي)</option>
          </select></div>
        <div className="space-y-1"><Label htmlFor="entry-ref">{kind === "invoice" ? "رقم الفاتورة" : "المرجع (اختياري)"}</Label><Input id="entry-ref" maxLength={80} value={reference} onChange={(e) => setReference(e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="entry-date">تاريخ المستند</Label><Input id="entry-date" type="date" dir="ltr" min={acc.opening_date ?? undefined} max={acc.today} value={date} onChange={(e) => setDate(e.target.value)} /></div>
        <div className="space-y-1"><Label htmlFor="entry-amount">{kind === "invoice" ? "إجمالي الفاتورة (ج.م)" : "المبلغ (ج.م)"}</Label><Input id="entry-amount" inputMode="decimal" dir="ltr" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
        {kind === "adjustment" ? (
          <div className="space-y-1 sm:col-span-2"><span className="text-sm font-medium">اتجاه التسوية</span>
            <div className="flex flex-wrap gap-4" role="radiogroup" aria-label="اتجاه التسوية">
              <label className="flex items-center gap-2 text-sm"><input type="radio" name="adj" checked={direction === "owed"} onChange={() => setDirection("owed")} />يزيد ما علينا</label>
              <label className="flex items-center gap-2 text-sm"><input type="radio" name="adj" checked={direction === "credit"} onChange={() => setDirection("credit")} />يُنقص ما علينا</label>
            </div></div>
        ) : (
          <div className="space-y-1 sm:col-span-2"><Label htmlFor="entry-project">مشروع (اختياري)</Label>
            <select id="entry-project" className={sel} value={project} onChange={(e) => setProject(e.target.value)} disabled={!projects.data}>
              <option value="">بدون مشروع</option>{projects.data?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>{projects.isError && <p className="text-xs text-muted-foreground">تعذّر تحميل المشاريع؛ يمكن التسجيل بدون ربط.</p>}</div>
        )}
        <div className="space-y-1 sm:col-span-2"><Label htmlFor="entry-note">{kind === "adjustment" ? "سبب التسوية" : "ملاحظة (اختياري)"}</Label><Textarea id="entry-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></div>
      </fieldset>
      <p className="text-xs text-muted-foreground">المبلغ يُدخل يدويًا كما في المستند الفعلي؛ لا نحسب ضرائب ولا أسعارًا ولا نصنّفه كإيراد. الخادم يحدد إشارة الحركة.</p>
      {errors.length > 0 && <ul role="alert" className="list-disc ps-5 text-sm">{errors.map((e) => <li key={e}>{e}</li>)}</ul>}
      {w.message && <p role="alert" className="text-sm">{w.message}</p>}
      {!c ? <Button className="min-h-11" disabled={locked} onClick={review}>مراجعة الحركة</Button>
        : <Confirm w={w} lines={[`${KIND_LABELS[c.kind]}${c.reference ? ` ${c.reference}` : ""}: ${formatListPrice(c.amount)} — ${effect(c.kind, c.direction)}`, `تاريخ المستند: ${c.date}`, `إصدار الحساب المتوقع: ${c.expected}`, ...(c.note ? [`ملاحظة: ${c.note}`] : [])]} />}
    </section>
  );
}

function Statement({ companyId, companyName, acc, entries, stale }: { companyId: string; companyName: string; acc: SupplierAccount; entries: LedgerEntry[]; stale: boolean }) {
  const [target, setTarget] = useState<LedgerEntry | null>(null); const [reason, setReason] = useState(""); const [reasonError, setReasonError] = useState(false);
  const w = useLedgerWrite(companyId, () => { setTarget(null); setReason(""); });
  const { token, isCurrent } = useFinanceIdentity(); const [exporting, setExporting] = useState(false); const [exportError, setExportError] = useState(false);
  const alive = useRef(true); useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const c = w.captured?.op === "reverse" ? w.captured : null;
  return (
    <section aria-label="كشف الحساب" className="space-y-3">
      <RouteLeaveGuard dirty={(!!target && reason !== "") && !w.busy} pending={w.busy || w.attempted} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">كشف الحساب</h2>
        <div className="print:hidden flex flex-wrap gap-2">
          <Button variant="outline" className="min-h-11" disabled={stale} onClick={() => { if (!stale && isCurrent(token)) window.print(); }}><Printer className="h-4 w-4" aria-hidden="true" />طباعة / حفظ PDF</Button>
          <Button variant="outline" className="min-h-11" disabled={exporting || stale} onClick={async () => { const t = token; setExporting(true); setExportError(false);
            try { const blob = await sheetToXlsxBlob(statementSheet(acc, entries, companyName), "كشف جوتن"); if (alive.current && isCurrent(t)) downloadBlob(blob, safeFilename(`كشف حساب جوتن إصدار ${acc.version}`)); }
            catch { if (alive.current) setExportError(true); } finally { if (alive.current) setExporting(false); } }}>
            {exporting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />}تنزيل Excel</Button>
        </div>
      </div>
      <p className="text-xs text-muted-foreground">الترتيب حسب رقم التسجيل وليس تاريخ المستند. موجب = يزيد ما علينا، سالب = يُنقصه. {entries.length < acc.version ? `معروض ${entries.length} من ${acc.version} حركة.` : ""}</p>
      {exportError && <p role="alert" className="text-sm">تعذّر إنشاء ملف Excel؛ حاول مرة أخرى.</p>}
      {w.message && <p role="alert" className="text-sm">{w.message}</p>}
      <div className="report-table-wrap overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">حركات حساب جوتن</caption>
          <thead className="max-sm:hidden"><tr className="border-b border-border text-xs text-muted-foreground">
            <th className="p-2 text-start">رقم</th><th className="p-2 text-start">النوع</th><th className="p-2 text-start">المرجع</th><th className="p-2 text-start">تاريخ المستند</th><th className="p-2 text-start">الحركة</th><th className="p-2 text-start">الرصيد بعدها</th><th className="p-2 print:hidden"><span className="sr-only">إجراءات</span></th>
          </tr></thead>
          <tbody>
            {entries.map((e) => (
              <tr key={e.id} className="border-b border-border align-top max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-3 max-sm:py-2">
                <td className="p-2 max-sm:col-span-2"><span className="font-semibold">#{e.ordinal} · {KIND_LABELS[e.kind]}</span>{e.reversed_by && <span className="ms-2 text-xs text-muted-foreground">(معكوسة)</span>}{e.note && <span className="block text-xs text-muted-foreground break-words"><bdi>{e.note}</bdi></span>}</td>
                <td className="p-2 max-sm:hidden">{KIND_LABELS[e.kind]}</td>
                <td className="p-2 break-words"><bdi>{e.reference ?? "—"}</bdi></td>
                <td className="p-2" dir="ltr">{e.document_date}</td>
                <td className="p-2 font-semibold"><span className="sm:hidden text-xs font-normal text-muted-foreground">الحركة: </span><bdi dir="ltr">{signed(e.delta_piastres)}</bdi></td>
                <td className="p-2"><span className="sm:hidden text-xs text-muted-foreground">الرصيد: </span><bdi dir="ltr">{signed(e.balance_after_piastres)}</bdi></td>
                <td className="p-2 print:hidden">{e.kind !== "opening" && e.kind !== "reversal" && !e.reversed_by && (
                  <Button size="sm" variant="ghost" className="min-h-10" aria-label={`عكس الحركة رقم ${e.ordinal}`} disabled={!!w.captured || w.busy} onClick={() => { setTarget(e); setReason(""); setReasonError(false); }}><Undo2 className="h-4 w-4" aria-hidden="true" />عكس</Button>
                )}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {target && (
        <div role="region" aria-label="عكس حركة" className="print:hidden space-y-2 border border-border p-3">
          <p className="text-sm font-semibold">عكس الحركة رقم {target.ordinal} ({KIND_LABELS[target.kind]}) بالكامل: <bdi dir="ltr">{signed(-target.delta_piastres)}</bdi></p>
          <p className="text-xs text-muted-foreground">تُضاف حركة عكس جديدة بتاريخ اليوم؛ الحركة الأصلية تبقى كما هي. للتصحيح سجّل الحركة الصحيحة بعدها كحركة جديدة.</p>
          <Label htmlFor="reverse-reason">سبب العكس</Label>
          <Textarea id="reverse-reason" maxLength={500} value={reason} disabled={!!c || w.busy} onChange={(ev) => setReason(ev.target.value)} />
          {reasonError && <p role="alert" className="text-sm">اكتب سببًا من 3 أحرف على الأقل.</p>}
          {!c ? <div className="flex flex-wrap gap-2"><Button className="min-h-11" disabled={w.busy} onClick={() => { if (w.busy) return; const r = reason.trim(); if (r.length < 3 || r.length > 500) { setReasonError(true); return; } w.capture({ op: "reverse", requestId: crypto.randomUUID(), expected: acc.version, entry: target.id, reason: r }); }}>مراجعة العكس</Button>
            <Button variant="outline" className="min-h-11" disabled={w.busy} onClick={() => { setTarget(null); setReason(""); }}>إلغاء</Button></div>
            : <Confirm w={w} lines={[`عكس الحركة رقم ${target.ordinal}`, `السبب: ${c.reason}`, `إصدار الحساب المتوقع: ${c.expected}`]} />}
        </div>
      )}
    </section>
  );
}
