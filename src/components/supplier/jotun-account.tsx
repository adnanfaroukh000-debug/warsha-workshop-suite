import { olderPageFits } from "@/lib/supplier/model";
import { ListSearch } from "@/components/app/list-search";
import { matchesSearch } from "@/lib/projects/workspace";
import { useEffect, useRef, useState, type ReactNode } from "react";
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
import {
  readAccount,
  submitWrite,
  supplierKey,
  type LedgerWrite,
} from "@/lib/supplier/api";
import {
  KIND_LABELS,
  balanceLabel,
  dateError,
  entriesInPeriod,
  isIsoDate,
  type Direction,
  type LedgerEntry,
  type StatementPeriod,
  type SupplierAccount,
} from "@/lib/supplier/model";
import { statementSheet } from "@/lib/supplier/sheet";
import { readCompleteStatement } from "@/lib/supplier/statement";
import {
  downloadBlob,
  safeFilename,
  sheetToXlsxBlob,
} from "@/lib/projects/report-sheets";
import {
  blockIdentity,
  isAuthDenial,
  useFinanceIdentity,
  useFinanceRead,
} from "@/lib/projects/identity";
import { translate as tr, useLanguage } from "@/lib/language";

const sel =
  "min-h-11 w-full rounded-md border border-input bg-background px-3 text-sm";
const signed = (p: number) =>
  (p > 0 ? "+" : p < 0 ? "−" : "") + formatListPrice(Math.abs(p));
const FINAL = new Set([
  "CONFLICT",
  "INVALID_INPUT",
  "FORBIDDEN",
  "IMMUTABLE",
  "NOT_AUTHENTICATED",
]);

/** Single captured write with explicit confirm; ambiguous outcomes retry the identical request only. */
function useLedgerWrite(company: string, onDone: (e: LedgerEntry) => void) {
  const qc = useQueryClient();
  const { token, isCurrent } = useFinanceIdentity();
  const [captured, setCaptured] = useState<LedgerWrite | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const alive = useRef(true);
  const flight = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function run() {
    if (!captured || flight.current) return;
    flight.current = true;
    const t = token;
    setBusy(true);
    setMessage(null);
    try {
      setAttempted(true);
      const e = await submitWrite(company, captured);
      if (!alive.current || !isCurrent(t)) return;
      // Acknowledged: stay busy/locked (no new draft or review) until the statement refetch and reset finish.
      await qc.refetchQueries({ queryKey: supplierKey(company) });
      if (!alive.current || !isCurrent(t)) return;
      const refreshFailed =
        qc.getQueryState(supplierKey(company, "head"))?.status === "error";
      onDone(e);
      setCaptured(null);
      setAttempted(false);
      setMessage(
        e.replayed
          ? tr("سبق تسجيل هذه الحركة؛ لم تُكرَّر.")
          : refreshFailed
            ? tr(
                "تم التسجيل لكن تعذّر تحديث الكشف؛ أعد تحميل الكشف قبل تسجيل حركة جديدة.",
              )
            : tr("تم التسجيل."),
      );
    } catch (err) {
      if (!alive.current || !isCurrent(t)) return;
      const code = (err as { code?: string }).code;
      if (code && FINAL.has(code)) {
        setCaptured(null);
        setAttempted(false);
        setMessage(
          tr(
            "{0} — لم يُسجَّل شيء. حدّث الكشف وراجع من جديد.",
            tr((err as Error).message),
          ),
        );
        void qc.invalidateQueries({ queryKey: supplierKey(company) });
      } else
        setMessage(
          tr(
            "لم نتمكن من تأكيد التسجيل. أعد المحاولة: يُرسل الطلب نفسه تمامًا ولا تتكرر الحركة.",
          ),
        );
    } finally {
      flight.current = false;
      if (alive.current) setBusy(false);
    }
  }
  return {
    captured,
    attempted,
    busy,
    message,
    setMessage,
    capture: (w: LedgerWrite) => {
      if (flight.current || captured) return;
      setCaptured(w);
      setAttempted(false);
      setMessage(null);
    },
    cancel: () => {
      if (!attempted && !busy) setCaptured(null);
    },
    run,
  };
}

function Confirm({
  w,
  lines,
}: {
  w: ReturnType<typeof useLedgerWrite>;
  lines: string[];
}) {
  useLanguage();
  if (!w.captured) return null;
  return (
    <div
      role="region"
      aria-label={tr("تأكيد قبل التسجيل")}
      className="space-y-2 border border-brass/50 p-3 text-sm"
    >
      <p className="font-semibold">
        {tr("راجع قبل التسجيل — الحركات المسجلة لا تُعدَّل ولا تُحذف")}
      </p>
      <ul className="list-disc ps-5">
        {lines.map((l) => (
          <li key={l}>
            <bdi>{l}</bdi>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          className="min-h-11"
          disabled={w.busy}
          onClick={() => void w.run()}
        >
          {w.busy && (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          )}
          {w.attempted ? tr("إعادة محاولة الطلب نفسه") : tr("تأكيد التسجيل")}
        </Button>
        {!w.attempted && (
          <Button
            variant="outline"
            className="min-h-11"
            disabled={w.busy}
            onClick={w.cancel}
          >
            {tr("الرجوع للتعديل")}
          </Button>
        )}
      </div>
    </div>
  );
}

export function JotunAccount({
  companyId,
  companyName,
}: {
  companyId: string;
  companyName: string;
}) {
  useLanguage();
  const q = useQuery({
    queryKey: supplierKey(companyId, "head"),
    queryFn: ({ signal }) => readAccount(companyId, null, signal),
  });
  const [older, setOlder] = useState<LedgerEntry[]>([]);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError] = useState(false);
  const [moreAvailable, setMoreAvailable] = useState<boolean | null>(null);
  const { token, isCurrent } = useFinanceIdentity();
  const head = useRef<{
    version: number | undefined;
    gen: number;
    abort: AbortController | null;
  }>({ version: undefined, gen: 0, abort: null });
  head.current.version = q.data?.version;
  useEffect(() => {
    head.current.gen++;
    head.current.abort?.abort();
    head.current.abort = null;
    setOlder([]);
    setMoreAvailable(null);
    setLoadingOlder(false);
  }, [q.data?.version]);
  const gate = useFinanceRead(q, supplierKey(companyId, "head"));
  if (q.isPending) return <p role="status">{tr("جارٍ تحميل حساب جوتن…")}</p>;
  if (gate.denied)
    return (
      <p role="alert" className="border border-border p-4 text-sm">
        {tr(
          "لم تعد تملك صلاحية عرض حساب جوتن؛ أُخفيت القيم وجارٍ التحقق من الجلسة.",
        )}
      </p>
    );
  // A transient refresh failure keeps the last good statement (and any unresolved captured write) mounted, dated, with exports off.
  if (q.isError && !gate.data)
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center gap-3 border border-border p-4 text-sm"
      >
        <span>{tr(q.error.message)}</span>
        <Button size="sm" variant="outline" onClick={() => void q.refetch()}>
          {tr("إعادة المحاولة")}
        </Button>
      </div>
    );
  const loaded = gate.data;
  if (!loaded) return <p role="status">{tr("جارٍ تحميل حساب جوتن…")}</p>;
  const acc: SupplierAccount = loaded;
  const entries = [...acc.entries, ...older];
  const hasMore = moreAvailable ?? acc.has_more;
  async function loadOlder() {
    const last = entries[entries.length - 1];
    if (!last || loadingOlder) return;
    const t = token;
    const v = acc.version;
    const gen = head.current.gen;
    const ac = new AbortController();
    head.current.abort = ac;
    setLoadingOlder(true);
    setOlderError(false);
    const current = () =>
      isCurrent(t) &&
      head.current.gen === gen &&
      head.current.version === v &&
      !ac.signal.aborted;
    try {
      const page = await readAccount(companyId, last.ordinal, ac.signal);
      if (!current()) return;
      if (page.version !== v) {
        void q.refetch();
        return;
      }
      if (!olderPageFits(entries, page.entries, last.ordinal)) {
        setOlderError(true);
        return;
      }
      setOlder((o) => [...o, ...page.entries]);
      setMoreAvailable(page.has_more);
    } catch {
      if (current()) setOlderError(true);
    } finally {
      if (head.current.gen === gen) {
        setLoadingOlder(false);
        head.current.abort = null;
      }
    }
  }
  return (
    <div className="print-report space-y-6">
      {gate.stale && (
        <div
          role="alert"
          className="print:hidden flex flex-wrap items-center gap-3 border border-border p-3 text-sm"
        >
          <span>
            {tr("تعذّر تحديث الكشف؛ المعروض آخر قراءة ناجحة ")}
            {formatDateTime(new Date(gate.updatedAt).toISOString())}
            {tr(". الطباعة والتصدير معطّلان حتى تنجح القراءة.")}
          </span>
          <Button size="sm" variant="outline" onClick={() => void q.refetch()}>
            {tr("إعادة المحاولة")}
          </Button>
        </div>
      )}
      <p className="print:hidden border-s-2 border-brass ps-3 text-sm text-muted-foreground">
        {tr(
          "سجل داخلي لحساب المورد جوتن فقط: فواتير الشراء والمدفوعات المسددة والرصيد. لا يرتبط بأي حساب رسمي لجوتن ولا ينفّذ تحويلات بنكية، ولا يغيّر أسعار الخامات أو تكاليف المشاريع.",
        )}
      </p>
      {!acc.initialized ? (
        <OpeningForm companyId={companyId} acc={acc} />
      ) : (
        <>
          <BalanceCard acc={acc} />
          <EntryForm companyId={companyId} acc={acc} />
          <Statement
            companyId={companyId}
            companyName={companyName}
            acc={acc}
            entries={entries}
            stale={gate.stale}
            refresh={q.refetch}
            olderControls={
              <>
                {hasMore && (
                  <Button
                    variant="outline"
                    className="print:hidden min-h-11"
                    disabled={loadingOlder}
                    onClick={() => void loadOlder()}
                  >
                    {loadingOlder && (
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                    )}
                    {tr("عرض حركات أقدم")}
                  </Button>
                )}
                {olderError && (
                  <p role="alert" className="text-sm">
                    {tr("تعذّر تحميل الحركات الأقدم؛ حاول مرة أخرى.")}
                  </p>
                )}
              </>
            }
          />
        </>
      )}
    </div>
  );
}

function BalanceCard({ acc }: { acc: SupplierAccount }) {
  useLanguage();
  const b = acc.balance_piastres!;
  return (
    <section
      aria-label={tr("الرصيد الحالي")}
      className="border border-border p-4"
    >
      <p className="text-xs text-muted-foreground">
        {tr("الرصيد الحالي · إصدار ")}
        {acc.version}
        {tr(" · منذ ")}
        {acc.opening_date}
      </p>
      <p className="text-2xl font-bold">
        <bdi>{formatListPrice(Math.abs(b))}</bdi>
      </p>
      <p className="text-sm font-semibold">{tr(balanceLabel(b))}</p>
      <p className="text-xs text-muted-foreground">
        {tr("قُرئ ")}
        {formatDateTime(acc.observed_at)}
      </p>
    </section>
  );
}

function OpeningForm({
  companyId,
  acc,
}: {
  companyId: string;
  acc: SupplierAccount;
}) {
  useLanguage();
  const [direction, setDirection] = useState<Direction>("owed");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const w = useLedgerWrite(companyId, () => {
    setAmount("");
    setDate("");
    setNote("");
  });
  const dirty = amount !== "" || date !== "" || note !== "";
  const locked = !!w.captured || w.busy;
  function review() {
    if (locked) return;
    const e: string[] = [];
    const p = parseListPrice(amount);
    const de = dateError(date, null, acc.today);
    if (p === null) e.push(tr("اكتب المبلغ بالجنيه (صفر مسموح)."));
    if (de) e.push(de);
    if (note.trim().length > 500) e.push(tr("الملاحظة حتى 500 حرف."));
    setErrors(e);
    if (e.length || p === null) return;
    w.capture({
      op: "initialize",
      requestId: crypto.randomUUID(),
      direction: p === 0 ? "owed" : direction,
      amount: p,
      date,
      note: note.trim() || null,
    });
  }
  const c = w.captured?.op === "initialize" ? w.captured : null;
  return (
    <section
      aria-label={tr("الرصيد الافتتاحي")}
      className="space-y-4 border border-border p-4"
    >
      <RouteLeaveGuard
        dirty={dirty && !w.busy}
        pending={w.busy || w.attempted}
      />
      <h2 className="text-lg font-bold">{tr("لم يُهيأ الحساب بعد")}</h2>
      <p className="text-sm text-muted-foreground">
        {tr(
          "الرصيد غير معروف حتى تسجّل رصيدًا افتتاحيًا. يُسجَّل مرة واحدة فقط ولا يُعاد تهيئته؛ التصحيح لاحقًا يكون بتسوية افتتاحية موضحة. الرصيد يمثل بداية يوم التاريخ المختار، فلا تسجّل بعده فواتير أو مدفوعات سبق احتسابها فيه.",
        )}
      </p>
      <fieldset disabled={locked} className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1 sm:col-span-2">
          <span className="text-sm font-medium">{tr("الاتجاه")}</span>
          <div
            className="flex flex-wrap gap-4"
            role="radiogroup"
            aria-label={tr("اتجاه الرصيد الافتتاحي")}
          >
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="dir"
                checked={direction === "owed"}
                onChange={() => setDirection("owed")}
              />
              {tr("علينا لجوتن")}
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="dir"
                checked={direction === "credit"}
                onChange={() => setDirection("credit")}
              />
              {tr("رصيد لصالحنا لدى جوتن")}
            </label>
          </div>
        </div>
        <div className="space-y-1">
          <Label htmlFor="open-amount">{tr("المبلغ (ج.م)")}</Label>
          <Input
            id="open-amount"
            inputMode="decimal"
            dir="ltr"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="open-date">{tr("تاريخ الرصيد")}</Label>
          <Input
            id="open-date"
            type="date"
            dir="ltr"
            max={acc.today}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <div className="space-y-1 sm:col-span-2">
          <Label htmlFor="open-note">{tr("ملاحظة (اختياري)")}</Label>
          <Textarea
            id="open-note"
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </fieldset>
      {errors.length > 0 && (
        <ul role="alert" className="list-disc ps-5 text-sm">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {w.message && (
        <p role="alert" className="text-sm">
          {tr(w.message)}
        </p>
      )}
      {!c ? (
        <Button className="min-h-11" disabled={locked} onClick={review}>
          {tr("مراجعة الرصيد الافتتاحي")}
        </Button>
      ) : (
        <Confirm
          w={w}
          lines={[
            `${c.amount === 0 ? tr("لا رصيد (صفر)") : c.direction === "owed" ? tr("علينا لجوتن") : tr("رصيد لصالحنا لدى جوتن")}: ${formatListPrice(c.amount)}`,
            tr("التاريخ: {0}", tr(c.date)),
            ...(c.note ? [tr("ملاحظة: {0}", c.note)] : []),
          ]}
        />
      )}
    </section>
  );
}

type Kind = "invoice" | "payment" | "adjustment";
function EntryForm({
  companyId,
  acc,
}: {
  companyId: string;
  acc: SupplierAccount;
}) {
  useLanguage();
  const [kind, setKind] = useState<Kind>("invoice");
  const [reference, setReference] = useState("");
  const [date, setDate] = useState("");
  const [amount, setAmount] = useState("");
  const [direction, setDirection] = useState<Direction | null>(null);
  const [note, setNote] = useState("");
  const [project, setProject] = useState("");
  const [errors, setErrors] = useState<string[]>([]);
  const projects = useQuery({
    queryKey: projectsKey(companyId, "list", "first-page"),
    queryFn: ({ signal }) =>
      listProjects(companyId, null, signal).then((r) => r.items),
    retry: false,
  });
  const reset = () => {
    setReference("");
    setDate("");
    setAmount("");
    setDirection(null);
    setNote("");
    setProject("");
  };
  const w = useLedgerWrite(companyId, reset);
  const dirty =
    reference !== "" ||
    date !== "" ||
    amount !== "" ||
    note !== "" ||
    project !== "" ||
    direction !== null;
  const locked = !!w.captured || w.busy;
  function review() {
    if (locked) return;
    const e: string[] = [];
    const p = parseListPrice(amount);
    const de = dateError(date, acc.opening_date, acc.today);
    if (p === null || p === 0)
      e.push(tr("اكتب مبلغًا موجبًا بالجنيه كما في المستند."));
    if (de) e.push(de);
    if (kind === "invoice" && !reference.trim())
      e.push(tr("رقم الفاتورة مطلوب."));
    if (reference.trim().length > 80) e.push(tr("المرجع حتى 80 حرفًا."));
    if (kind === "adjustment" && !direction)
      e.push(tr("اختر اتجاه التسوية صراحةً."));
    if (kind === "adjustment" && note.trim().length < 3)
      e.push(tr("سبب التسوية مطلوب."));
    if (note.trim().length > 500) e.push(tr("الملاحظة حتى 500 حرف."));
    setErrors(e);
    if (e.length || p === null) return;
    w.capture({
      op: "record",
      requestId: crypto.randomUUID(),
      expected: acc.version,
      kind,
      reference: reference.trim() || null,
      date,
      amount: p,
      direction: kind === "adjustment" ? direction : null,
      note: note.trim() || null,
      project: kind !== "adjustment" && project ? project : null,
    });
  }
  const c = w.captured?.op === "record" ? w.captured : null;
  const effect = (k: Kind, d: Direction | null) =>
    k === "invoice"
      ? tr("تزيد ما علينا")
      : k === "payment"
        ? tr("تُنقص ما علينا (قد تُنشئ رصيدًا لصالحنا)")
        : d === "credit"
          ? tr("تُنقص ما علينا")
          : tr("تزيد ما علينا");
  return (
    <section
      aria-label={tr("تسجيل حركة")}
      className="print:hidden space-y-4 border border-border p-4"
    >
      <RouteLeaveGuard
        dirty={dirty && !w.busy}
        pending={w.busy || w.attempted}
      />
      <h2 className="text-lg font-bold">{tr("تسجيل حركة")}</h2>
      <fieldset disabled={locked} className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="entry-kind">{tr("النوع")}</Label>
          <select
            id="entry-kind"
            className={sel}
            value={kind}
            onChange={(e) => setKind(e.target.value as Kind)}
          >
            <option value="invoice">{tr("فاتورة شراء")}</option>
            <option value="payment">{tr("دفعة مسددة بالفعل")}</option>
            <option value="adjustment">
              {tr("تسوية افتتاحية (تصحيح الرصيد الافتتاحي)")}
            </option>
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="entry-ref">
            {kind === "invoice" ? tr("رقم الفاتورة") : tr("المرجع (اختياري)")}
          </Label>
          <Input
            id="entry-ref"
            maxLength={80}
            value={reference}
            onChange={(e) => setReference(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="entry-date">{tr("تاريخ المستند")}</Label>
          <Input
            id="entry-date"
            type="date"
            dir="ltr"
            min={acc.opening_date ?? undefined}
            max={acc.today}
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="entry-amount">
            {kind === "invoice"
              ? tr("إجمالي الفاتورة (ج.م)")
              : tr("المبلغ (ج.م)")}
          </Label>
          <Input
            id="entry-amount"
            inputMode="decimal"
            dir="ltr"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
        {kind === "adjustment" ? (
          <div className="space-y-1 sm:col-span-2">
            <span className="text-sm font-medium">{tr("اتجاه التسوية")}</span>
            <div
              className="flex flex-wrap gap-4"
              role="radiogroup"
              aria-label={tr("اتجاه التسوية")}
            >
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="adj"
                  checked={direction === "owed"}
                  onChange={() => setDirection("owed")}
                />
                {tr("يزيد ما علينا")}
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="radio"
                  name="adj"
                  checked={direction === "credit"}
                  onChange={() => setDirection("credit")}
                />
                {tr("يُنقص ما علينا")}
              </label>
            </div>
          </div>
        ) : (
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="entry-project">{tr("مشروع (اختياري)")}</Label>
            <select
              id="entry-project"
              className={sel}
              value={project}
              onChange={(e) => setProject(e.target.value)}
              disabled={!projects.data}
            >
              <option value="">{tr("بدون مشروع")}</option>
              {projects.data?.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {projects.isError && (
              <p className="text-xs text-muted-foreground">
                {tr("تعذّر تحميل المشاريع؛ يمكن التسجيل بدون ربط.")}
              </p>
            )}
          </div>
        )}
        <div className="space-y-1 sm:col-span-2">
          <Label htmlFor="entry-note">
            {kind === "adjustment" ? tr("سبب التسوية") : tr("ملاحظة (اختياري)")}
          </Label>
          <Textarea
            id="entry-note"
            maxLength={500}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>
      </fieldset>
      <p className="text-xs text-muted-foreground">
        {tr(
          "المبلغ يُدخل يدويًا كما في المستند الفعلي؛ لا نحسب ضرائب ولا أسعارًا ولا نصنّفه كإيراد. الخادم يحدد إشارة الحركة.",
        )}
      </p>
      {errors.length > 0 && (
        <ul role="alert" className="list-disc ps-5 text-sm">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      {w.message && (
        <p role="alert" className="text-sm">
          {tr(w.message)}
        </p>
      )}
      {!c ? (
        <Button className="min-h-11" disabled={locked} onClick={review}>
          {tr("مراجعة الحركة")}
        </Button>
      ) : (
        <Confirm
          w={w}
          lines={[
            `${tr(KIND_LABELS[c.kind])}${c.reference ? ` ${c.reference}` : ""}: ${formatListPrice(c.amount)} — ${effect(c.kind, c.direction)}`,
            tr("تاريخ المستند: {0}", tr(c.date)),
            tr("إصدار الحساب المتوقع: {0}", tr(c.expected)),
            ...(c.note ? [tr("ملاحظة: {0}", c.note)] : []),
          ]}
        />
      )}
    </section>
  );
}

function Statement({
  companyId,
  companyName,
  acc,
  entries,
  stale,
  refresh,
  olderControls,
}: {
  companyId: string;
  companyName: string;
  acc: SupplierAccount;
  entries: LedgerEntry[];
  stale: boolean;
  refresh: () => unknown;
  olderControls: ReactNode;
}) {
  useLanguage();
  const [dates, setDates] = useState<StatementPeriod>({ from: "", to: "" });
  const [query, setQuery] = useState("");
  const [period, setPeriod] = useState<StatementPeriod | null>(null);
  const [dateFilterError, setDateFilterError] = useState(false);
  const [target, setTarget] = useState<LedgerEntry | null>(null);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState(false);
  const w = useLedgerWrite(companyId, () => {
    setTarget(null);
    setReason("");
  });
  const { token, isCurrent } = useFinanceIdentity();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState(false);
  const exportRequest = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      exportRequest.current?.abort();
      exportRequest.current = null;
    },
    [],
  );
  const c = w.captured?.op === "reverse" ? w.captured : null;
  const periodKey = supplierKey(
    companyId,
    "period",
    acc.version,
    period?.from ?? "",
    period?.to ?? "",
  );
  const periodQuery = useQuery({
    queryKey: periodKey,
    enabled: !!period && !stale,
    retry: false,
    queryFn: async ({ signal }) => {
      const snapshot = await readCompleteStatement(companyId, signal);
      if (!period || snapshot.account.version !== acc.version)
        throw new Error("Statement version changed");
      return entriesInPeriod(snapshot.entries, period);
    },
  });
  const periodRead = useFinanceRead(periodQuery, periodKey);
  const filtered = period && !periodQuery.isError ? periodRead.data : undefined;
  const visibleEntries = period ? (filtered ?? []) : entries;
  const matchesEntry = (e: LedgerEntry) =>
    matchesSearch(
      query,
      e.reference,
      e.note,
      e.document_date,
      String(e.ordinal),
      tr(KIND_LABELS[e.kind]),
    );
  const actionsDisabled = stale || (!!period && !filtered);

  function applyPeriod(next: StatementPeriod) {
    const { from, to } = next;
    const invalid =
      (!!from && !isIsoDate(from)) ||
      (!!to && !isIsoDate(to)) ||
      (!!from && !!to && from > to);
    setDateFilterError(invalid);
    if (invalid) return;
    setExportError(false);
    setDates(next);
    setPeriod(from || to ? next : null);
    if (periodQuery.isError && period?.from === from && period.to === to)
      void periodQuery.refetch();
  }

  function showCurrentMonth() {
    const from = `${acc.today.slice(0, 7)}-01`;
    const end = new Date(`${from}T00:00:00Z`);
    end.setUTCMonth(end.getUTCMonth() + 1, 0);
    applyPeriod({ from, to: end.toISOString().slice(0, 10) });
  }

  async function exportStatement() {
    if (!token || !isCurrent(token) || actionsDisabled || exportRequest.current)
      return;
    const controller = new AbortController();
    exportRequest.current = controller;
    const current = () => !controller.signal.aborted && isCurrent(token);
    const stop = token.access.subscribe(() => {
      if (!isCurrent(token)) controller.abort();
    });
    setExporting(true);
    setExportError(false);
    try {
      const snapshot = await readCompleteStatement(
        companyId,
        controller.signal,
      );
      if (!current()) return;
      if (period && snapshot.account.version !== acc.version) {
        setExportError(true);
        void refresh();
        return;
      }
      const exportedEntries = period
        ? entriesInPeriod(snapshot.entries, period)
        : snapshot.entries;
      const sheet = statementSheet(
        snapshot.account,
        exportedEntries,
        companyName,
        period ?? undefined,
      );
      const blob = await sheetToXlsxBlob(sheet, tr("كشف جوتن"));
      const title = tr("كشف حساب جوتن إصدار {0}", tr(snapshot.account.version));
      const range = period
        ? [period.from, period.to].filter(Boolean).join(" - ")
        : "";
      if (current())
        downloadBlob(blob, safeFilename(range ? `${title} ${range}` : title));
    } catch (error) {
      if (!current()) return;
      if (isAuthDenial(error)) {
        blockIdentity(token);
        void refresh();
      } else {
        setExportError(true);
      }
    } finally {
      stop();
      if (exportRequest.current === controller) {
        exportRequest.current = null;
        setExporting(false);
      }
    }
  }
  return (
    <section aria-label={tr("كشف الحساب")} className="space-y-3">
      <RouteLeaveGuard
        dirty={!!target && reason !== "" && !w.busy}
        pending={w.busy || w.attempted}
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">{tr("كشف الحساب")}</h2>
        <div className="print:hidden flex flex-wrap gap-2">
          <Button
            variant="outline"
            className="min-h-11"
            disabled={actionsDisabled}
            onClick={() => {
              if (!actionsDisabled && isCurrent(token)) window.print();
            }}
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            {tr("طباعة / حفظ PDF")}
          </Button>
          <Button
            variant="outline"
            className="min-h-11"
            disabled={exporting || actionsDisabled}
            onClick={() => void exportStatement()}
          >
            {exporting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
            )}
            {tr("تنزيل Excel")}
          </Button>
        </div>
      </div>
      <form
        className="print:hidden"
        onSubmit={(event) => {
          event.preventDefault();
          applyPeriod(dates);
        }}
      >
        <fieldset
          disabled={exporting || stale}
          className="flex min-w-0 flex-wrap items-end gap-2"
        >
          <div className="w-full sm:w-auto space-y-1">
            <Label htmlFor="statement-from">{tr("من تاريخ المستند")}</Label>
            <Input
              id="statement-from"
              type="date"
              dir="ltr"
              value={dates.from}
              onChange={(event) =>
                setDates({ ...dates, from: event.target.value })
              }
            />
          </div>
          <div className="w-full sm:w-auto space-y-1">
            <Label htmlFor="statement-to">{tr("إلى تاريخ المستند")}</Label>
            <Input
              id="statement-to"
              type="date"
              dir="ltr"
              value={dates.to}
              onChange={(event) =>
                setDates({ ...dates, to: event.target.value })
              }
            />
          </div>
          <Button type="submit" variant="outline" className="min-h-11">
            {tr("عرض الفترة")}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="min-h-11"
            onClick={showCurrentMonth}
          >
            {tr("هذا الشهر")}
          </Button>
          {period && (
            <Button
              type="button"
              variant="ghost"
              className="min-h-11"
              onClick={() => applyPeriod({ from: "", to: "" })}
            >
              {tr("كل التواريخ")}
            </Button>
          )}
        </fieldset>
        {dateFilterError && (
          <p role="alert" className="mt-2 text-sm">
            {tr("اختر تاريخين صحيحين بالترتيب.")}
          </p>
        )}
      </form>
      {period && (
        <div className="space-y-1 text-sm">
          <p className="font-medium">
            {tr(
              "الفترة حسب تاريخ المستند ({0} – {1})",
              period.from || tr("بلا حد"),
              period.to || tr("بلا حد"),
            )}
          </p>
          {filtered && (
            <p>
              {tr("حركات الفترة ({0})", tr(filtered.length))} ·{" "}
              {tr("الأرصدة المعروضة محسوبة على سجل الحساب الكامل.")}
            </p>
          )}
          {periodQuery.isPending && !stale && (
            <p role="status">{tr("جارٍ تحميل حركات الفترة…")}</p>
          )}
          {periodQuery.isError && !periodRead.denied && (
            <div role="alert" className="flex flex-wrap items-center gap-2">
              <span>{tr("تعذّر تحميل حركات الفترة.")}</span>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  void Promise.resolve(refresh()).then(() =>
                    periodQuery.refetch(),
                  );
                }}
              >
                {tr("إعادة المحاولة")}
              </Button>
            </div>
          )}
          {periodRead.denied && (
            <p role="alert">
              {tr(
                "لم تعد تملك صلاحية عرض حساب جوتن؛ أُخفيت القيم وجارٍ التحقق من الجلسة.",
              )}
            </p>
          )}
          {filtered?.length === 0 && (
            <p role="status">{tr("لا توجد حركات في الفترة المختارة.")}</p>
          )}
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        {tr(
          "الترتيب حسب رقم التسجيل وليس تاريخ المستند. موجب = يزيد ما علينا، سالب = يُنقصه. ",
        )}
        {!period && entries.length < acc.version
          ? tr("معروض {0} من {1} حركة.", tr(entries.length), tr(acc.version))
          : ""}
      </p>
      <ListSearch
        label="بحث في الحركات المعروضة"
        value={query}
        onChange={setQuery}
      />
      {query && !actionsDisabled && !visibleEntries.some(matchesEntry) && (
        <p role="status" className="print:hidden">
          {tr("لا توجد نتائج مطابقة.")}
        </p>
      )}
      {exportError && (
        <p role="alert" className="text-sm">
          {tr("تعذّر تحميل الكشف الكامل لإنشاء ملف Excel؛ حاول مرة أخرى.")}
        </p>
      )}
      {w.message && (
        <p role="alert" className="text-sm">
          {tr(w.message)}
        </p>
      )}
      <div className="report-table-wrap overflow-x-auto">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">{tr("حركات حساب جوتن")}</caption>
          <thead className="max-sm:hidden">
            <tr className="border-b border-border text-xs text-muted-foreground">
              <th className="p-2 text-start">{tr("رقم")}</th>
              <th className="p-2 text-start">{tr("النوع")}</th>
              <th className="p-2 text-start">{tr("المرجع")}</th>
              <th className="p-2 text-start">{tr("تاريخ المستند")}</th>
              <th className="p-2 text-start">{tr("الحركة")}</th>
              <th className="p-2 text-start">{tr("الرصيد بعدها")}</th>
              <th className="p-2 print:hidden">
                <span className="sr-only">{tr("إجراءات")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {visibleEntries.map((e) => (
              <tr
                id={e.id}
                key={e.id}
                className={
                  matchesEntry(e)
                    ? "border-b border-border align-top max-sm:grid max-sm:grid-cols-2 max-sm:gap-x-3 max-sm:py-2"
                    : "hidden print:table-row"
                }
              >
                <td className="p-2 max-sm:col-span-2">
                  <span className="font-semibold">
                    #{e.ordinal} · {tr(KIND_LABELS[e.kind])}
                  </span>
                  {e.reversed_by && (
                    <span className="ms-2 text-xs text-muted-foreground">
                      {tr("(معكوسة)")}
                    </span>
                  )}
                  {e.note && (
                    <span className="block text-xs text-muted-foreground break-words">
                      <bdi>{e.note}</bdi>
                    </span>
                  )}
                </td>
                <td className="p-2 max-sm:hidden">{tr(KIND_LABELS[e.kind])}</td>
                <td className="p-2 break-words">
                  <bdi>{e.reference ?? "—"}</bdi>
                </td>
                <td className="p-2" dir="ltr">
                  {e.document_date}
                </td>
                <td className="p-2 font-semibold">
                  <span className="sm:hidden text-xs font-normal text-muted-foreground">
                    {tr("الحركة: ")}
                  </span>
                  <bdi dir="ltr">{signed(e.delta_piastres)}</bdi>
                </td>
                <td className="p-2">
                  <span className="sm:hidden text-xs text-muted-foreground">
                    {tr("الرصيد: ")}
                  </span>
                  <bdi dir="ltr">{signed(e.balance_after_piastres)}</bdi>
                </td>
                <td className="p-2 print:hidden">
                  {e.kind !== "opening" &&
                    e.kind !== "reversal" &&
                    !e.reversed_by && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="min-h-10"
                        aria-label={tr("عكس الحركة رقم {0}", tr(e.ordinal))}
                        disabled={!!w.captured || w.busy}
                        onClick={() => {
                          setTarget(e);
                          setReason("");
                          setReasonError(false);
                        }}
                      >
                        <Undo2 className="h-4 w-4" aria-hidden="true" />
                        {tr("عكس")}
                      </Button>
                    )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!period && olderControls}
      {target && (
        <div
          role="region"
          aria-label={tr("عكس حركة")}
          className="print:hidden space-y-2 border border-border p-3"
        >
          <p className="text-sm font-semibold">
            {tr("عكس الحركة رقم ")}
            {target.ordinal} ({tr(KIND_LABELS[target.kind])}
            {tr(") بالكامل: ")}
            <bdi dir="ltr">{signed(-target.delta_piastres)}</bdi>
          </p>
          <p className="text-xs text-muted-foreground">
            {tr(
              "تُضاف حركة عكس جديدة بتاريخ اليوم؛ الحركة الأصلية تبقى كما هي. للتصحيح سجّل الحركة الصحيحة بعدها كحركة جديدة.",
            )}
          </p>
          <Label htmlFor="reverse-reason">{tr("سبب العكس")}</Label>
          <Textarea
            id="reverse-reason"
            maxLength={500}
            value={reason}
            disabled={!!c || w.busy}
            onChange={(ev) => setReason(ev.target.value)}
          />
          {reasonError && (
            <p role="alert" className="text-sm">
              {tr("اكتب سببًا من 3 أحرف على الأقل.")}
            </p>
          )}
          {!c ? (
            <div className="flex flex-wrap gap-2">
              <Button
                className="min-h-11"
                disabled={w.busy}
                onClick={() => {
                  if (w.busy) return;
                  const r = reason.trim();
                  if (r.length < 3 || r.length > 500) {
                    setReasonError(true);
                    return;
                  }
                  w.capture({
                    op: "reverse",
                    requestId: crypto.randomUUID(),
                    expected: acc.version,
                    entry: target.id,
                    reason: r,
                  });
                }}
              >
                {tr("مراجعة العكس")}
              </Button>
              <Button
                variant="outline"
                className="min-h-11"
                disabled={w.busy}
                onClick={() => {
                  setTarget(null);
                  setReason("");
                }}
              >
                {tr("إلغاء")}
              </Button>
            </div>
          ) : (
            <Confirm
              w={w}
              lines={[
                tr("عكس الحركة رقم {0}", tr(target.ordinal)),
                tr("السبب: {0}", tr(c.reason)),
                tr("إصدار الحساب المتوقع: {0}", tr(c.expected)),
              ]}
            />
          )}
        </div>
      )}
    </section>
  );
}
