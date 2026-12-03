import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  field,
  amount,
  header,
  quantity,
  quoteUnit,
  required,
  useOperations,
  type Offer,
} from "@/lib/workshop-operations";
import {
  parseCostQuantity,
  parseEgpToPiastres,
  parseWholeQty,
  COST_UNIT_LABELS,
} from "@/lib/costing";
import { saveCostMaterial } from "@/lib/piece-cost-api";
import { isIsoDate } from "@/lib/supplier/model";
import { todayInCairo } from "@/lib/customer-preview";
import { formatListPrice } from "@/lib/price-list";
import { translate as tr } from "@/lib/language";
import { Button } from "@/components/ui/button";
import { Field, OperationForm } from "./forms";
import { useFinanceIdentity } from "@/lib/projects/identity";

export default function Offers({
  company,
  actor,
}: {
  company: string;
  actor: string;
}) {
  const s = useOperations(company),
    qc = useQueryClient(),
    { token, isCurrent } = useFinanceIdentity();
  const [review, setReview] = useState<{
      offer: Offer;
      version: number;
      previous: number;
    } | null>(null),
    [msg, setMsg] = useState(""),
    [busy, setBusy] = useState(false);
  async function approve() {
    if (!review || busy || !isCurrent(token)) return;
    const o = review.offer,
      m = s.materials.find((m) => m.id === o.material);
    if (!m) return;
    setBusy(true);
    try {
      await saveCostMaterial(
        company,
        m.id,
        m.name,
        m.unit,
        o.unitPrice,
        review.version,
      );
      await qc.invalidateQueries({ queryKey: ["piece-costing", company] });
      if (isCurrent(token)) {
        setReview(null);
        setMsg("تم اعتماد سعر الوحدة.");
      }
    } catch {
      setReview(null);
      setMsg("تعذّر الاعتماد. راجع سعر الخامة من جديد.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="mt-5 space-y-3">
      <h2 className="font-bold">{tr("مقارنة عروض الخامات")}</h2>
      {!s.materials.length ? (
        <p>{tr("أضف خامة وحدّد وحدتها أولًا.")}</p>
      ) : (
        <OperationForm
          company={company}
          title="حفظ عرض مورد"
          write={(st, f) => {
            const m = st.materials.find((m) => m.id === field(f, "material")),
              vendor = field(f, "vendor"),
              ref = required(field(f, "ref")),
              day = field(f, "day"),
              lead = parseWholeQty(field(f, "lead")),
              packs = quantity(field(f, "packs")),
              baseMicros = parseCostQuantity(field(f, "base")),
              goods = amount(field(f, "goods")),
              freight = parseEgpToPiastres(field(f, "freight"));
            if (
              !m ||
              !st.vendors.some((v) => v.id === vendor) ||
              !isIsoDate(day) ||
              lead === null ||
              !baseMicros ||
              freight === null
            )
              throw new Error("راجع بيانات عرض المورد.");
            if (st.offers.some((o) => o.vendor === vendor && o.ref === ref))
              throw new Error("عرض المورد مسجل بالفعل.");
            const e = header(actor, ref);
            st.offers.push({
              id: e.id,
              material: m.id,
              vendor,
              ref,
              day,
              lead,
              packs,
              baseMicros,
              goods,
              freight,
              unitPrice: quoteUnit(goods, freight, packs, baseMicros),
              unit: m.unit,
            });
            st.events.push({ ...e, kind: "offer", vendor, material: m.id });
          }}
        >
          <Field
            name="material"
            label="خامة العرض"
            choices={s.materials.map((m) => [
              m.id,
              m.name + " · " + tr(COST_UNIT_LABELS[m.unit]),
            ])}
          />
          <Field
            name="vendor"
            label="مورد العرض"
            choices={s.vendors.map((v) => [v.id, v.name])}
          />
          <Field name="ref" label="مرجع العرض" />
          <Field
            name="day"
            label="تاريخ العرض"
            type="date"
            value={todayInCairo()}
          />
          <Field name="lead" label="مدة التوريد بالأيام" />
          <Field name="packs" label="عدد العبوات" value="1" />
          <Field name="base" label="الكمية بوحدة الخامة في كل عبوة" value="1" />
          <Field name="goods" label="إجمالي ثمن البضاعة بالجنيه" />
          <Field name="freight" label="إجمالي النقل بالجنيه" value="0" />
        </OperationForm>
      )}
      {s.materials.map((m) => {
        const offers = s.offers
          .filter((o) => o.material === m.id)
          .sort((a, b) => a.unitPrice - b.unitPrice);
        return (
          offers.length > 0 && (
            <article
              key={m.id}
              id={"offers-" + m.id}
              className="rounded border p-3"
            >
              <h3>
                {m.name} · {tr(COST_UNIT_LABELS[m.unit])}
              </h3>
              {offers.map((o) => (
                <div key={o.id} id={o.id} className="border-t py-2">
                  <p>
                    {o.ref} · {s.vendors.find((v) => v.id === o.vendor)?.name} ·{" "}
                    {o.day} · {tr("توريد خلال {0} يوم", o.lead)}
                  </p>
                  <p>
                    {tr("سعر الوحدة بالنقل")} · {formatListPrice(o.unitPrice)}
                  </p>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setReview({
                        offer: o,
                        version: m.version,
                        previous: m.price_piastres,
                      });
                      setMsg("");
                    }}
                  >
                    {tr("مراجعة اعتماد العرض")}
                  </Button>
                </div>
              ))}
            </article>
          )
        );
      })}
      {review && (
        <div className="space-y-2 rounded border p-3">
          <p>
            {tr("سعر الوحدة الحالي")} · {formatListPrice(review.previous)} ·
            {tr("سعر الوحدة المقترح")} ·{" "}
            {formatListPrice(review.offer.unitPrice)}
          </p>
          <Button disabled={busy} onClick={() => void approve()}>
            {tr("اعتماد سعر الوحدة")}
          </Button>{" "}
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => setReview(null)}
          >
            {tr("إلغاء")}
          </Button>
        </div>
      )}
      {msg && <p role="status">{tr(msg)}</p>}
    </section>
  );
}
