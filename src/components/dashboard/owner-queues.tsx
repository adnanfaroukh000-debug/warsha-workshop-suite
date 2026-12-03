import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { translate as tr } from "@/lib/language";
import { todayInCairo } from "@/lib/customer-preview";
import { formatListPrice } from "@/lib/price-list";
import { readProjectTree } from "@/lib/projects/browse";
import { projectsKey } from "@/lib/projects/api";
import { useFinanceIdentity, useFinanceRead } from "@/lib/projects/identity";
import { useOperations } from "@/lib/workshop-operations";

function Queue({
  title,
  items,
  unavailable = false,
}: {
  title: string;
  items: ReactNode[] | undefined;
  unavailable?: boolean;
}) {
  return (
    <article className="min-w-0 rounded border bg-card p-4">
      <h3 className="font-bold">
        {tr(title)} <bdi>{items?.length ?? "—"}</bdi>
      </h3>
      {unavailable ? (
        <p role="status">{tr("تعذّر تحديث مواعيد التسليم.")}</p>
      ) : items === undefined ? (
        <p role="status">{tr("جارٍ تحميل المشاريع…")}</p>
      ) : items.length > 0 ? (
        <ul className="mt-2 space-y-2 break-words">{items}</ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          {tr("لا توجد بنود للمتابعة.")}
        </p>
      )}
    </article>
  );
}
export function OwnerQueues({ company }: { company: string }) {
  const { token } = useFinanceIdentity(),
    s = useOperations(company),
    key = projectsKey(company, "tree", "root");
  const q = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => readProjectTree(company, null, signal),
    retry: false,
  });
  const tree = useFinanceRead(q, key);
  if (!token || tree.denied) return null;
  const today = todayInCairo(),
    end = new Date(today + "T00:00:00Z");
  end.setUTCDate(end.getUTCDate() + 6);
  const last = end.toISOString().slice(0, 10);
  const invoices = s.invoices
    .filter((i) => i.amount > i.paid && i.due <= today)
    .sort((a, b) => a.due.localeCompare(b.due));
  const orders = s.orders.filter((o) => o.quantity > o.received);
  const deliveries = tree.data
    ?.filter(
      (p) =>
        p.due && p.due >= today && p.due <= last && p.stage !== "تم التسليم",
    )
    .sort((a, b) => a.due!.localeCompare(b.due!));
  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold">{tr("متابعة اليوم")}</h2>
      {q.isError && deliveries && (
        <p role="status">{tr("تعذّر تحديث مواعيد التسليم.")}</p>
      )}
      <div className="grid gap-3 md:grid-cols-3">
        <Queue
          title="فواتير الموردين المستحقة"
          items={invoices.map((i) => (
            <li key={i.id}>
              <a
                className="underline"
                href={
                  (i.order ? "/purchases#" : "/projects/jotun-account#") + i.id
                }
              >
                {i.ref} · {s.vendors.find((v) => v.id === i.vendor)?.name} ·{" "}
                {formatListPrice(i.amount - i.paid)}
              </a>
            </li>
          ))}
        />
        <Queue
          title="أوامر تنتظر الاستلام"
          items={orders.map((o) => (
            <li key={o.id}>
              <a className="underline" href={"/purchases#" + o.id}>
                {o.ref} · {o.item} · {tr("متبقي {0}", o.quantity - o.received)}
              </a>
            </li>
          ))}
        />
        <Queue
          title="تسليمات الأيام السبعة القادمة"
          unavailable={q.isError && !deliveries}
          items={deliveries?.map((p) => (
            <li key={p.id}>
              <Link
                className="underline"
                to="/projects"
                search={{ project: p.id }}
              >
                {p.name} · {p.due}
              </Link>
            </li>
          ))}
        />
      </div>
    </section>
  );
}
