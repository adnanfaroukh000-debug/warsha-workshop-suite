import { employeeCode } from "@/lib/team-preview-records";
import { PayrollCash } from "@/components/operations/payroll";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatEgp, todayCairo } from "@/lib/format";
import { translate as tr } from "@/lib/language";
import {
  bonusTotal,
  readEmployeeRows,
  type EmployeeRecord,
} from "@/lib/team-preview-records";
import { cairoMinute } from "@/lib/team-preview-records";

export type Employee = { id: string; email: string; active: boolean };
export function EmployeeOverview({
  view,
  company,
  members,
  profiles,
  onOpen,
}: {
  view: "directory" | "daily" | "payroll";
  company: string;
  members: Employee[];
  profiles: Record<string, EmployeeRecord>;
  onOpen: (id: string, month?: string) => void;
}) {
  const [term, search] = useState("");
  const [date, setDate] = useState(todayCairo);
  const [month, setMonth] = useState(() => todayCairo().slice(0, 7));
  const ids = members.map((m) => m.id);
  const keys =
    view === "daily"
      ? ids.map((id) => [company, id, "shifts", ""])
      : view === "payroll"
        ? ids.flatMap((id) => [
            [company, id, "salary", month],
            [company, id, "bonus", month],
          ])
        : [];
  const query = useQuery({
    queryKey: [
      "employee-report",
      company,
      view,
      view === "payroll" ? month : "",
      ids,
    ],
    enabled: view !== "directory" && (view !== "payroll" || !!month),
    queryFn: () => readEmployeeRows(keys),
  });
  const matches = (m: Employee) =>
    [
      profiles[m.id]?.name,
      profiles[m.id]?.code ?? employeeCode(m.id),
      m.email,
      profiles[m.id]?.title,
    ].some((value) =>
      value?.toLocaleLowerCase().includes(term.trim().toLocaleLowerCase()),
    );
  return (
    <div className="space-y-3">
      {view === "directory" && (
        <label className="block">
          {tr("بحث بالاسم أو الكود أو الوظيفة")}
          <Input
            type="search"
            value={term}
            onChange={(e) => search(e.target.value)}
          />
        </label>
      )}
      {view === "daily" && (
        <label className="block">
          {tr("يوم الحضور")}
          <Input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
      )}
      {view === "payroll" && (
        <label className="block">
          {tr("شهر الاستحقاق")}
          <Input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
          />
        </label>
      )}
      {query.isError && (
        <Button onClick={() => void query.refetch()}>
          {tr("إعادة المحاولة")}
        </Button>
      )}
      {view !== "directory" && query.isLoading && (
        <p role="status">{tr("جارٍ التحميل…")}</p>
      )}
      {view === "directory" && !members.some(matches) && (
        <p>{tr("لا يوجد موظفون.")}</p>
      )}
      <ul className="divide-y">
        {members.map((m, index) => {
          const job = profiles[m.id];
          if (
            (view === "directory" && !matches(m)) ||
            (view !== "directory" && (!query.data || query.isError))
          )
            return null;
          const shifts =
            view === "daily"
              ? (query.data?.[index]?.shifts?.filter(
                  (s) =>
                    cairoMinute(s.start).slice(0, 10) <= date &&
                    cairoMinute(s.end ?? new Date().toISOString()).slice(
                      0,
                      10,
                    ) >= date,
                ) ?? [])
              : [];
          const salary = query.data?.[index * 2]?.amount;
          const bonus =
            view === "payroll" ? bonusTotal(query.data![index * 2 + 1]!) : 0;
          if (view === "daily" && (!date || (!m.active && !shifts.length)))
            return null;
          if (
            view === "payroll" &&
            (!month || (!m.active && salary === undefined && !bonus))
          )
            return null;
          return (
            <li key={m.id} className="space-y-1 py-3">
              <Button
                variant="link"
                className="h-auto max-w-full whitespace-normal break-all p-0"
                onClick={() =>
                  onOpen(m.id, view === "payroll" ? month : undefined)
                }
              >
                {job?.name || m.email}
              </Button>
              {view === "directory" && (
                <p className="break-words text-sm">
                  {job?.title} · {tr(m.active ? "نشط" : "غير نشط")} ·{" "}
                  <bdi>{job?.code ?? employeeCode(m.id)}</bdi>
                </p>
              )}
              {view === "daily" &&
                (shifts.length ? (
                  shifts.map((s) => (
                    <p key={s.start}>
                      {tr("حضور")}{" "}
                      <bdi>{cairoMinute(s.start).replace("T", " ")}</bdi> ·{" "}
                      {s.end
                        ? tr("انصراف") +
                          " " +
                          cairoMinute(s.end).replace("T", " ")
                        : tr("الوردية مفتوحة")}
                    </p>
                  ))
                ) : (
                  <p>{tr("لا يوجد حضور مسجّل")}</p>
                ))}
              {view === "payroll" && (
                <div className="flex flex-wrap gap-x-4 text-sm">
                  <span>
                    {tr("المرتب")} ·{" "}
                    {salary === undefined ? tr("غير مسجل") : formatEgp(salary)}
                  </span>
                  <span>
                    {tr("البونص")} · {formatEgp(bonus)}
                  </span>
                  <strong>
                    {tr("الإجمالي")} ·{" "}
                    {salary === undefined ||
                    !Number.isSafeInteger(salary + bonus)
                      ? tr("غير مكتمل")
                      : formatEgp(salary + bonus)}
                  </strong>
                </div>
              )}
              {view === "payroll" && (
                <PayrollCash
                  company={company}
                  id={m.id}
                  month={month}
                  salary={salary}
                  bonus={bonus}
                  name={job?.name || m.email}
                />
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
