import { useState } from "react";
import { ListSearch } from "@/components/app/list-search";
import { matchesSearch } from "@/lib/projects/workspace";
import { Link } from "@tanstack/react-router";
import {
  field,
  cashCategories,
  cashDirection,
  amount,
  cashBalance,
  cashOpened,
  closeCashDay,
  canCloseCashDay,
  header,
  postCash,
  required,
  settleInvoice,
  useOperations,
} from "@/lib/workshop-operations";
import { translate as tr } from "@/lib/language";
import { todayInCairo } from "@/lib/customer-preview";
import { formatListPrice } from "@/lib/price-list";
import { Input } from "@/components/ui/input";
import { Field, OperationForm } from "./forms";
import { parseCashCount } from "@/lib/money";

export default function Treasury({
  company,
  actor,
}: {
  company: string;
  actor: string;
}) {
  const s = useOperations(company),
    today = todayInCairo(),
    [day, setDay] = useState(
      () =>
        s.events.find(
          (e) => e.cash !== undefined && e.id === window.location.hash.slice(1),
        )?.day ?? today,
    );
  const rows = s.events.filter((e) => e.cash !== undefined && e.day === day);
  const [query, setQuery] = useState("");
  const matches = rows.filter((e) =>
    matchesSearch(
      query,
      e.ref,
      e.note,
      e.month,
      tr(cashCategories[e.category ?? ""] ?? "حركة خزنة"),
      tr(cashDirection(e.cash ?? 0)),
      s.invoices.find((i) => i.id === e.invoice)?.ref,
      formatListPrice(Math.abs(e.cash ?? 0)),
    ),
  );
  const open =
    cashBalance(s, day, true) +
    (rows.find((e) => e.category === "opening")?.cash ?? 0);
  const unpaid = s.invoices.filter((i) => i.amount > i.paid);
  const closing = s.events.find(
    (e) => e.category === "day_close" && e.day === day,
  );
  const canClose = canCloseCashDay(s, day);
  const canPost = day === today && canClose;
  return (
    <section className="space-y-4">
      <Link to="/projects/jotun-account" className="underline">
        {tr("مدفوعات جوتن")}
      </Link>
      {!cashOpened(s) ? (
        <OperationForm
          company={company}
          title="تهيئة الخزنة"
          write={(st, f) => {
            const raw = field(f, "value");
            postCash(st, {
              ...header(actor, "OPENING"),
              kind: "cash",
              category: "opening",
              vendor: "",
              cash: /^[0٠]+([.٫][0٠]{1,2})?$/.test(raw) ? 0 : amount(raw),
            });
          }}
        >
          <Field name="value" label="الرصيد الافتتاحي بالجنيه" />
        </OperationForm>
      ) : (
        <>
          <label className="grid max-w-xs gap-1">
            {tr("يوم الخزنة")}
            <Input
              type="date"
              value={day}
              onChange={(e) => setDay(e.target.value || today)}
            />
          </label>
          <p className="rounded border p-3">
            {tr("رصيد أول اليوم")} · {formatListPrice(open)} ·
            {tr("رصيد آخر اليوم")} · {formatListPrice(cashBalance(s, day))}
          </p>
          {canPost && (
            <OperationForm
              company={company}
              title="حفظ سند خزنة"
              write={(st, f) => {
                const direction = field(f, "category"),
                  v = amount(field(f, "value"));
                if (!["receipt", "expense"].includes(direction))
                  throw new Error("راجع بيانات السند.");
                postCash(st, {
                  ...header(actor, required(field(f, "ref"))),
                  kind: "cash",
                  category: direction,
                  cash: direction === "receipt" ? v : -v,
                  vendor: "",
                  note: required(field(f, "note")),
                });
              }}
            >
              <Field
                name="category"
                label="نوع السند"
                choices={[
                  ["receipt", tr("سند قبض")],
                  ["expense", tr("سند صرف")],
                ]}
              />
              <Field name="ref" label="رقم السند" />
              <Field name="value" label="المبلغ بالجنيه" />
              <Field name="note" label="سبب الحركة" />
            </OperationForm>
          )}
          {day !== today && <p>{tr("لتسجيل سند جديد، اختر تاريخ اليوم.")}</p>}
          {canPost && unpaid.length > 0 && (
            <OperationForm
              company={company}
              title="سداد فاتورة مورد"
              write={(st, f) =>
                settleInvoice(
                  st,
                  actor,
                  field(f, "invoice"),
                  field(f, "ref"),
                  amount(field(f, "value")),
                )
              }
            >
              <Field
                name="invoice"
                label="الفاتورة المستحقة"
                choices={unpaid.map((i) => [
                  i.id,
                  [
                    s.vendors.find((v) => v.id === i.vendor)?.name,
                    i.ref,
                    formatListPrice(i.amount - i.paid),
                  ].join(" · "),
                ])}
              />
              <Field name="ref" label="مرجع السداد" />
              <Field name="value" label="قيمة السداد بالجنيه" />
            </OperationForm>
          )}
          {closing ? (
            <p>
              {tr("إقفال الخزنة")} · {tr("النقدية الفعلية")}{" "}
              {formatListPrice(closing.counted ?? 0)} · {tr("فرق الجرد")}{" "}
              {formatListPrice((closing.counted ?? 0) - (closing.book ?? 0))} ·{" "}
              {closing.note}
            </p>
          ) : (
            canClose && (
              <OperationForm
                company={company}
                title="إقفال الخزنة"
                write={(st, f) =>
                  closeCashDay(
                    st,
                    actor,
                    day,
                    parseCashCount(field(f, "counted")) ?? -1,
                    cashBalance(s, day),
                    field(f, "note"),
                  )
                }
              >
                <Field name="counted" label="النقدية الفعلية" />
                <Field name="note" label="سبب فرق الجرد" required={false} />
              </OperationForm>
            )
          )}
          <h3 className="font-semibold">{tr("حركات اليوم")}</h3>
          <ListSearch
            label="بحث في حركات اليوم"
            value={query}
            onChange={setQuery}
          />
          {query && !matches.length && (
            <p role="status">{tr("لا توجد نتائج مطابقة.")}</p>
          )}
          {matches.reverse().map((e) => (
            <article
              id={e.id}
              key={e.id}
              className="break-words rounded border p-3"
            >
              <strong>
                {tr(cashCategories[e.category ?? ""] ?? "حركة خزنة")} · {e.ref}
              </strong>
              <p>
                {tr(cashDirection(e.cash ?? 0))} ·{" "}
                {formatListPrice(Math.abs(e.cash ?? 0))} ·{" "}
                {e.note ||
                  s.invoices.find((i) => i.id === e.invoice)?.ref ||
                  e.month}
              </p>
              {!!e.deduction && (
                <p>
                  {tr("خصم سلفة من الاستحقاق")} · {formatListPrice(e.deduction)}
                </p>
              )}
            </article>
          ))}
        </>
      )}
    </section>
  );
}
