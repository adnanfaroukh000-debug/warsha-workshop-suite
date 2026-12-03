import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Field, OperationForm } from "./forms";
import { ListSearch } from "@/components/app/list-search";
import { readProjectTree } from "@/lib/projects/browse";
import { projectsKey } from "@/lib/projects/api";
import { useFinanceRead } from "@/lib/projects/identity";
import { formatListPrice } from "@/lib/price-list";
import { translate as tr } from "@/lib/language";
import { matchesSearch } from "@/lib/projects/workspace";
import { MAX_AGGREGATE_PIASTRES } from "@/lib/money";
import {
  field,
  required,
  amount,
  header,
  postCash,
  useOperations,
  type Operations,
} from "@/lib/workshop-operations";

function total(values: number[]) {
  const n = values.reduce((sum, v) => sum + BigInt(v), 0n);
  if (n > BigInt(MAX_AGGREGATE_PIASTRES))
    throw new Error(tr("الإجمالي يتجاوز الحد المسموح."));
  return Number(n);
}
function collected(s: Operations, id: string) {
  return total(
    s.events
      .filter((e) => e.saleId === id && e.category === "sale_receipt")
      .map((e) => e.cash ?? 0),
  );
}
function distinctRef(s: Operations, category: string, ref: string) {
  if (s.events.some((e) => e.category === category && e.ref === ref))
    throw new Error(tr("المرجع مسجل بالفعل."));
}
export function ProjectFinancials({
  company,
  project,
  actor,
}: {
  company: string;
  project: string;
  actor: string;
}) {
  const s = useOperations(company),
    rows = s.events.filter((e) => e.project === project);
  const billed = total(
    rows.filter((e) => e.category === "sale_bill").map((e) => e.amount ?? 0),
  );
  const paid = total(
    rows.filter((e) => e.category === "sale_receipt").map((e) => e.cash ?? 0),
  );
  const inputs = rows
    .filter((e) => e.category === "actual_cost" || e.kind === "invoice")
    .map((e) => e.amount ?? 0);
  const cost = total(inputs);
  return (
    <section className="space-y-3 rounded border p-4">
      <h3>{tr("ربحية المشروع")}</h3>
      <dl className="grid grid-cols-2 gap-2">
        {[
          [tr("بيع مفوتر"), formatListPrice(billed)],
          [
            tr("التكلفة الفعلية المسجلة"),
            inputs.length ? formatListPrice(cost) : "—",
          ],
          [
            tr("الربح حسب التكلفة المسجلة"),
            inputs.length ? formatListPrice(billed - cost) : "—",
          ],
          [tr("المحصّل"), formatListPrice(paid)],
          [tr("المتبقي على العميل"), formatListPrice(billed - paid)],
        ].map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <p>
        {tr(
          "تشمل التكلفة فواتير الشراء المرتبطة بالمشروع والتكاليف الإضافية المسجلة.",
        )}
      </p>
      <OperationForm
        company={company}
        title="تسجيل تكلفة مشروع إضافية"
        write={(st, f) => {
          const ref = required(field(f, "ref")),
            v = amount(field(f, "amount"));
          distinctRef(st, "actual_cost", ref);
          total([
            ...st.events
              .filter(
                (e) =>
                  e.project === project &&
                  (e.kind === "invoice" || e.category === "actual_cost"),
              )
              .map((e) => e.amount ?? 0),
            v,
          ]);
          st.events.push({
            ...header(actor, ref),
            project,
            vendor: "",
            kind: "cash",
            category: "actual_cost",
            amount: v,
            note: required(field(f, "note")),
          });
        }}
      >
        <Field name="ref" label="رقم المرجع" />
        <Field name="amount" label="المبلغ بالجنيه" />
        <Field name="note" label="سبب الحركة" />
      </OperationForm>
    </section>
  );
}
export function Sales({ company, actor }: { company: string; actor: string }) {
  const s = useOperations(company),
    key = projectsKey(company, "tree", "root"),
    [search, setSearch] = useState("");
  const q = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => readProjectTree(company, null, signal),
  });
  const read = useFinanceRead(q, key);
  if (read.denied || !read.data)
    return <p role="status">{tr("جارٍ تحميل المشاريع…")}</p>;
  const projects = read.data,
    quotes = s.events.filter((e) => e.category === "sale_quote"),
    bills = s.events.filter((e) => e.category === "sale_bill");
  return (
    <section className="space-y-4">
      <OperationForm
        title="حفظ عرض سعر بيع"
        company={company}
        write={(st, f) => {
          const p = projects.find((p) => p.id === field(f, "project"));
          if (!p) throw new Error(tr("اختر المشروع."));
          const ref = required(field(f, "ref"));
          distinctRef(st, "sale_quote", ref);
          st.events.push({
            ...header(actor, ref),
            kind: "cash",
            category: "sale_quote",
            vendor: "",
            project: p.id,
            customer:
              p.customerId || p.customerName || required(field(f, "customer")),
            note: p.customerName || required(field(f, "customer")),
            amount: amount(field(f, "amount")),
          });
        }}
      >
        <Field
          name="project"
          label="المشروع"
          choices={projects.map((p) => [p.id, p.name])}
        />
        <Field
          name="customer"
          label="اسم العميل عند غيابه عن المشروع"
          required={false}
        />
        <Field name="ref" label="رقم عرض السعر" />
        <Field name="amount" label="المبلغ بالجنيه" />
      </OperationForm>
      <OperationForm
        company={company}
        title="إصدار فاتورة بيع"
        write={(st, f) => {
          const quote = st.events.find(
            (e) => e.category === "sale_quote" && e.id === field(f, "quote"),
          );
          if (!quote || st.events.some((e) => e.quoteId === quote.id))
            throw new Error(tr("راجع عرض السعر."));
          const ref = required(field(f, "ref"));
          distinctRef(st, "sale_bill", ref);
          total([
            ...st.events
              .filter(
                (e) =>
                  e.category === "sale_bill" && e.project === quote.project,
              )
              .map((e) => e.amount ?? 0),
            quote.amount ?? 0,
          ]);
          st.events.push({
            ...quote,
            ...header(actor, ref),
            category: "sale_bill",
            quoteId: quote.id,
          });
        }}
      >
        <Field
          name="quote"
          label="عرض السعر"
          choices={quotes
            .filter((e) => !bills.some((b) => b.quoteId === e.id))
            .map((e) => [e.id, e.ref + " · " + formatListPrice(e.amount ?? 0)])}
        />
        <Field name="ref" label="رقم فاتورة البيع" />
      </OperationForm>
      <OperationForm
        company={company}
        title="تحصيل فاتورة بيع"
        write={(st, f) => {
          const b = st.events.find(
              (e) => e.category === "sale_bill" && e.id === field(f, "bill"),
            ),
            v = amount(field(f, "amount"));
          if (!b || v > (b.amount ?? 0) - collected(st, b.id))
            throw new Error(tr("التحصيل يتجاوز المتبقي من الفاتورة."));
          postCash(st, {
            ...header(actor, required(field(f, "ref"))),
            kind: "cash",
            vendor: "",
            category: "sale_receipt",
            saleId: b.id,
            project: b.project ?? "",
            customer: b.customer ?? "",
            cash: v,
            note: b.ref,
          });
        }}
      >
        <Field
          name="bill"
          label="فاتورة البيع"
          choices={bills
            .filter((b) => (b.amount ?? 0) > collected(s, b.id))
            .map((b) => [b.id, b.ref])}
        />
        <Field name="ref" label="رقم سند التحصيل" />
        <Field name="amount" label="المبلغ بالجنيه" />
      </OperationForm>
      <ListSearch
        label="بحث في عروض وفواتير البيع"
        value={search}
        onChange={setSearch}
      />
      {[...quotes, ...bills]
        .filter((e) =>
          matchesSearch(
            search,
            e.ref,
            e.note,
            projects.find((p) => p.id === e.project)?.name,
          ),
        )
        .map((e) => (
          <article key={e.id} className="rounded border p-3">
            <strong>
              {tr(e.category === "sale_bill" ? "فاتورة بيع" : "عرض سعر بيع")} ·{" "}
              {e.ref}
            </strong>
            <p>
              {projects.find((p) => p.id === e.project)?.name} · {e.note} ·{" "}
              {formatListPrice(e.amount ?? 0)}
            </p>
            {e.category === "sale_bill" && (
              <p>
                {tr("المتبقي على العميل")} ·{" "}
                {formatListPrice((e.amount ?? 0) - collected(s, e.id))}
              </p>
            )}
          </article>
        ))}
    </section>
  );
}
