import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import {
  field,
  useOperations,
  cashCategories,
  cashDirection,
  saveVendor,
  type Vendor,
} from "@/lib/workshop-operations";
import { formatListPrice } from "@/lib/price-list";
import { COST_UNIT_LABELS } from "@/lib/costing";
import { searchText } from "@/lib/projects/workspace";
import { translate as tr } from "@/lib/language";
import { Field, OperationForm } from "./forms";

const profileFields = [
  { name: "address", label: "عنوان المورد" },
  { name: "sells", label: "ما يبيعه المورد" },
  { name: "materials", label: "الخامات التي يورّدها" },
] as const;

export default function Vendors({
  company,
  actor,
}: {
  company: string;
  actor: string;
}) {
  const state = useOperations(company);
  const [q, setQ] = useState(""),
    [editing, setEditing] = useState<Vendor | null>(null);
  const rows = state.vendors.filter((v) =>
    searchText(
      [
        v.name,
        v.contact,
        ...profileFields.map(({ name }) => v[name]),
        ...state.offers
          .filter((o) => o.vendor === v.id)
          .map((o) => state.materials.find((m) => m.id === o.material)?.name),
      ].join(" "),
    ).includes(searchText(q)),
  );
  return (
    <section className="space-y-4">
      <label className="grid gap-1">
        {tr("بحث عن مورد")}
        <Input type="search" value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <OperationForm
        key={editing?.id ?? "new"}
        company={company}
        title={editing ? "حفظ بيانات المورد" : "إضافة مورد"}
        write={(s, f) =>
          saveVendor(
            s,
            {
              id: editing?.id ?? crypto.randomUUID(),
              name: editing?.id === "jotun" ? "جوتن" : field(f, "name"),
              address: field(f, "address"),
              sells: field(f, "sells"),
              materials: field(f, "materials"),
              contact: field(f, "contact"),
              terms: field(f, "terms"),
            },
            actor,
          )
        }
        after={() => setEditing(null)}
      >
        {editing?.id === "jotun" ? (
          <p>{tr("جوتن")}</p>
        ) : (
          <Field name="name" label="اسم المورد" value={editing?.name ?? ""} />
        )}
        {profileFields.map(({ name, label }) => (
          <Field
            key={name}
            name={name}
            label={label}
            required={false}
            value={editing?.[name] ?? ""}
          />
        ))}
        <Field
          name="contact"
          label="مسؤول التواصل والتليفون"
          required={false}
          value={editing?.contact ?? ""}
        />
        <Field
          name="terms"
          label="شروط السداد"
          required={false}
          value={editing?.terms ?? ""}
        />
        {editing && (
          <Button
            type="button"
            variant="ghost"
            onClick={() => setEditing(null)}
          >
            {tr("إلغاء")}
          </Button>
        )}
      </OperationForm>
      {!rows.length && <p>{tr("لا يوجد مورد مطابق.")}</p>}
      {rows.map((v) => (
        <article
          id={v.id}
          key={v.id}
          className="space-y-2 rounded-md border p-4"
        >
          <h3 className="font-bold">{v.name}</h3>
          <dl className="space-y-1">
            {profileFields.map(({ name, label }) =>
              v[name] ? (
                <div key={name} className="flex flex-wrap gap-x-2 text-sm">
                  <dt className="text-muted-foreground">{tr(label)}</dt>
                  <dd className="min-w-0 break-words">{v[name]}</dd>
                </div>
              ) : null,
            )}
          </dl>
          <p>{[v.contact, v.terms].filter(Boolean).join(" · ")}</p>
          {state.offers.some((offer) => offer.vendor === v.id) && (
            <details>
              <summary>{tr("عروض الخامات المرتبطة بالمورد")}</summary>
              <ul>
                {state.offers
                  .filter((offer) => offer.vendor === v.id)
                  .slice()
                  .reverse()
                  .map((offer) => (
                    <li key={offer.id}>
                      <Link
                        to="/cost-materials"
                        hash={"offers-" + offer.material}
                        className="underline"
                      >
                        {state.materials.find((m) => m.id === offer.material)
                          ?.name ?? offer.ref}
                      </Link>{" "}
                      · {offer.ref} · {formatListPrice(offer.unitPrice)} /{" "}
                      {tr(COST_UNIT_LABELS[offer.unit])} ·{" "}
                      {tr("توريد خلال {0} يوم", offer.lead)}
                    </li>
                  ))}
              </ul>
            </details>
          )}
          <Button variant="outline" onClick={() => setEditing(v)}>
            {tr("تعديل المورد")}
          </Button>
          <details>
            <summary>{tr("كشف فواتير المورد")}</summary>
            <p>
              {tr("المتبقي من الفواتير")} ·{" "}
              {formatListPrice(
                state.invoices
                  .filter((i) => i.vendor === v.id)
                  .reduce((n, i) => n + i.amount - i.paid, 0),
              )}
            </p>
            {state.invoices
              .filter((i) => i.vendor === v.id)
              .map((i) => (
                <p key={i.id}>
                  {i.ref} · {i.due} · {formatListPrice(i.amount - i.paid)}
                </p>
              ))}
            {state.events
              .filter((e) => e.vendor === v.id && e.cash !== undefined)
              .map((e) => (
                <p key={e.id}>
                  {tr(cashCategories[e.category ?? ""] ?? "حركة خزنة")} ·{" "}
                  {e.ref} · {tr(cashDirection(e.cash ?? 0))} ·{" "}
                  {formatListPrice(Math.abs(e.cash ?? 0))}
                </p>
              ))}
          </details>
          {v.id === "jotun" && (
            <Link className="ms-3 underline" to="/projects/jotun-account">
              {tr("حساب جوتن")}
            </Link>
          )}
        </article>
      ))}
    </section>
  );
}
