import {
  field,
  amount,
  cashOpened,
  header,
  postCash,
  required,
  useOperations,
} from "@/lib/workshop-operations";
import { Link } from "@tanstack/react-router";
import { translate as tr } from "@/lib/language";
import { formatListPrice } from "@/lib/price-list";
import { Field, OperationForm } from "./forms";

export function Collections({
  company,
  actor,
  project = "",
  customer = "",
  name,
}: {
  company: string;
  actor: string;
  project?: string;
  customer?: string;
  name: string;
}) {
  const s = useOperations(company);
  const rows = s.events.filter(
    (e) =>
      e.category === "collection" &&
      (project ? e.project === project : !!customer && e.customer === customer),
  );
  return (
    <details className="rounded border p-3">
      <summary>{tr("التحصيل في الخزنة")}</summary>
      {cashOpened(s) ? (
        <OperationForm
          title="تسجيل تحصيل"
          company={company}
          write={(st, f) =>
            postCash(st, {
              ...header(actor, required(field(f, "ref"))),
              kind: "cash",
              vendor: "",
              category: "collection",
              project,
              customer,
              cash: amount(field(f, "value")),
              note: name,
            })
          }
        >
          <Field name="ref" label="مرجع التحصيل" />
          <Field name="value" label="المبلغ المحصّل بالجنيه" />
        </OperationForm>
      ) : (
        <Link to="/treasury" className="underline">
          {tr("تهيئة الخزنة")}
        </Link>
      )}
      {rows.map((e) => (
        <p key={e.id}>
          {e.ref} · {formatListPrice(e.cash ?? 0)} · {e.day}
        </p>
      ))}
    </details>
  );
}
