import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useSession } from "@/lib/session";
import {
  field,
  amount,
  cashOpened,
  employeeAdvance,
  payEmployee,
  useOperations,
} from "@/lib/workshop-operations";
import { translate as tr } from "@/lib/language";
import { formatListPrice } from "@/lib/price-list";
import { Field, OperationForm } from "./forms";

export function PayrollCash({
  company,
  id,
  month,
  salary,
  bonus,
  name,
}: {
  company: string;
  id: string;
  month: string;
  salary: number | undefined;
  bonus: number;
  name: string;
}) {
  const { user, effectiveRole } = useSession(),
    s = useOperations(company);
  const [kind, setKind] = useState<"salary" | "bonus" | "advance" | "recovery">(
    "salary",
  );
  if (effectiveRole !== "owner" || !user) return null;
  if (!cashOpened(s))
    return (
      <Link className="underline" to="/treasury">
        {tr("افتح الخزنة لبدء الصرف")}
      </Link>
    );
  const value = kind === "salary" ? salary : bonus,
    isPay = kind === "salary" || kind === "bonus";
  const paid = isPay
    ? s.events
        .filter(
          (e) => e.employee === id && e.month === month && e.category === kind,
        )
        .reduce((n, e) => n + (e.gross ?? 0), 0)
    : 0;
  const due = (value ?? 0) - paid;
  return (
    <details>
      <summary>{tr("صرف واسترداد من الخزنة")}</summary>
      <p>
        {tr("السلف القائمة")} · {formatListPrice(employeeAdvance(s, id))}
      </p>
      <label className="grid gap-1">
        {tr("حركة الموظف")}
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as typeof kind)}
        >
          {(["salary", "bonus", "advance", "recovery"] as const).map((k, i) => (
            <option value={k} key={k}>
              {tr(["صرف مرتب", "صرف بونص", "صرف سلفة", "استرداد سلفة"][i]!)}
            </option>
          ))}
        </select>
      </label>
      {isPay && due <= 0 ? (
        <p>{tr("لا يوجد استحقاق متبقٍ للصرف.")}</p>
      ) : (
        <OperationForm
          key={kind + id + month}
          company={company}
          title="تأكيد حركة الموظف"
          write={(st, f) => {
            const recovered = field(f, "deduction");
            payEmployee(
              st,
              user.email ?? user.id,
              id,
              month,
              field(f, "ref"),
              kind,
              isPay ? (value ?? 0) : amount(field(f, "amount")),
              recovered && !/^[0٠](?:[.,٫][0٠]{1,2})?$/.test(recovered)
                ? amount(recovered)
                : 0,
              name,
            );
          }}
        >
          <Field name="ref" label="رقم سند الموظف" />
          {isPay ? (
            <>
              <p>
                {tr("المتبقي للصرف")} · {formatListPrice(due)}
              </p>
              <Field
                name="deduction"
                label="خصم سلفة من الاستحقاق"
                required={false}
              />
            </>
          ) : (
            <Field name="amount" label="المبلغ بالجنيه" />
          )}
        </OperationForm>
      )}
    </details>
  );
}
