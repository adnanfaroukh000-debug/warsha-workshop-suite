import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { FileUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RouteLeaveGuard } from "@/components/app/unsaved-guard";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { externalSupabase } from "@/integrations/external/client";
import { useSession } from "@/lib/session";
import {
  parseImportMoney,
  PDF_LIMITS,
  type Extraction,
} from "@/lib/pdf-import/schema";
import {
  commitPdfImport,
  readPdfCatalog,
  pdfCatalogKey,
  type ImportRow,
  type ImportReceipt,
} from "@/lib/pdf-import/catalog";
import { listPriceOverrides } from "@/lib/price-list-api";
import { listPieceRecipes, costingKey } from "@/lib/piece-cost-api";
import { priceListKey } from "@/lib/price-list-prices";
import { notificationKey } from "@/lib/price-notification-key";
import { formatListPrice } from "@/lib/price-list";
import { translate as tr, useLanguage, currentLanguage } from "@/lib/language";

type Row = {
  name: string;
  cost: string;
  selling: string;
  page: number;
  warnings: string[];
  target: string;
  corrected: boolean;
  included: boolean;
};
type Review = {
  rows: ImportRow[];
  previous: { cost: number | null; selling: number | null }[];
  signature: string;
  requestId: string;
};
const DEFINITIVE = new Set([
  "CONFLICT",
  "INVALID_INPUT",
  "FORBIDDEN",
  "NOT_AUTHENTICATED",
  "STALE",
]);
export function PdfImporter({ companyId }: { companyId: string }) {
  const { user, effectiveRole, status } = useSession();
  if (
    status !== "ready" ||
    !user ||
    !["owner", "accountant"].includes(effectiveRole ?? "")
  )
    return null;
  return (
    <Importer
      key={`${companyId}:${user.id}:${effectiveRole}`}
      company={companyId}
      role={effectiveRole ?? ""}
    />
  );
}
function Importer({ company, role }: { company: string; role: string }) {
  useLanguage();
  const client = useQueryClient();
  const [open, setOpen] = useState(false),
    [file, setFile] = useState<File | null>(null),
    [rows, setRows] = useState<Row[]>([]),
    [hash, setHash] = useState(""),
    [filename, setFilename] = useState(""),
    [warning, setWarning] = useState(""),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState(""),
    [confirm, setConfirm] = useState(false),
    [committed, setCommitted] = useState(false),
    [conflict, setConflict] = useState(false),
    [frozen, setFrozen] = useState<Review | null>(null),
    [receipt, setReceipt] = useState<ImportReceipt | null>(null),
    [attempted, setAttempted] = useState(false);
  const mounted = useRef(true),
    flight = useRef(false),
    abort = useRef<AbortController | null>(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      abort.current?.abort();
    };
  }, []);
  const catalog = useQuery({
    queryKey: pdfCatalogKey(company),
    queryFn: ({ signal }) => readPdfCatalog(company, signal),
    enabled: open,
    retry: false,
  });
  const prices = useQuery({
    queryKey: priceListKey(company),
    queryFn: ({ signal }) => listPriceOverrides(company, signal),
    enabled: open,
    retry: false,
  });
  const recipes = useQuery({
    queryKey: costingKey(company, "recipes"),
    queryFn: ({ signal }) => listPieceRecipes(company, signal),
    enabled: open,
    retry: false,
  });
  const unresolved = attempted && !committed;
  function reset() {
    abort.current?.abort();
    setFile(null);
    setRows([]);
    setHash("");
    setMessage("");
    setWarning("");
    setConfirm(false);
    setCommitted(false);
    setConflict(false);
    setFrozen(null);
    setReceipt(null);
    setAttempted(false);
  }
  async function analyze() {
    if (!file || flight.current) return;
    flight.current = true;
    setBusy(true);
    setMessage("");
    setRows([]);
    abort.current = new AbortController();
    try {
      const session = await externalSupabase.auth.getSession();
      if (!session.data.session) throw new Error(tr("سجل الدخول أولاً"));
      const res = await fetch("/api/pdf-analysis", {
        method: "POST",
        headers: {
          "Content-Type": "application/pdf",
          Authorization: `Bearer ${session.data.session.access_token}`,
          "x-warsha-company": company,
          "x-analysis-request": crypto.randomUUID(),
          "x-pdf-filename": encodeURIComponent(file.name),
        },
        body: file,
        signal: abort.current.signal,
      });
      if (!res.ok) {
        const e = await res.json();
        if (res.status === 401 || res.status === 403) {
          reset();
          void client.cancelQueries();
          client.clear();
        }
        throw new Error(e.message ?? "تعذّر التحليل");
      }
      const reader = res.body?.getReader();
      if (!reader) throw new Error(tr("تعذّر قراءة التحليل"));
      let buffer = "";
      const decoder = new TextDecoder();
      while (true) {
        const v = await reader.read();
        if (v.done) break;
        buffer += decoder.decode(v.value, { stream: true });
        let newline = buffer.indexOf("\n");
        while (newline >= 0) {
          const event = JSON.parse(buffer.slice(0, newline));
          buffer = buffer.slice(newline + 1);
          if (!mounted.current) return;
          if (event.type === "error") {
            if (event.status === 401 || event.status === 403) {
              reset();
              void client.cancelQueries();
              client.clear();
            }
            throw new Error(event.message);
          }
          if (event.type === "status") setMessage(event.message);
          if (event.type === "result") {
            const e = event.extraction as Extraction;
            setRows(
              e.rows.map((r) => ({
                name: r.name,
                cost: r.cost ?? "",
                selling: r.selling ?? "",
                page: r.page,
                warnings: r.warnings,
                target: "",
                corrected: false,
                included: true,
              })),
            );
            setWarning(
              [
                ...e.warnings,
                ...(!e.headers_clear
                  ? [tr("عناوين الأعمدة غير مؤكدة؛ صحح كل صف قبل الحفظ.")]
                  : []),
                ...(e.currency !== "EGP"
                  ? [
                      tr(
                        "العملة غير مؤكدة؛ أكد أن جميع المبالغ بالجنيه المصري.",
                      ),
                    ]
                  : []),
              ].join(" · "),
            );
            setHash(event.hash);
            setFilename(event.filename);
            setMessage(tr("اكتمل التحليل؛ راجع القيم والقطع ثم أكد الحفظ."));
          }
          newline = buffer.indexOf("\n");
        }
      }
    } catch (e) {
      if (mounted.current)
        setMessage(
          e instanceof Error && e.name !== "AbortError"
            ? e.message
            : tr("أُلغي التحليل؛ لم تُحفظ أسعار."),
        );
    } finally {
      flight.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  const available =
    catalog.isSuccess &&
    prices.isSuccess &&
    recipes.isSuccess &&
    !catalog.isFetching &&
    !prices.isFetching &&
    !recipes.isFetching;
  const included = rows.filter((r) => r.included);
  const targets = included
    .filter((r) => r.target !== "new")
    .map((r) => r.target);
  const names = included
    .filter((r) => r.target === "new")
    .map((r) => r.name.trim().toLowerCase());
  const valid =
    available &&
    included.length > 0 &&
    included.every(
      (r) =>
        r.target &&
        r.name.trim() &&
        r.name.length <= 120 &&
        parseImportMoney(r.cost) !== null &&
        parseImportMoney(r.selling) !== null &&
        ((!warning && !r.warnings.length) || r.corrected),
    ) &&
    new Set(targets).size === targets.length &&
    new Set(names).size === names.length &&
    !names.some((n) =>
      catalog.data?.pieces.some((p) => p.name.trim().toLowerCase() === n),
    );
  function payload(): ImportRow[] {
    return included.map((r) => {
      const key = r.target === "new" ? null : Number(r.target);
      return {
        item_key: key,
        name: key
          ? (catalog.data?.pieces.find((p) => p.key === key)?.name ?? r.name)
          : r.name.trim(),
        cost_piastres: parseImportMoney(r.cost) ?? -1,
        selling_piastres: parseImportMoney(r.selling) ?? -1,
        cost_version:
          catalog.data?.declared.find((d) => d.item_key === key)?.version ?? 0,
        selling_version:
          prices.data?.find((p) => p.item_key === key)?.version ?? 0,
        page: r.page,
      };
    });
  }
  const signature = JSON.stringify({
    pieces: catalog.data?.pieces.map((p) => [p.key, p.name]),
    declared: catalog.data?.declared.map((d) => [
      d.item_key,
      d.version,
      d.cost_piastres,
    ]),
    prices: prices.data?.map((p) => [p.item_key, p.version, p.price_piastres]),
  });
  useEffect(() => {
    if (
      confirm &&
      frozen &&
      !attempted &&
      !flight.current &&
      frozen.signature !== signature
    ) {
      setConfirm(false);
      setFrozen(null);
      setConflict(true);
      setMessage(
        tr("تغيرت القيم السابقة؛ حدّث المراجعة وأكد الأهداف من جديد."),
      );
    }
  }, [signature, confirm, frozen, attempted]);
  function enterConfirmation() {
    if ((!valid && !attempted) || conflict) return;
    if (frozen) {
      setConfirm(true);
      return;
    }
    const captured = payload();
    const id = crypto.randomUUID();
    setFrozen({
      rows: captured,
      previous: captured.map((r) => ({
        cost:
          catalog.data?.declared.find((d) => d.item_key === r.item_key)
            ?.cost_piastres ?? null,
        selling:
          prices.data?.find((p) => p.item_key === r.item_key)?.price_piastres ??
          null,
      })),
      signature,
      requestId: id,
    });
    setConfirm(true);
  }
  async function refresh() {
    const results = await Promise.all([
      catalog.refetch(),
      prices.refetch(),
      recipes.refetch(),
    ]);
    if (!mounted.current) return;
    setConfirm(false);
    if (results.some((r) => r.isError)) {
      setMessage(
        committed
          ? tr("تم الحفظ؛ تعذّر قراءة التحديث. حدّث السجل دون تكرار الحفظ.")
          : tr("تعذّر تحديث القيم؛ احتفظنا بالمراجعة."),
      );
      return;
    }
    if (attempted && !committed) {
      setMessage(
        tr(
          "نتيجة محاولة الحفظ السابقة غير مؤكدة؛ أبقينا الطلب نفسه والصفوف كما هي. أعد المحاولة لإرسال الطلب نفسه تمامًا.",
        ),
      );
      return;
    }
    setConflict(false);
    if (!committed) {
      setFrozen(null);
      setAttempted(false);
      setMessage(tr("تم تحديث القيم السابقة؛ راجعها وأكد من جديد."));
    } else
      setMessage(
        receipt?.rows.every(
          (row) =>
            results[0].data?.declared.some(
              (d) =>
                d.item_key === row.item_key &&
                d.cost_piastres === row.cost_piastres,
            ) &&
            results[1].data?.some(
              (p) =>
                p.item_key === row.item_key &&
                p.price_piastres === row.selling_piastres,
            ),
        )
          ? tr("تم الحفظ وتأكيد القراءة من دليل الشركة.")
          : tr(
              "تم الحفظ؛ القيم الحالية تختلف عن الإيصال أو لم تظهر بعد. راجع السجل دون تكرار الحفظ.",
            ),
      );
  }
  async function save() {
    if (
      (!valid && !attempted) ||
      !confirm ||
      !frozen ||
      flight.current ||
      committed ||
      conflict
    )
      return;
    if (!attempted && frozen.signature !== signature) {
      setConfirm(false);
      setConflict(true);
      setFrozen(null);
      setMessage(
        tr("تغيرت القيم السابقة؛ حدّث المراجعة وأكد الأهداف من جديد."),
      );
      return;
    }
    flight.current = true;
    setBusy(true);
    setMessage("");
    try {
      setAttempted(true);
      const submitted = frozen.rows;
      const saved = await commitPdfImport(
        company,
        frozen.requestId,
        hash,
        filename,
        submitted,
      );
      setReceipt(saved);
      if (!mounted.current) return;
      setCommitted(true);
      setConfirm(false);
      setMessage(tr("تم حفظ الدفعة؛ جارٍ تأكيد القراءة…"));
      void client.invalidateQueries({ queryKey: notificationKey(company) });
      void client.invalidateQueries({
        queryKey: costingKey(company, "events"),
      });
      const reads = await Promise.all([catalog.refetch(), prices.refetch()]);
      const matched =
        !reads.some((r) => r.isError) &&
        saved.rows.every(
          (row) =>
            reads[0].data?.declared.some(
              (d) =>
                d.item_key === row.item_key &&
                d.cost_piastres === row.cost_piastres,
            ) &&
            reads[1].data?.some(
              (p) =>
                p.item_key === row.item_key &&
                p.price_piastres === row.selling_piastres,
            ),
        );
      if (mounted.current)
        setMessage(
          !matched
            ? tr("تم الحفظ؛ تعذّر قراءة التحديث. حدّث السجل دون تكرار الحفظ.")
            : tr("تم الحفظ وتأكيد القراءة من دليل الشركة."),
        );
    } catch (e) {
      if (mounted.current) {
        setConfirm(false);
        const code = e instanceof Error && "code" in e ? String(e.code) : "";
        // Only a definitive server rejection resolves the attempt and permits an explicit rebase; transport/receipt errors keep the exact request.
        if (DEFINITIVE.has(code)) {
          setAttempted(false);
          setFrozen(null);
          setConflict(code === "CONFLICT");
          setMessage(
            tr(
              "{0} — رفض الخادم الطلب ولم يُحفظ شيء. حدّث القيم وراجع من جديد.",
              tr(e instanceof Error ? e.message : ""),
            ),
          );
        } else
          setMessage(
            tr(
              "لم نتأكد من نتيجة الحفظ؛ أعد المحاولة لإرسال الطلب نفسه تمامًا دون تغيير الصفوف.",
            ),
          );
      }
    } finally {
      flight.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  return (
    <>
      <RouteLeaveGuard
        dirty={rows.length > 0 && !committed}
        pending={busy || unresolved}
      />
      <Button variant="outline" onClick={() => setOpen(true)}>
        <FileUp className="h-4 w-4" />
        {tr("استيراد PDF بالذكاء الاصطناعي")}
      </Button>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (busy) return;
          setOpen(v);
          if (!v && !unresolved) reset();
        }}
      >
        <DialogContent
          dir={currentLanguage() === "ar" ? "rtl" : "ltr"}
          className="max-h-[90dvh] max-w-5xl overflow-y-auto"
        >
          <DialogHeader>
            <DialogTitle>{tr("مراجعة أسعار وتكلفة PDF")}</DialogTitle>
            <DialogDescription>
              {tr(
                "يُرسل محتوى الملف إلى OpenAI لاستخراجه؛ التطبيق لا يخزّن PDF الأصلي. لا تتغير بيانات الشركة إلا بعد تأكيدك. التكلفة المستوردة مستقلة عن تفاصيل التصنيع.",
              )}
            </DialogDescription>
          </DialogHeader>
          <label className="space-y-2">
            <span>{tr("PDF — حتى 8 ميجابايت و20 صفحة")}</span>
            <Input
              type="file"
              accept="application/pdf,.pdf"
              disabled={busy || committed || attempted}
              onChange={(e) => {
                reset();
                const f = e.target.files?.[0];
                if (
                  f &&
                  f.size <= PDF_LIMITS.bytes &&
                  f.type === "application/pdf"
                )
                  setFile(f);
                else setMessage(tr("اختر PDF لا يتجاوز 8 ميجابايت."));
              }}
            />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={!file || busy || committed || frozen !== null}
              onClick={() => void analyze()}
            >
              {tr("تحليل بالذكاء الاصطناعي")}
            </Button>
            <Button
              variant="outline"
              disabled={!busy}
              onClick={() => abort.current?.abort()}
            >
              {tr("إيقاف التحليل")}
            </Button>
            {role === "owner" && (
              <Button
                variant="ghost"
                disabled={busy}
                onClick={async () => {
                  const r = await externalSupabase.rpc("resume_pdf_analysis", {
                    _company: company,
                  });
                  if (mounted.current)
                    setMessage(
                      r.error
                        ? tr("تعذّر إعادة تفعيل التحليل.")
                        : tr(
                            "أُعيد تفعيل التحليل؛ ابدأ طلباً جديداً بعد مراجعة إعدادات AI.",
                          ),
                    );
                }}
              >
                {tr("إعادة تفعيل AI بعد مراجعة الإعدادات")}
              </Button>
            )}
          </div>
          {message && (
            <p role="status" className="break-words text-sm">
              {tr(message)}
            </p>
          )}
          {warning && (
            <p role="alert" className="text-sm text-brass">
              {warning}
            </p>
          )}
          {(catalog.isError || prices.isError || recipes.isError) && (
            <p role="alert">
              {tr(
                "تعذّر تجهيز الاستيراد؛ حاول تحديث البيانات أو المحاولة لاحقًا.",
              )}
            </p>
          )}
          {!!rows.length && (
            <>
              <div className="overflow-x-auto border border-border">
                <table className="w-full md:min-w-[760px] text-sm text-start [&_td]:p-2 [&_th]:p-2 [&_tr]:max-md:grid [&_tr]:max-md:grid-cols-1 [&_td]:max-md:min-w-0 [&_thead]:max-md:hidden">
                  <thead>
                    <tr>
                      {[
                        tr("اسم القطعة / الهدف"),
                        tr("تكلفة قبل الربح ج.م"),
                        tr("بيع بعد الربح ج.م"),
                        tr("الصفحة والتحذيرات"),
                      ].map((t) => (
                        <th key={t}>{t}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => {
                      const previous = prices.data?.find(
                          (p) => p.item_key === Number(r.target),
                        ),
                        declared = catalog.data?.declared.find(
                          (p) => p.item_key === Number(r.target),
                        ),
                        recipe = recipes.data?.find(
                          (p) => p.item_key === Number(r.target),
                        );
                      const change = (patch: Partial<Row>) => {
                        setConfirm(false);
                        setFrozen(null);
                        setRows((old) =>
                          old.map((x, j) => (i === j ? { ...x, ...patch } : x)),
                        );
                      };
                      return (
                        <tr key={i} className="border-t border-border">
                          <td>
                            <label className="mb-2 flex gap-2">
                              <input
                                type="checkbox"
                                aria-label={tr(
                                  "تضمين الصف {0} في الاستيراد",
                                  tr(i + 1),
                                )}
                                checked={r.included}
                                disabled={busy || committed || attempted}
                                onChange={(e) =>
                                  change({ included: e.target.checked })
                                }
                              />
                              {tr("تضمين في الاستيراد — دون حذف")}
                            </label>
                            <Input
                              aria-label={tr("اسم الصف {0}", tr(i + 1))}
                              value={r.name}
                              disabled={busy || committed || attempted}
                              onChange={(e) => change({ name: e.target.value })}
                            />
                            <select
                              aria-label={tr(
                                "القطعة المستهدفة للصف {0}",
                                tr(i + 1),
                              )}
                              value={r.target}
                              disabled={busy || committed || attempted}
                              className="mt-2 w-full border border-input bg-background p-2"
                              onChange={(e) =>
                                change({ target: e.target.value })
                              }
                            >
                              <option value="">{tr("حدد القطعة")}</option>
                              <option value="new">{tr("قطعة جديدة")}</option>
                              {catalog.data?.pieces.map((p) => (
                                <option key={p.key} value={p.key}>
                                  {p.name}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td>
                            <span className="block md:hidden text-xs">
                              {tr("تكلفة قبل الربح ج.م")}
                            </span>
                            <Input
                              dir="ltr"
                              placeholder={tr("تكلفة قبل الربح")}
                              aria-label={tr("تكلفة الصف {0}", tr(i + 1))}
                              value={r.cost}
                              disabled={busy || committed || attempted}
                              onChange={(e) => change({ cost: e.target.value })}
                            />
                            <p className="mt-1 text-xs">
                              {tr("تكلفة مستوردة سابقة: ")}
                              {declared
                                ? formatListPrice(declared.cost_piastres)
                                : tr("غير موجودة")}
                            </p>
                            <p className="text-xs">
                              {tr("محسوبة من التفاصيل: ")}
                              {recipe
                                ? formatListPrice(recipe.current_total_piastres)
                                : tr("لم تُحسب بعد")}
                            </p>
                            {recipe && parseImportMoney(r.cost) !== null && (
                              <p className="text-xs">
                                {tr("فرق المصدرين: ")}
                                {formatListPrice(
                                  Math.abs(
                                    recipe.current_total_piastres -
                                      (parseImportMoney(r.cost) ?? 0),
                                  ),
                                )}
                              </p>
                            )}
                          </td>
                          <td>
                            <span className="block md:hidden text-xs">
                              {tr("بيع بعد الربح ج.م")}
                            </span>
                            <Input
                              dir="ltr"
                              placeholder={tr("بيع بعد الربح")}
                              aria-label={tr("بيع الصف {0}", tr(i + 1))}
                              value={r.selling}
                              disabled={busy || committed || attempted}
                              onChange={(e) =>
                                change({ selling: e.target.value })
                              }
                            />
                            <p className="mt-1 text-xs">
                              {tr("السابق: ")}
                              {previous
                                ? formatListPrice(previous.price_piastres)
                                : tr("غير موجود")}
                            </p>
                          </td>
                          <td>
                            <span>
                              {tr("صفحة ")}
                              {r.page}
                            </span>
                            <p className="text-xs">{r.warnings.join(" · ")}</p>
                            {(warning || r.warnings.length > 0) && (
                              <label className="mt-2 flex gap-2 text-xs">
                                <input
                                  type="checkbox"
                                  checked={r.corrected}
                                  disabled={busy || committed || attempted}
                                  onChange={(e) =>
                                    change({ corrected: e.target.checked })
                                  }
                                />
                                {tr("صححت الالتباس وأؤكد الأعمدة والعملة EGP")}
                              </label>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-xs text-muted-foreground">
                {tr(
                  "المبلغ المفقود ليس صفراً. الصفوف المضمّنة فقط تُحفظ معاً؛ تكرار الهدف أو اسم قطعة جديدة يمنع الحفظ.",
                )}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => void refresh()}
                >
                  {tr("تحديث القيم السابقة / تأكيد القراءة")}
                </Button>
                <Button
                  disabled={
                    (!valid && !attempted) || busy || committed || conflict
                  }
                  onClick={enterConfirmation}
                >
                  {tr("مراجعة التأكيد")}
                </Button>
              </div>
              {confirm && (
                <div className="border-t border-border pt-4">
                  <h3 className="font-bold">
                    {tr("تأكيد حفظ ")}
                    {frozen?.rows.length ?? 0}
                    {tr(" قطعة محددة")}
                  </h3>
                  <ul className="my-3 space-y-2 text-sm">
                    {frozen?.rows.map((r, i) => (
                      <li key={i}>
                        {r.name}
                        {tr(" — تكلفة مستوردة: ")}
                        {frozen.previous[i]?.cost == null
                          ? tr("غير موجودة")
                          : formatListPrice(frozen.previous[i]?.cost ?? 0)}{" "}
                        ← {formatListPrice(r.cost_piastres)}
                        {tr("، بيع: ")}
                        {frozen.previous[i]?.selling == null
                          ? tr("غير موجود")
                          : formatListPrice(
                              frozen.previous[i]?.selling ?? 0,
                            )}{" "}
                        ← {formatListPrice(r.selling_piastres)}
                      </li>
                    ))}
                  </ul>
                  <p className="mb-3 text-sm">
                    {tr(
                      "لن تتغير أي وصفة تصنيع محفوظة. الحفظ ينشئ إيصالاً بتاريخ الاستيراد الفعلي.",
                    )}
                  </p>
                  <Button
                    disabled={busy || (!valid && !attempted)}
                    onClick={() => void save()}
                  >
                    {tr("تأكيد وحفظ الدفعة")}
                  </Button>
                  <Button
                    variant="ghost"
                    disabled={busy}
                    onClick={() => setConfirm(false)}
                  >
                    {tr("إلغاء التأكيد")}
                  </Button>
                </div>
              )}
            </>
          )}
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setOpen(false);
              if (!unresolved) reset();
            }}
          >
            {unresolved
              ? tr("إخفاء — تبقى محاولة الحفظ غير المؤكدة محفوظة لإعادتها")
              : tr("إغلاق دون حفظ جديد")}
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
