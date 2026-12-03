import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileSpreadsheet, Loader2, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { COST_UNIT_LABELS, EXPENSE_LABELS } from "@/lib/costing";
import { formatDateTime } from "@/lib/format";
import { externalSupabase } from "@/integrations/external/client";
import { safeError } from "@/lib/safe-errors";
import { getProjectRevision, projectsKey } from "@/lib/projects/api";
import {
  parsePieceReport,
  supplierLabel,
  type RecipeEvidence,
} from "@/lib/projects/model";
import {
  downloadBlob,
  pieceSheet,
  projectSheet,
  safeFilename,
  sheetToXlsxBlob,
} from "@/lib/projects/report-sheets";
import type { SheetData } from "write-excel-file/universal";
import {
  useFinanceIdentity,
  useFinanceRead,
  isAuthDenial,
  blockIdentity,
} from "@/lib/projects/identity";
import type { UseQueryResult } from "@tanstack/react-query";
import { formatOptionalListPrice as money } from "@/lib/price-list";
import { ResolvedLines, TotalsBlock } from "./resolved-lines";
import { translate as tr, useLanguage } from "@/lib/language";

/** Exports always re-read with the current authorization first; a stale (last-good) view cannot print or export. */
function ReportActions<T>({
  q,
  build,
  filename,
  stale,
}: {
  q: UseQueryResult<T, Error>;
  build: (d: T) => SheetData;
  filename: string;
  stale: boolean;
}) {
  useLanguage();
  const { token, isCurrent } = useFinanceIdentity();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  return (
    <div className="print:hidden space-y-2">
      <div className="flex flex-wrap gap-2">
        <Button
          className="min-h-11"
          disabled={stale}
          onClick={() => {
            if (!stale && isCurrent(token)) window.print();
          }}
        >
          <Printer className="h-4 w-4" aria-hidden="true" />
          {tr("طباعة / حفظ PDF")}
        </Button>
        <Button
          variant="outline"
          className="min-h-11"
          disabled={busy || stale}
          onClick={async () => {
            const t = token;
            setBusy(true);
            setErr(null);
            try {
              const fresh = await q.refetch();
              if (fresh.isError && isAuthDenial(fresh.error)) {
                blockIdentity(t);
                return;
              }
              if (fresh.isError || fresh.data === undefined || !isCurrent(t)) {
                if (alive.current)
                  setErr(tr("تعذّر التحقق من البيانات الآن؛ لم يُنشأ الملف."));
                return;
              }
              const blob = await sheetToXlsxBlob(
                build(fresh.data),
                tr("تقرير"),
              );
              if (alive.current && isCurrent(t))
                downloadBlob(blob, safeFilename(filename));
            } catch {
              if (alive.current)
                setErr(tr("تعذّر إنشاء ملف Excel؛ حاول مرة أخرى."));
            } finally {
              if (alive.current) setBusy(false);
            }
          }}
        >
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
          )}
          {tr("تنزيل Excel")}
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">
        {tr(
          "الطباعة تفتح نافذة المتصفح؛ اختر «حفظ كـ PDF» لحفظ نسخة نصية قابلة للتحديد. الملفات تُنشأ على جهازك ولا تُرفع.",
        )}
      </p>
      {err && (
        <p role="alert" className="text-sm">
          {err}
        </p>
      )}
    </div>
  );
}

function RecipeDetail({ r, label }: { r: RecipeEvidence; label: string }) {
  useLanguage();
  return (
    <div className="report-block space-y-2">
      <p className="text-sm font-semibold">{tr(label)}</p>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b border-border text-xs text-muted-foreground">
            <th className="p-1.5 text-start">{tr("الخامة")}</th>
            <th className="p-1.5 text-start">{tr("الكمية")}</th>
            <th className="p-1.5 text-start">{tr("سعر الوحدة")}</th>
            <th className="p-1.5 text-start">{tr("إصدار")}</th>
          </tr>
        </thead>
        <tbody>
          {r.lines.map((l) => (
            <tr key={l.material_id} className="border-b border-border">
              <td className="p-1.5">
                <bdi>{l.material_name}</bdi>
              </td>
              <td className="p-1.5">
                {l.quantity_micros / 1_000_000} {tr(COST_UNIT_LABELS[l.unit])}
              </td>
              <td className="p-1.5">
                <bdi>{money(l.price_piastres)}</bdi>
              </td>
              <td className="p-1.5">{l.material_version}</td>
            </tr>
          ))}
          {Object.entries(EXPENSE_LABELS).map(([k, lab]) => (
            <tr key={k} className="border-b border-border">
              <td className="p-1.5" colSpan={2}>
                {lab}
              </td>
              <td className="p-1.5" colSpan={2}>
                <bdi>{money(r.expenses[k as keyof typeof EXPENSE_LABELS])}</bdi>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const Denied = () => (
  <p role="alert" className="border border-border p-4 text-sm">
    {tr(
      "لم تعد تملك صلاحية عرض هذا التقرير؛ أُخفيت القيم وجارٍ التحقق من الجلسة.",
    )}
  </p>
);
const StaleNote = ({ at, retry }: { at: number; retry: () => unknown }) => (
  <div
    role="alert"
    className="print:hidden flex flex-wrap items-center gap-3 border border-border p-3 text-sm"
  >
    <span>
      {tr("تعذّر تحديث التقرير؛ المعروض آخر قراءة ناجحة ")}
      {formatDateTime(new Date(at).toISOString())}
      {tr(". الطباعة والتصدير معطّلان حتى تنجح القراءة.")}
    </span>
    <Button size="sm" variant="outline" onClick={() => void retry()}>
      {tr("إعادة المحاولة")}
    </Button>
  </div>
);
const Status = ({
  q,
}: {
  q: {
    isPending: boolean;
    isError: boolean;
    error: Error | null;
    refetch: () => unknown;
  };
}) =>
  q.isPending ? (
    <p role="status">{tr("جارٍ تحميل التقرير…")}</p>
  ) : q.isError ? (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 border border-border p-4 text-sm"
    >
      <span>{q.error?.message}</span>
      <Button size="sm" variant="outline" onClick={() => void q.refetch()}>
        {tr("إعادة المحاولة")}
      </Button>
    </div>
  ) : null;

export function ProjectReport({
  companyId,
  companyName,
  projectId,
  version,
}: {
  companyId: string;
  companyName: string;
  projectId: string;
  version: number | null;
}) {
  useLanguage();
  const q = useQuery({
    queryKey: projectsKey(companyId, "revision", projectId, version ?? "head"),
    queryFn: ({ signal }) =>
      getProjectRevision(companyId, projectId, version, signal),
  });
  const gate = useFinanceRead(
    q,
    projectsKey(companyId, "revision", projectId, version ?? "head"),
  );
  if (gate.denied) return <Denied />;
  const r = gate.data;
  if (!r) return <Status q={q} />;
  const fictional = r.lines.some(
    (l) => l.selling_basis === "fictional_default",
  );
  return (
    <article
      className="print-report space-y-5"
      aria-label={tr("تقرير تكلفة مشروع")}
    >
      {gate.stale && <StaleNote at={gate.updatedAt} retry={q.refetch} />}
      <ReportActions
        q={q}
        stale={gate.stale}
        build={(d) => projectSheet(d, companyName)}
        filename={tr("مشروع {0} إصدار {1}", r.name, tr(r.version))}
      />
      <header className="space-y-1">
        <p className="text-xs text-muted-foreground">
          <bdi>{companyName}</bdi>
          {tr(" · تقرير داخلي")}
        </p>
        <h2 className="text-2xl font-bold">
          <bdi>{r.name}</bdi>
        </h2>
        <p className="text-sm">
          {tr("إصدار ")}
          {r.version}
          {tr(" · حُفظ ")}
          {formatDateTime(r.created_at)}
          {tr(" · المورد: ")}
          {supplierLabel(r.supplier_key)}
        </p>
        <p className="text-sm font-semibold">
          {tr(
            "نسخة تاريخية محفوظة: القيم ملتقطة وقت حفظ هذا الإصدار ولا تعكس أسعار اليوم.",
          )}
        </p>
        {r.customerName && (
          <p>
            {tr("اسم العميل")} · <bdi>{r.customerName}</bdi>
          </p>
        )}
        {r.projectType && (
          <p>
            {tr("نوع المشروع")} · <bdi>{r.projectType}</bdi>
          </p>
        )}
        {r.notes && (
          <p className="whitespace-pre-wrap text-sm">
            <bdi>{r.notes}</bdi>
          </p>
        )}
        {fictional && (
          <p className="text-sm">
            {tr("تنبيه: بعض أسعار البيع افتراضية أصلية خيالية غير معتمدة.")}
          </p>
        )}
      </header>
      <TotalsBlock t={r} />
      <ResolvedLines lines={r.lines} caption={tr("قطع المشروع")} />
      {r.lines.map((l) =>
        l.evidence?.kind === "recipe" ? (
          <RecipeDetail
            key={l.item_key}
            r={l.evidence}
            label={tr(
              "{0} — وصفة إصدار {1} بأسعار الخامات وقت حفظ المشروع",
              l.name,
              tr(l.evidence.version),
            )}
          />
        ) : null,
      )}
    </article>
  );
}

export function PieceReportView({
  companyId,
  companyName,
  itemKey,
}: {
  companyId: string;
  companyName: string;
  itemKey: number;
}) {
  useLanguage();
  const q = useQuery({
    queryKey: ["piece-cost-report", companyId, itemKey],
    queryFn: async ({ signal }) => {
      const { data, error } = await externalSupabase
        .rpc("piece_cost_report", { _company: companyId, _item_key: itemKey })
        .abortSignal(signal);
      if (error) throw safeError(error);
      return parsePieceReport(data, companyId, itemKey);
    },
  });
  const gate = useFinanceRead(q, ["piece-cost-report", companyId, itemKey]);
  if (gate.denied) return <Denied />;
  const p = gate.data;
  if (!p) return <Status q={q} />;
  return (
    <article
      className="print-report space-y-5"
      aria-label={tr("تقرير تكلفة قطعة")}
    >
      {gate.stale && <StaleNote at={gate.updatedAt} retry={q.refetch} />}
      <ReportActions
        q={q}
        stale={gate.stale}
        build={(d) => pieceSheet(d, companyName)}
        filename={tr("تقرير {0}", p.name)}
      />
      <header className="space-y-1">
        <p className="text-xs text-muted-foreground">
          <bdi>{companyName}</bdi>
          {tr(" · تقرير داخلي · قُرئ ")}
          {formatDateTime(p.observed_at)}
        </p>
        <h2 className="text-2xl font-bold">
          <bdi>{p.name}</bdi>
        </h2>
        <p className="text-sm font-semibold">
          {tr("قيم حالية: التكلفة محسوبة الآن بأسعار الخامات الحالية.")}
        </p>
      </header>
      <dl className="grid gap-3 sm:grid-cols-3">
        <div className="border border-border p-3">
          <dt className="text-xs text-muted-foreground">{tr("سعر البيع")}</dt>
          <dd className="text-lg font-bold">
            <bdi>{money(p.selling_piastres, tr("لم يُحدد"))}</bdi>
          </dd>
          <dd className="text-xs">
            {p.selling_basis === "fictional_default"
              ? tr("سعر افتراضي أصلي خيالي — غير معتمد")
              : p.selling_basis === "override"
                ? tr("محفوظ · إصدار {0}", tr(p.selling_version))
                : tr("لم يُحدد سعر بيع")}
          </dd>
        </div>
        <div className="border border-border p-3">
          <dt className="text-xs text-muted-foreground">
            {tr("تكلفة التصنيع الحالية")}
          </dt>
          <dd className="text-lg font-bold">
            <bdi>
              {p.recipe
                ? money(p.recipe.current_total_piastres)
                : tr("لم تُحسب بعد")}
            </bdi>
          </dd>
          {p.recipe && (
            <dd className="text-xs">
              {tr("آخر حفظ (تاريخي): ")}
              <bdi>{money(p.recipe.historical_total_piastres)}</bdi>
              {tr(" · إصدار ")}
              {p.recipe.version} · {formatDateTime(p.recipe.saved_at)}
            </dd>
          )}
        </div>
        <div className="border border-border p-3">
          <dt className="text-xs text-muted-foreground">
            {tr("تكلفة مستوردة من PDF (منفصلة)")}
          </dt>
          <dd className="text-lg font-bold">
            <bdi>
              {p.declared ? money(p.declared.cost_piastres) : tr("لا توجد")}
            </bdi>
          </dd>
          {p.declared && (
            <dd className="text-xs break-words">
              <bdi>{p.declared.filename}</bdi>
              {tr(" · صفحة ")}
              {p.declared.source_page} ·{" "}
              {formatDateTime(p.declared.imported_at)}
            </dd>
          )}
        </div>
      </dl>
      {p.recipe && (
        <RecipeDetail
          r={p.recipe}
          label={tr("تفاصيل التصنيع بأسعار الخامات الحالية")}
        />
      )}
    </article>
  );
}
