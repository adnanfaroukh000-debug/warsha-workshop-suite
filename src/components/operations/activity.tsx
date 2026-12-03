import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Input } from "@/components/ui/input";
import { translate as tr } from "@/lib/language";
import { formatDateTime } from "@/lib/format";
import { useFinanceIdentity, useFinanceRead } from "@/lib/projects/identity";
import { readProjectTree } from "@/lib/projects/browse";
import { projectsKey } from "@/lib/projects/api";
import { searchText } from "@/lib/projects/workspace";
import { listCostPriceEvents, costingKey } from "@/lib/piece-cost-api";
import { listAuditorActivity, listAuditLogs } from "@/lib/warsha-api";
import { ACTION_LABELS } from "@/lib/team-activity";
import {
  cashCategories,
  useOperations,
  type Movement,
} from "@/lib/workshop-operations";

type Row = {
  title: string;
  ref: string;
  detail: string;
  at: string;
  day: string;
  href: string;
};
const cairoDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Cairo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const dayOf = (at: string) => cairoDay.format(new Date(at));
const kindLabels: Record<Movement["kind"], string> = {
  cash: "حركة خزنة",
  order: "أمر شراء",
  receipt: "تسجيل استلام",
  invoice: "فاتورة مورد",
  supplier: "الموردين",
  jotun: "حساب جوتن",
  offer: "عرض مورد",
  material: "الخامات",
  spec: "نسخة المنتج",
};

function source(e: Movement) {
  if (e.cash !== undefined) return "/treasury#" + e.id;
  switch (e.kind) {
    case "order":
    case "receipt":
    case "invoice":
      return "/purchases#" + (e.invoice ?? e.order ?? e.id);
    case "supplier":
      return "/suppliers#" + e.vendor;
    case "jotun":
      return "/projects/jotun-account#" + e.id;
    case "spec":
      return "/price-list#" + e.id;
    case "offer":
      return "/cost-materials#" + e.id;
    default:
      return "/cost-materials#" + (e.material ?? e.id);
  }
}
function Register({
  rows,
  partial = false,
}: {
  rows: Row[];
  partial?: boolean;
}) {
  const [term, setTerm] = useState(""),
    [from, setFrom] = useState(""),
    [until, setUntil] = useState("");
  const matches = rows
    .filter(
      (r) =>
        (!from || r.day >= from) &&
        (!until || r.day <= until) &&
        searchText([r.title, r.ref, r.detail].join(" ")).includes(
          searchText(term),
        ),
    )
    .sort((a, b) => b.at.localeCompare(a.at));
  return (
    <section className="mt-5 space-y-3">
      <h2 className="text-lg font-bold">{tr("سجل العمليات")}</h2>
      <div className="grid gap-2 sm:grid-cols-3">
        <label>
          {tr("بحث بالمشروع أو المرجع أو الموظف")}
          <Input value={term} onChange={(e) => setTerm(e.target.value)} />
        </label>
        <label>
          {tr("من تاريخ")}
          <Input
            type="date"
            value={from}
            max={until || undefined}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label>
          {tr("إلى تاريخ")}
          <Input
            type="date"
            value={until}
            min={from || undefined}
            onChange={(e) => setUntil(e.target.value)}
          />
        </label>
      </div>
      {partial && (
        <p role="status">{tr("بعض مصادر السجل غير متاحة حاليًا.")}</p>
      )}
      {matches.length === 0 && <p>{tr("لا توجد حركات مطابقة.")}</p>}
      <ul className="divide-y divide-border">
        {matches.map((r) => (
          <li className="break-words py-2" key={r.href + r.at + r.ref}>
            <a className="font-bold underline" href={r.href}>
              {r.title} · {r.ref}
            </a>
            <p className="text-sm">{r.detail}</p>
            <time className="text-xs" dateTime={r.at}>
              {formatDateTime(r.at)}
            </time>
          </li>
        ))}
      </ul>
    </section>
  );
}
export function AuditRegister({ company }: { company: string }) {
  const audit = useQuery({
    queryKey: ["operations-auditor", company],
    queryFn: () => listAuditorActivity(company),
  });
  return (
    <Register
      partial={audit.isError}
      rows={(audit.data ?? []).map((e) => ({
        title: tr(ACTION_LABELS[e.action] ?? e.action),
        ref: e.entity,
        detail: e.actor_email ?? "",
        day: dayOf(e.created_at),
        at: e.created_at,
        href: "/audit#audit-" + e.id,
      }))}
    />
  );
}
export function FinanceRegister({
  company,
  owner,
}: {
  company: string;
  owner: boolean;
}) {
  const { token } = useFinanceIdentity();
  const s = useOperations(company);
  const key = projectsKey(company, "tree", "root"),
    pricesKey = costingKey(company, "events");
  const treeQuery = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => readProjectTree(company, null, signal),
  });
  const pricesQuery = useQuery({
    queryKey: pricesKey,
    queryFn: ({ signal }) => listCostPriceEvents(company, signal),
  });
  const tree = useFinanceRead(treeQuery, key),
    prices = useFinanceRead(pricesQuery, pricesKey);
  const audit = useQuery({
    queryKey: ["operations-owner-audit", company],
    queryFn: () => listAuditLogs(company),
    enabled: owner,
  });
  if (!token || tree.denied || prices.denied)
    return <p role="status">{tr("جارٍ التحقق من صلاحية عرض البيانات.")}</p>;
  const rows: Row[] = s.events.map((e) => {
    const order = s.orders.find((o) => o.id === e.order),
      project = tree.data?.find((p) => p.id === e.project);
    return {
      title: tr(cashCategories[e.category ?? ""] ?? kindLabels[e.kind]),
      ref: e.ref,
      detail: [
        project?.name ?? order?.projectName,
        order?.ref,
        s.vendors.find((v) => v.id === e.vendor)?.name,
        e.note,
        e.actor,
      ]
        .filter(Boolean)
        .join(" · "),
      day: e.day,
      at: e.at,
      href: source(e),
    };
  });
  for (const p of tree.data ?? [])
    rows.push({
      title: tr("المشاريع"),
      ref: p.name,
      detail: tr("الإصدار") + " " + p.version,
      day: dayOf(p.updated_at),
      at: p.updated_at,
      href: "/projects?project=" + p.id,
    });
  for (const e of prices.data ?? [])
    if (!s.events.some((m) => m.priceEventId === e.id))
      rows.push({
        title: tr("سجل تغيّر الأسعار"),
        ref: e.entity_key,
        detail: "",
        at: e.created_at,
        day: dayOf(e.created_at),
        href: "/price-changes#price-" + e.id,
      });
  if (owner)
    for (const e of audit.data ?? [])
      rows.push({
        title: tr(ACTION_LABELS[e.action] ?? e.action),
        ref: e.entity,
        detail: e.actor_email ?? "",
        day: dayOf(e.created_at),
        at: e.created_at,
        href: "/audit#audit-" + e.id,
      });
  return (
    <Register
      rows={rows}
      partial={
        treeQuery.isError || pricesQuery.isError || (owner && audit.isError)
      }
    />
  );
}
