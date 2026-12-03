import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { translate as tr } from "@/lib/language";
import { formatListPrice } from "@/lib/price-list";
import {
  MAX_LINES,
  parseQuantity,
  type PdfCandidate,
  type ProjectDraft,
  type ProjectPreview,
  type ProjectRevision,
} from "@/lib/projects/model";

type Props = {
  candidates: PdfCandidate[];
  pieces: { key: number; name: string }[];
  draft: ProjectDraft;
  update: (fn: (d: ProjectDraft) => ProjectDraft) => void;
};

function Candidate({
  row,
  pieces,
  onAdd,
}: {
  row: PdfCandidate;
  pieces: Props["pieces"];
  onAdd: (key: number, quantity: string) => void;
}) {
  const [key, setKey] = useState("");
  const [qty, setQty] = useState(row.quantity);
  return (
    <li className="grid gap-2 border-b py-2 sm:grid-cols-2">
      <p className="sm:col-span-2">
        {tr("صفحة {0}", row.page)} · <bdi>{row.text}</bdi>
      </p>
      <select
        aria-label={tr("مطابقة القطعة")}
        className="min-h-11 rounded border bg-background px-2"
        value={key}
        onChange={(e) => setKey(e.target.value)}
      >
        <option value="">{tr("اختر قطعة")}</option>
        {pieces.map((p) => (
          <option key={p.key} value={p.key}>
            {p.name}
          </option>
        ))}
      </select>
      <Input
        aria-label={tr("الكمية المقترحة")}
        value={qty}
        inputMode="numeric"
        onChange={(e) => setQty(e.target.value)}
      />
      <Button
        type="button"
        variant="outline"
        disabled={!key || !parseQuantity(qty)}
        onClick={() => onAdd(Number(key), qty)}
      >
        {tr("إضافة البند المحدد")}
      </Button>
    </li>
  );
}
export function PdfLines({ candidates, pieces, draft, update }: Props) {
  const available = pieces.filter(
    (p) => !draft.lines.some((l) => l.item_key === p.key),
  );
  return (
    <fieldset className="rounded border p-3">
      <legend>{tr("بنود PDF المقترحة")}</legend>
      <ul>
        {candidates.map((row, i) => (
          <Candidate
            key={row.page + "-" + row.text + "-" + i}
            row={row}
            pieces={draft.lines.length < MAX_LINES ? available : []}
            onAdd={(key, qty) => {
              if (
                !available.some((p) => p.key === key) ||
                draft.lines.length >= MAX_LINES
              )
                return;
              update((d) => ({
                ...d,
                candidates: (d.candidates ?? []).filter((_, j) => j !== i),
                lines: [
                  ...d.lines,
                  { item_key: key, quantity: qty, cost_source: null },
                ],
              }));
            }}
          />
        ))}
      </ul>
    </fieldset>
  );
}

export function RevisionDifference({
  previous,
  next,
}: {
  previous: ProjectRevision;
  next: ProjectPreview;
}) {
  const oldRows = new Map(
    previous.lines.map((l) => [l.item_key + ":" + (l.specId ?? ""), l]),
  );
  const newRows = new Map(
    next.lines.map((l) => [l.item_key + ":" + (l.specId ?? ""), l]),
  );
  function delta(a: number | null, b: number | null) {
    if (a === null || b === null) return tr("غير مكتمل");
    return (b > a ? "+" : b < a ? "−" : "") + formatListPrice(Math.abs(b - a));
  }
  return (
    <section
      className="space-y-2 rounded border p-3"
      aria-label={tr("مقارنة الإصدارات")}
    >
      <h4 className="font-semibold">
        {tr("مقارنة الإصدار {0} بالإصدار المقترح", previous.version)}
      </h4>
      <p>
        {tr("فرق التكلفة")} ·{" "}
        <bdi>
          {delta(previous.cost_total_piastres, next.cost_total_piastres)}
        </bdi>{" "}
        · {tr("فرق البيع")} ·{" "}
        <bdi>
          {delta(previous.selling_total_piastres, next.selling_total_piastres)}
        </bdi>
      </p>
      <ul>
        {[...new Set([...oldRows.keys(), ...newRows.keys()])].map((key) => {
          const a = oldRows.get(key),
            b = newRows.get(key);
          return (
            <li key={key} className="border-t py-2">
              <strong>
                {[b?.name ?? a?.name, b?.specification ?? a?.specification]
                  .filter(Boolean)
                  .join(" · ")}
              </strong>{" "}
              ·{" "}
              {tr("الكمية من {0} إلى {1}", a?.quantity ?? 0, b?.quantity ?? 0)}{" "}
              · {tr("فرق التكلفة")}{" "}
              <bdi>
                {delta(
                  a ? a.line_cost_piastres : 0,
                  b ? b.line_cost_piastres : 0,
                )}
              </bdi>{" "}
              · {tr("فرق البيع")}{" "}
              <bdi>
                {delta(
                  a ? a.line_selling_piastres : 0,
                  b ? b.line_selling_piastres : 0,
                )}
              </bdi>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
