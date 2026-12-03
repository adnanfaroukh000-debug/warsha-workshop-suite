import { useState } from "react";
import { Ruler } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { COST_UNIT_LABELS, type CostUnit } from "@/lib/costing";
import {
  LENGTH_UNIT_LABELS,
  PART_DIMENSIONS,
  computeGeometryQuantity,
  formatQuantityMicros,
  geometryModeFor,
  type Dim,
  type LengthUnit,
} from "@/lib/wood-geometry";
import { translate as tr, useLanguage } from "@/lib/language";

const DIM_LABELS = ["الطول", "العرض", "السُمك"];
function DimField({
  id,
  label,
  dim,
  onChange,
}: {
  id: string;
  label: string;
  dim: Dim;
  onChange: (d: Dim) => void;
}) {
  useLanguage();
  return (
    <div className="min-w-0">
      <Label htmlFor={id} className="mb-1 block text-xs">
        {tr(label)}
      </Label>
      <div className="flex gap-1">
        <Input
          id={id}
          dir="ltr"
          inputMode="decimal"
          className="min-w-0"
          value={dim.value}
          onChange={(e) => onChange({ ...dim, value: e.target.value })}
        />
        <select
          aria-label={tr("وحدة {0}", tr(label))}
          className="h-10 shrink-0 rounded-md border border-input bg-background px-1 text-sm"
          value={dim.unit}
          onChange={(e) =>
            onChange({ ...dim, unit: e.target.value as LengthUnit })
          }
        >
          {(Object.keys(LENGTH_UNIT_LABELS) as LengthUnit[]).map((u) => (
            <option key={u} value={u}>
              {LENGTH_UNIT_LABELS[u]}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}

/** Dimension + explicit added-waste helper. "استخدام الكمية" only fills the draft quantity. */
export function QuantityHelper({
  unit,
  index,
  onUse,
}: {
  unit: CostUnit;
  index: number;
  onUse: (quantity: string) => void;
}) {
  useLanguage();
  const mode = geometryModeFor(unit);
  const [open, setOpen] = useState(false);
  const blank = (): Dim => ({ value: "", unit: "cm" });
  const [dims, setDims] = useState<Dim[]>([blank(), blank(), blank()]);
  const [board, setBoard] = useState<[Dim, Dim]>([blank(), blank()]);
  const [parts, setParts] = useState("1");
  const [waste, setWaste] = useState("0");
  const [rounding, setRounding] = useState<"fraction" | "whole">("fraction");
  if (!mode)
    return (
      <p className="mt-1 text-[11px] text-muted-foreground">
        {tr("الوحدة «")}
        {tr(COST_UNIT_LABELS[unit])}
        {tr("» تُدخل يدويًا؛ لا تحويل من الأبعاد.")}
      </p>
    );
  const need = PART_DIMENSIONS[mode];
  const result = computeGeometryQuantity({
    mode,
    dims: dims.slice(0, need),
    parts,
    wastePercent: waste,
    board,
    boardRounding: rounding,
  });
  const p = `geo-${index}`;
  if (!open)
    return (
      <Button
        type="button"
        variant="link"
        size="sm"
        className="h-auto min-h-9 px-0 text-xs"
        onClick={() => setOpen(true)}
        aria-expanded={false}
        aria-controls={p}
      >
        <Ruler className="h-3.5 w-3.5" />
        {tr(" حساب الكمية من المقاسات")}
      </Button>
    );
  return (
    <div
      id={p}
      role="group"
      aria-label={tr("حساب كمية الخامة {0} من المقاسات", tr(index + 1))}
      className="mt-2 space-y-3 border-s-2 border-brass bg-muted/40 p-3"
    >
      <p className="text-xs text-muted-foreground">
        {mode === "board"
          ? tr(
              "مقاسات الجزء ومقاس اللوح الفعلي لديك. الناتج تقدير لنسبة المساحة فقط، وليس تخطيط قص أو عائدًا مضمونًا.",
            )
          : tr(
              "مقاسات الجزء الواحد لقطعة نهائية واحدة؛ الناتج بوحدة {0}.",
              tr(COST_UNIT_LABELS[unit]),
            )}
      </p>
      <div className="grid gap-2 sm:grid-cols-3">
        {dims.slice(0, need).map((d, i) => (
          <DimField
            key={i}
            id={`${p}-d${i}`}
            label={tr("{0} الجزء", tr(DIM_LABELS[i]))}
            dim={d}
            onChange={(v) =>
              setDims((all) => all.map((x, j) => (j === i ? v : x)))
            }
          />
        ))}
      </div>
      {mode === "board" && (
        <div className="grid gap-2 sm:grid-cols-2">
          <DimField
            id={`${p}-b0`}
            label={tr("طول اللوح الفعلي")}
            dim={board[0]}
            onChange={(v) => setBoard([v, board[1]])}
          />
          <DimField
            id={`${p}-b1`}
            label={tr("عرض اللوح الفعلي")}
            dim={board[1]}
            onChange={(v) => setBoard([board[0], v])}
          />
        </div>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <div>
          <Label htmlFor={`${p}-parts`} className="mb-1 block text-xs">
            {tr("عدد الأجزاء في القطعة الواحدة")}
          </Label>
          <Input
            id={`${p}-parts`}
            dir="ltr"
            inputMode="numeric"
            value={parts}
            onChange={(e) => setParts(e.target.value)}
          />
        </div>
        <div>
          <Label htmlFor={`${p}-waste`} className="mb-1 block text-xs">
            {tr("هالك مضاف إلى الكمية الأساسية ٪")}
          </Label>
          <Input
            id={`${p}-waste`}
            dir="ltr"
            inputMode="decimal"
            value={waste}
            onChange={(e) => setWaste(e.target.value)}
          />
        </div>
      </div>
      {mode === "board" && (
        <fieldset className="flex flex-wrap gap-4 text-xs">
          <legend className="sr-only">{tr("تقريب الألواح")}</legend>
          <label className="flex min-h-9 items-center gap-2">
            <input
              type="radio"
              name={`${p}-round`}
              checked={rounding === "fraction"}
              onChange={() => setRounding("fraction")}
            />
            {tr(" كسر لوح تقديري")}
          </label>
          <label className="flex min-h-9 items-center gap-2">
            <input
              type="radio"
              name={`${p}-round`}
              checked={rounding === "whole"}
              onChange={() => setRounding("whole")}
            />
            {tr(" تقريب لأعلى لألواح كاملة")}
          </label>
        </fieldset>
      )}
      <p role="status" aria-live="polite" className="text-sm">
        {result.ok ? (
          <>
            {tr("الكمية = الأساس × (1 + الهالك/100): ")}
            <bdi dir="ltr" className="font-semibold">
              {formatQuantityMicros(result.micros)}
            </bdi>{" "}
            {tr(COST_UNIT_LABELS[unit])}
          </>
        ) : (
          <span className="text-destructive">{result.error}</span>
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          className="min-h-10"
          disabled={!result.ok}
          onClick={() => {
            if (result.ok) {
              onUse(formatQuantityMicros(result.micros));
              setOpen(false);
            }
          }}
        >
          {tr("استخدام الكمية")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="min-h-10"
          onClick={() => setOpen(false)}
        >
          {tr("إغلاق الحاسبة")}
        </Button>
      </div>
    </div>
  );
}
