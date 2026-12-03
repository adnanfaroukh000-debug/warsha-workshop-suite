import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { projectsKey } from "@/lib/projects/api";
import { readProjectTree } from "@/lib/projects/browse";
import { useFinanceRead } from "@/lib/projects/identity";
import { sumProjectTotals, type ProjectRevision } from "@/lib/projects/model";
import { translate as tr } from "@/lib/language";
import { TotalsBlock } from "./resolved-lines";

export function ProjectRollup({
  revision,
  stale,
}: {
  revision: ProjectRevision;
  stale: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const key = projectsKey(revision.company_id, "rollup", revision.project_id);
  const query = useQuery({
    queryKey: key,
    enabled: open && !stale,
    retry: false,
    queryFn: ({ signal }) =>
      readProjectTree(revision.company_id, revision.project_id, signal),
  });
  const read = useFinanceRead(query, key, "projects");
  const children = read.data;
  const branches = children?.length ? sumProjectTotals(children) : null;
  const combined =
    children?.length && confirmed && !stale
      ? sumProjectTotals([revision, ...children])
      : null;

  return (
    <section
      aria-label={tr("ملخص المشروع وفروعه")}
      className="space-y-3 border border-border bg-card p-4"
    >
      <h3 className="font-semibold">{tr("بنود هذا المشروع فقط")}</h3>
      <TotalsBlock t={revision} />
      <Button
        type="button"
        variant="outline"
        className="min-h-11"
        disabled={stale}
        aria-expanded={open && !stale}
        onClick={() => {
          setOpen(!open);
          setConfirmed(false);
        }}
      >
        {tr("ملخص المشروع وفروعه")}
      </Button>
      {open && !stale && (
        <>
          {query.isPending && (
            <p role="status">{tr("جارٍ حساب إجمالي الفروع…")}</p>
          )}
          {query.isError && !read.denied && (
            <div role="alert" className="flex items-center gap-2">
              <span>{tr("تعذّر تحميل كل الفروع.")}</span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void query.refetch()}
              >
                {tr("إعادة المحاولة")}
              </Button>
            </div>
          )}
          {read.denied && (
            <p role="alert">
              {tr(
                "لم تعد تملك صلاحية عرض بيانات المشروع؛ أُخفيت القيم وجارٍ التحقق من الجلسة.",
              )}
            </p>
          )}
          {children?.length === 0 && <p>{tr("لا توجد مشاريع فرعية بعد")}</p>}
          {!!children?.length && !query.isError && (
            <>
              <h3 className="font-semibold">
                {tr("إجمالي الفروع من أحدث إصداراتها ({0})", children.length)}
              </h3>
              {branches ? (
                <TotalsBlock t={branches} />
              ) : (
                <p role="alert">{tr("الإجمالي يتجاوز الحد المسموح.")}</p>
              )}
              <label className="flex min-h-11 items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={confirmed}
                  onChange={(event) => setConfirmed(event.target.checked)}
                />
                {tr("كميات هذا المشروع مستقلة عن كميات الفروع")}
              </label>
              {confirmed && (
                <section
                  aria-label={tr("الإجمالي المشترك")}
                  className="space-y-2"
                >
                  <h3 className="font-semibold">{tr("الإجمالي المشترك")}</h3>
                  {combined ? (
                    <TotalsBlock t={combined} />
                  ) : (
                    <p role="alert">{tr("الإجمالي يتجاوز الحد المسموح.")}</p>
                  )}
                </section>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
