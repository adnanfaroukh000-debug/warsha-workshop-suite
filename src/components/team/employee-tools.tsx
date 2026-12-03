import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSession } from "@/lib/session";
import { employeeCode } from "@/lib/team-preview-records";
import { EmployeeOverview } from "./employee-reports";
import { ShiftCorrection } from "./shift-correction";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { translate as tr, useLanguage } from "@/lib/language";
import { formatDateTime, formatEgp, todayCairo } from "@/lib/format";
import { parseListPrice } from "@/lib/price-list-prices";
import { piastresToDecimal } from "@/lib/money";
import { downloadBlob } from "@/lib/projects/report-sheets";
import {
  employeeRecord,
  readEmployeeRows,
  bonusTotal,
  type EmployeeFile,
  type EmployeeRecord,
} from "@/lib/team-preview-records";

const topics = {
  job: "وظيفة الموظف",
  documents: "رفع المستندات",
  shifts: "حضور وانصراف",
  salary: "المرتب",
  bonus: "البونص",
} as const;
type Topic = keyof typeof topics;
type Member = { id: string; email: string; active: boolean };
const isPay = (topic: Topic) => topic === "salary" || topic === "bonus";
const categories = ["عقد", "شهادة", "مستند آخر"];

function DocumentFields({
  category,
  expires,
  setCategory,
  setExpires,
}: {
  category: string;
  expires: string;
  setCategory: (value: string) => void;
  setExpires: (value: string) => void;
}) {
  return (
    <>
      <label className="block">
        {tr("نوع المستند")}
        <select
          className="block min-h-11 w-full rounded border bg-background"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
        >
          {categories.map((c) => (
            <option key={c} value={c}>
              {tr(c)}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        {tr("تاريخ الانتهاء (اختياري)")}
        <Input
          type="date"
          value={expires}
          onChange={(e) => setExpires(e.target.value)}
        />
      </label>
    </>
  );
}

function DocumentRow({
  item,
  disabled,
  save,
}: {
  item: EmployeeFile;
  disabled: boolean;
  save: (file: EmployeeFile) => Promise<boolean>;
}) {
  const [edit, setEdit] = useState(false);
  const [category, setCategory] = useState(item.category ?? "مستند آخر"),
    [expires, setExpires] = useState(item.expires ?? "");
  return (
    <li className="space-y-2 py-2">
      <Button
        variant="link"
        className="max-w-full whitespace-normal break-all"
        onClick={() => downloadBlob(item.file, item.file.name)}
      >
        {item.file.name}
      </Button>
      <span>
        {" "}
        · {tr(item.category ?? "مستند آخر")}{" "}
        {item.expires && (
          <>
            {" "}
            · {tr("ينتهي في")} {item.expires}
          </>
        )}
      </span>
      <Button
        variant="outline"
        disabled={disabled}
        onClick={() => {
          setEdit(!edit);
          setCategory(item.category ?? "مستند آخر");
          setExpires(item.expires ?? "");
        }}
      >
        {tr(edit ? "إلغاء" : "تعديل التصنيف")}
      </Button>
      {edit && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (await save({ ...item, category, expires })) setEdit(false);
          }}
        >
          <DocumentFields {...{ category, expires, setCategory, setExpires }} />
          <Button disabled={disabled}>{tr("حفظ التصنيف")}</Button>
        </form>
      )}
    </li>
  );
}

export function EmployeeTools({
  company,
  members,
  owner,
}: {
  company: string;
  members: Member[];
  owner: boolean;
}) {
  useLanguage();
  const { email, user } = useSession();
  const [view, setView] = useState<"directory" | "daily" | "payroll" | null>(
    "directory",
  );
  const [topic, setTopic] = useState<Topic | null>(null);
  const [selected, select] = useState("");
  const [month, setMonth] = useState(() => todayCairo().slice(0, 7));
  const member =
    members.find((m) => m.id === selected) ?? members.find((m) => m.active);
  const preview = import.meta.env.MODE === "warsha-isolated";
  const ids = members.map((m) => m.id);
  const profiles = useQuery({
    queryKey: ["employee-profile", company, ids],
    enabled: preview && !!ids.length,
    queryFn: async () => {
      const rows = await readEmployeeRows(
        ids.map((id) => [company, id, "job", ""]),
      );
      return Object.fromEntries(ids.map((id, i) => [id, rows[i]!]));
    },
  });
  const choices = (Object.keys(topics) as Topic[]).filter(
    (t) => owner || !isPay(t),
  );
  function jump(id: string) {
    setView(null);
    setTopic(null);
    document.getElementById(id)?.focus();
  }
  return (
    <section className="mb-6 space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => jump("employee-invite")}>
          {tr("إضافة موظف")}
        </Button>
        <Button variant="outline" onClick={() => jump("employee-permissions")}>
          {tr("صلاحيات الموظف")}
        </Button>
        {preview &&
          choices.map((t) => (
            <Button
              key={t}
              variant={topic === t ? "default" : "outline"}
              aria-pressed={topic === t}
              onClick={() => {
                setView(null);
                setTopic(t);
              }}
            >
              {tr(topics[t])}
            </Button>
          ))}
      </div>
      {preview && (
        <div className="flex flex-wrap gap-2">
          {(["directory", "daily", "payroll"] as const)
            .filter((v) => owner || v !== "payroll")
            .map((v) => (
              <Button
                variant={v === view ? "default" : "outline"}
                key={v}
                onClick={() => {
                  setTopic(null);
                  setView(v);
                }}
              >
                {tr(
                  {
                    directory: "دليل الموظفين",
                    daily: "كشف الحضور اليومي",
                    payroll: "كشف المرتبات الشهري",
                  }[v],
                )}
              </Button>
            ))}
        </div>
      )}
      {preview && view && (view !== "payroll" || owner) && (
        <EmployeeOverview
          key={view}
          view={view}
          company={company}
          members={members}
          profiles={profiles.data ?? {}}
          onOpen={(id, payMonth) => {
            select(id);
            if (payMonth) setMonth(payMonth);
            setView(null);
            setTopic(
              view === "daily"
                ? "shifts"
                : view === "payroll"
                  ? "salary"
                  : "job",
            );
          }}
        />
      )}
      {topic && preview && choices.includes(topic) && (
        <div className="space-y-4 rounded-lg border p-4">
          <h2 className="font-bold">{tr(topics[topic])}</h2>
          <p className="text-sm text-muted-foreground">
            {tr("معاينة محلية ببيانات تجريبية. تُحفظ السجلات في هذا المتصفح.")}
          </p>
          {members.length ? (
            <>
              <label className="block space-y-1">
                {tr("اختر الموظف")}
                <select
                  className="block min-h-11 w-full rounded border bg-background px-2"
                  value={member?.id ?? ""}
                  onChange={(e) => select(e.target.value)}
                >
                  {!member && <option value="">—</option>}
                  {members.map((m) => (
                    <option key={m.id} value={m.id}>
                      {profiles.data?.[m.id]?.name
                        ? profiles.data[m.id]!.name + " · "
                        : ""}
                      {m.email}
                      {m.active ? "" : " · " + tr("غير نشط")}
                    </option>
                  ))}
                </select>
              </label>
              {isPay(topic) && (
                <label className="block">
                  {tr("شهر الاستحقاق")}
                  <Input
                    type="month"
                    value={month}
                    onChange={(e) => setMonth(e.target.value)}
                  />
                </label>
              )}
              {member && (!isPay(topic) || month) && (
                <RecordEditor
                  key={JSON.stringify([
                    company,
                    member.id,
                    topic,
                    isPay(topic) ? month : "",
                  ])}
                  company={company}
                  member={member}
                  topic={topic}
                  period={isPay(topic) ? month : ""}
                  actor={email || user?.id || ""}
                />
              )}
            </>
          ) : (
            <p>{tr("لا يوجد موظفون.")}</p>
          )}
        </div>
      )}
    </section>
  );
}

function RecordEditor({
  company,
  member,
  topic,
  period,
  actor,
}: {
  company: string;
  member: Member;
  topic: Topic;
  period: string;
  actor: string;
}) {
  const client = useQueryClient();
  const [name, setName] = useState(""),
    [code, setCode] = useState("");
  const [reason, setReason] = useState(""),
    [date, setDate] = useState(() =>
      todayCairo().startsWith(period) ? todayCairo() : period + "-01",
    );
  const [category, setCategory] = useState("مستند آخر"),
    [expires, setExpires] = useState("");
  const [filter, setFilter] = useState("");
  const [record, setRecord] = useState<EmployeeRecord | null>(null);
  const [draft, setDraft] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [load, reload] = useState(0);
  useEffect(() => {
    let active = true;
    employeeRecord([company, member.id, topic, period])
      .then((data) => {
        if (!active) return;
        setRecord(data);
        setName(data.name ?? "");
        setCode(data.code ?? "");
        setDraft(
          topic === "job"
            ? (data.title ?? "")
            : topic === "bonus" || data.amount == null
              ? ""
              : piastresToDecimal(data.amount),
        );
      })
      .catch(() => {
        if (active) setMessage("تعذّر قراءة السجل.");
      });
    return () => {
      active = false;
    };
  }, [company, member.id, topic, period, load]);

  async function save(next: EmployeeRecord) {
    if (!record || busy || !member.active) return false;
    setBusy(true);
    try {
      setRecord(
        await employeeRecord([company, member.id, topic, period], {
          previous: record.revision,
          next,
        }),
      );
      void client.invalidateQueries({
        queryKey: [
          topic === "job" ? "employee-profile" : "employee-report",
          company,
        ],
      });
      setMessage("تم الحفظ.");
      return true;
    } catch (err) {
      if (err instanceof DOMException && err.name === "ConstraintError") {
        setMessage("كود الموظف مستخدم بالفعل.");
        return false;
      }
      setRecord(null);
      setMessage("تعذّر الحفظ. أعد تحميل السجل وراجع التعديل.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  const shifts = record?.shifts ?? [];
  const last = shifts.at(-1);
  const open = !!last && !last.end;
  return (
    <div className="space-y-3">
      {record && (
        <>
          {(topic === "job" || isPay(topic)) && (
            <form
              className="space-y-2"
              onSubmit={async (event) => {
                event.preventDefault();
                if (topic === "job") {
                  const next = {
                    ...record,
                    name: name.trim(),
                    title: draft.trim(),
                    code: code.trim().toUpperCase(),
                  };
                  delete next.employeeCodeKey;
                  await save(next);
                  return;
                }
                const amount = parseListPrice(draft);
                if (amount === null) {
                  setMessage("أدخل مبلغًا صحيحًا بالجنيه والقرش.");
                  return;
                }
                if (topic === "bonus") {
                  if (
                    !amount ||
                    !reason.trim() ||
                    !date.startsWith(period + "-")
                  ) {
                    setMessage("راجع مبلغ المكافأة وتاريخها وسببها.");
                    return;
                  }
                  const next = {
                    ...record,
                    bonuses: [
                      ...(record.bonuses ?? []),
                      {
                        id: crypto.randomUUID(),
                        amount,
                        date,
                        reason: reason.trim(),
                      },
                    ],
                  };
                  try {
                    bonusTotal(next);
                  } catch {
                    setMessage("الإجمالي يتجاوز الحد المسموح.");
                    return;
                  }
                  if (await save(next)) {
                    setDraft("");
                    setReason("");
                  }
                } else await save({ ...record, amount });
              }}
            >
              {topic === "job" && (
                <>
                  <label className="block">
                    {tr("اسم الموظف")}
                    <Input
                      maxLength={100}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>
                  <label className="block">
                    {tr("كود الموظف")}
                    <Input
                      maxLength={24}
                      pattern="[A-Za-z0-9_]{1,24}"
                      dir="ltr"
                      value={code}
                      placeholder={employeeCode(member.id)}
                      onChange={(e) => setCode(e.target.value)}
                    />
                  </label>
                </>
              )}
              {topic === "bonus" && (
                <>
                  <label className="block">
                    {tr("تاريخ المكافأة")}
                    <Input
                      type="date"
                      required
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                    />
                  </label>
                  <label className="block">
                    {tr("سبب المكافأة")}
                    <Input
                      required
                      maxLength={200}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                    />
                  </label>
                </>
              )}
              <label className="block">
                {tr(topic === "job" ? "المسمى الوظيفي" : "المبلغ بالجنيه")}
                <Input
                  required={topic !== "job"}
                  maxLength={topic === "job" ? 100 : 18}
                  inputMode={topic === "job" ? "text" : "decimal"}
                  value={draft}
                  disabled={busy || !member.active}
                  onChange={(e) => {
                    setDraft(e.target.value);
                    setMessage("");
                  }}
                />
              </label>
              {topic === "salary" && record.amount !== undefined && (
                <p>
                  {tr("المبلغ المحفوظ")} · {formatEgp(record.amount)}
                </p>
              )}
              {topic === "bonus" && (
                <>
                  {record.amount !== undefined && (
                    <p>
                      {tr("بونص محفوظ سابقًا")} · {formatEgp(record.amount)}
                    </p>
                  )}
                  <ul>
                    {record.bonuses?.map((b) => (
                      <li key={b.id}>
                        {b.date} · {b.reason} · {formatEgp(b.amount)}
                      </li>
                    ))}
                  </ul>
                  <p>
                    {tr("إجمالي البونص")} · {formatEgp(bonusTotal(record))}
                  </p>
                </>
              )}
              <Button
                disabled={
                  busy ||
                  !member.active ||
                  !(topic === "job"
                    ? name.trim() || code.trim() || draft.trim()
                    : draft.trim())
                }
              >
                {tr("حفظ")}
              </Button>
            </form>
          )}
          {topic === "documents" && (
            <>
              <DocumentFields
                {...{ category, expires, setCategory, setExpires }}
              />
              <label className="block">
                {tr("اختر مستند PDF أو صورة حتى 5 ميجابايت")}
                <Input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png"
                  disabled={busy || !member.active}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = "";
                    if (!file) return;
                    if (
                      !file.size ||
                      file.size > 5 * 1024 * 1024 ||
                      !/\.(pdf|png|jpe?g)$/i.test(file.name)
                    ) {
                      setMessage("اختر مستند PDF أو صورة حتى 5 ميجابايت");
                      return;
                    }
                    void save({
                      ...record,
                      files: [
                        ...(record.files ?? []),
                        { id: crypto.randomUUID(), file, category, expires },
                      ],
                    });
                  }}
                />
              </label>
              {!!record.files?.length && (
                <label>
                  {tr("تصفية المستندات")}
                  <select
                    className="block rounded border bg-background p-2"
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  >
                    <option value="">{tr("الكل")}</option>
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {tr(c)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <ul>
                {record.files
                  ?.filter(
                    (f) => !filter || (f.category ?? "مستند آخر") === filter,
                  )
                  .map((f) => (
                    <DocumentRow
                      key={f.id}
                      item={f}
                      disabled={busy || !member.active}
                      save={(file) =>
                        save({
                          ...record,
                          files: record.files!.map((existing) =>
                            existing.id === file.id ? file : existing,
                          ),
                        })
                      }
                    />
                  ))}
              </ul>
            </>
          )}
          {topic === "shifts" && (
            <>
              <Button
                disabled={busy || !member.active}
                onClick={() => {
                  const now = new Date().toISOString();
                  if (open && now < last.start) {
                    setMessage("وقت الانصراف يسبق الحضور.");
                    return;
                  }
                  void save({
                    ...record,
                    shifts: open
                      ? [...shifts.slice(0, -1), { ...last, end: now }]
                      : [...shifts, { start: now }],
                  });
                }}
              >
                {tr(open ? "تسجيل انصراف" : "تسجيل حضور")}
              </Button>
              <ul className="divide-y">
                {shifts
                  .map((shift, i) => (
                    <li key={i} className="space-y-2 py-2">
                      {tr("حضور")} {formatDateTime(shift.start)} ·{" "}
                      {shift.end
                        ? tr("انصراف") + " " + formatDateTime(shift.end)
                        : tr("الوردية مفتوحة")}
                      <ShiftCorrection
                        shifts={shifts}
                        index={i}
                        actor={actor}
                        disabled={!actor || busy || !member.active}
                        save={(next) => save({ ...record, shifts: next })}
                      />
                    </li>
                  ))
                  .reverse()}
              </ul>
            </>
          )}
        </>
      )}
      {message && <p role="status">{tr(message)}</p>}
      {!record &&
        (message ? (
          <Button
            variant="outline"
            onClick={() => {
              setMessage("");
              reload((n) => n + 1);
            }}
          >
            {tr("إعادة المحاولة")}
          </Button>
        ) : (
          <p role="status">{tr("جارٍ التحميل…")}</p>
        ))}
    </div>
  );
}
