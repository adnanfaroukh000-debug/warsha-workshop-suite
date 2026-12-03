import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ListSearch } from "@/components/app/list-search";
import { matchesSearch } from "@/lib/projects/workspace";
import { Link } from "@tanstack/react-router";
import {
  field,
  useOperations,
  addOrder,
  receive,
  invoice,
  quantity,
  amount,
} from "@/lib/workshop-operations";
import { readProjectTree } from "@/lib/projects/browse";
import { projectsKey } from "@/lib/projects/api";
import { useFinanceRead } from "@/lib/projects/identity";
import { translate as tr } from "@/lib/language";
import { Field, OperationForm } from "./forms";
import { todayInCairo } from "@/lib/customer-preview";
import { formatListPrice } from "@/lib/price-list";

export default function Purchases({
  company,
  actor,
}: {
  company: string;
  actor: string;
}) {
  const s = useOperations(company),
    key = projectsKey(company, "tree", "root");
  const q = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => readProjectTree(company, null, signal),
  });
  const projects = useFinanceRead(q, key, "projects").data;
  const [query, setQuery] = useState("");
  const orders = s.orders.filter((order) =>
    matchesSearch(
      query,
      order.ref,
      order.item,
      order.projectName,
      s.vendors.find((v) => v.id === order.vendor)?.name,
      ...s.invoices.filter((i) => i.order === order.id).map((i) => i.ref),
    ),
  );
  return (
    <section className="space-y-4">
      <Link className="underline" to="/projects/jotun-account">
        {tr("فواتير شراء جوتن")}
      </Link>
      <OperationForm
        company={company}
        title="إنشاء أمر شراء"
        write={(st, f) => {
          const p = projects?.find((p) => p.id === field(f, "project"));
          if (!p) throw new Error("اختر المشروع.");
          addOrder(st, actor, {
            ref: field(f, "ref"),
            vendor: field(f, "vendor"),
            project: p.id,
            projectName: p.name,
            item: field(f, "item"),
            quantity: quantity(field(f, "qty")),
          });
        }}
      >
        <Field name="ref" label="رقم أمر الشراء" />
        <Field
          name="vendor"
          label="المورد"
          choices={s.vendors.map((v) => [v.id, v.name])}
        />
        <Field
          name="project"
          label="المشروع"
          choices={(projects ?? []).map((p) => [p.id, p.name])}
        />
        <Field name="item" label="الصنف المطلوب" />
        <Field name="qty" label="الكمية المطلوبة" />
      </OperationForm>
      <ListSearch
        label="بحث في أوامر الشراء والفواتير"
        value={query}
        onChange={setQuery}
      />
      {query && !orders.length && (
        <p role="status">{tr("لا توجد نتائج مطابقة.")}</p>
      )}
      {orders.reverse().map((o) => (
        <article id={o.id} key={o.id} className="space-y-3 rounded border p-4">
          <h3 className="font-bold">
            {o.ref} · {o.item}
          </h3>
          <p>
            {s.vendors.find((v) => v.id === o.vendor)?.name} · {o.projectName}
          </p>
          <p>
            {tr(
              "مطلوب {0}، مستلم {1}، متبقي {2}",
              o.quantity,
              o.received,
              o.quantity - o.received,
            )}
          </p>
          {o.received < o.quantity && (
            <OperationForm
              company={company}
              title="تسجيل استلام"
              write={(st, f) =>
                receive(
                  st,
                  actor,
                  o.id,
                  field(f, "ref"),
                  quantity(field(f, "qty")),
                )
              }
            >
              <Field name="ref" label="رقم إذن الاستلام" />
              <Field name="qty" label="الكمية المستلمة" />
            </OperationForm>
          )}
          <OperationForm
            company={company}
            title="ربط فاتورة"
            write={(st, f) =>
              invoice(
                st,
                actor,
                o.id,
                field(f, "ref"),
                amount(field(f, "amount")),
                field(f, "due"),
              )
            }
          >
            <Field name="ref" label="رقم الفاتورة" />
            <Field name="amount" label="قيمة الفاتورة بالجنيه" />
            <Field
              name="due"
              label="تاريخ الاستحقاق"
              type="date"
              value={todayInCairo()}
            />
          </OperationForm>
          {s.invoices
            .filter((i) => i.order === o.id)
            .map((i) => (
              <p id={i.id} key={i.id}>
                {i.ref} · {formatListPrice(i.amount)} · {i.due}
              </p>
            ))}
        </article>
      ))}
    </section>
  );
}
