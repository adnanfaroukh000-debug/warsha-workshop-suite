import { useId, useMemo, useState, type ReactNode } from "react";
import { Calculator, Plus, Trash2, Info } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { computePieceCost, parseEgpToPiastres, parseWholeQty } from "@/lib/costing";
import { formatEgp, formatPercent } from "@/lib/format";
import { cn } from "@/lib/utils";

type Line = { key: number; name: string; qty: string; unitCost: string };

const EMPTY_MONEY = { labor: "", packaging: "", transport: "", other: "", price: "" };

// Deterministic illustration only — never saved, never shown as a real record.
const EXAMPLE = {
  lines: [
    { key: 1, name: "خشب زان (متر)", qty: "3", unitCost: "95" },
    { key: 2, name: "دهان لاكيه (لتر)", qty: "1", unitCost: "210" },
    { key: 3, name: "ورق ذهب (دفتر)", qty: "1", unitCost: "150" },
  ],
  money: { labor: "150", packaging: "30", transport: "20", other: "10", price: "1100" },
};

function MoneyField({
  label,
  hint,
  value,
  onChange,
  error,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  error?: boolean;
}) {
  const id = useId();
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs font-semibold">
        {label}
      </Label>
      <div className="relative" dir="ltr">
        <Input
          id={id}
          inputMode="decimal"
          dir="ltr"
          placeholder="0.00"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error || undefined}
          aria-describedby={hint ? `${id}-hint` : undefined}
          className={cn("num pr-12 text-left", error && "border-destructive focus-visible:ring-destructive")}
        />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">
          ج.م
        </span>
      </div>
      {hint && (
        <p id={`${id}-hint`} className="text-[11px] text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}

export function CostCalculatorDialog({ trigger }: { trigger?: ReactNode }) {
  const [lines, setLines] = useState<Line[]>([{ key: 1, name: "", qty: "", unitCost: "" }]);
  const [money, setMoney] = useState(EMPTY_MONEY);
  const [nextKey, setNextKey] = useState(2);

  const parsed = useMemo(() => {
    const lineErrors = lines.map((l) => {
      const blank = l.qty.trim() === "" && l.unitCost.trim() === "";
      return {
        qty: !blank && parseWholeQty(l.qty) === null,
        unitCost: !blank && parseEgpToPiastres(l.unitCost) === null,
      };
    });
    const m = (v: string) => (v.trim() === "" ? 0 : parseEgpToPiastres(v));
    const moneyParsed = {
      labor: m(money.labor),
      packaging: m(money.packaging),
      transport: m(money.transport),
      other: m(money.other),
      price: m(money.price),
    };
    const moneyErrors = Object.fromEntries(Object.entries(moneyParsed).map(([k, v]) => [k, v === null])) as Record<
      keyof typeof moneyParsed,
      boolean
    >;
    const hasError = lineErrors.some((e) => e.qty || e.unitCost) || Object.values(moneyErrors).some(Boolean);
    const result = hasError
      ? null
      : computePieceCost({
          materials: lines
            .filter((l) => l.qty.trim() !== "" || l.unitCost.trim() !== "")
            .map((l) => ({ qtyPerPiece: parseWholeQty(l.qty)!, unitCostPiastres: parseEgpToPiastres(l.unitCost)! })),
          laborPiastres: moneyParsed.labor!,
          packagingPiastres: moneyParsed.packaging!,
          transportPiastres: moneyParsed.transport!,
          otherOverheadPiastres: moneyParsed.other!,
          sellingPricePiastres: moneyParsed.price!,
        });
    return { lineErrors, moneyErrors, result };
  }, [lines, money]);

  const updateLine = (key: number, patch: Partial<Line>) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const r = parsed.result;
  const loss = r !== null && r.expectedProfitPiastres < 0;

  return (
    <Dialog>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button>
            <Calculator className="h-4 w-4" aria-hidden="true" />
            حاسبة تكلفة القطعة
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] max-w-3xl overflow-y-auto p-0">
        <DialogHeader className="border-b border-border px-6 pb-4 pt-6">
          <DialogTitle className="text-lg font-extrabold">حاسبة تكلفة القطعة</DialogTitle>
          <DialogDescription className="flex items-start gap-1.5 text-xs">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-terracotta" aria-hidden="true" />
            حاسبة محلية للتجربة فقط — لا تُحفظ أي بيانات ولا تُنشئ منتجاً. الكميات بوحدات صحيحة، والمبالغ بالجنيه المصري.
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-6 px-6 py-5 md:grid-cols-[1fr_260px]">
          <div className="space-y-6">
            <fieldset className="space-y-3">
              <legend className="mb-2 text-sm font-bold">١. الخامات المستخدمة في القطعة الواحدة</legend>
              {lines.map((l, i) => (
                <div key={l.key} className="grid grid-cols-[1fr_72px_96px_auto] items-end gap-2">
                  <div className="space-y-1.5">
                    <Label htmlFor={`m-name-${l.key}`} className="text-xs font-semibold">
                      الخامة {i + 1}
                    </Label>
                    <Input
                      id={`m-name-${l.key}`}
                      placeholder="مثال: خشب زان"
                      value={l.name}
                      onChange={(e) => updateLine(l.key, { name: e.target.value })}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`m-qty-${l.key}`} className="text-xs font-semibold">
                      الكمية
                    </Label>
                    <Input
                      id={`m-qty-${l.key}`}
                      inputMode="numeric"
                      dir="ltr"
                      placeholder="0"
                      value={l.qty}
                      onChange={(e) => updateLine(l.key, { qty: e.target.value })}
                      aria-invalid={parsed.lineErrors[i]?.qty || undefined}
                      className={cn("num text-start", parsed.lineErrors[i]?.qty && "border-destructive")}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`m-cost-${l.key}`} className="text-xs font-semibold">
                      سعر الوحدة
                    </Label>
                    <Input
                      id={`m-cost-${l.key}`}
                      inputMode="decimal"
                      dir="ltr"
                      placeholder="0.00"
                      value={l.unitCost}
                      onChange={(e) => updateLine(l.key, { unitCost: e.target.value })}
                      aria-invalid={parsed.lineErrors[i]?.unitCost || undefined}
                      className={cn("num text-start", parsed.lineErrors[i]?.unitCost && "border-destructive")}
                    />
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`حذف الخامة ${i + 1}`}
                    disabled={lines.length === 1}
                    onClick={() => setLines((prev) => prev.filter((x) => x.key !== l.key))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  setLines((prev) => [...prev, { key: nextKey, name: "", qty: "", unitCost: "" }]);
                  setNextKey((k) => k + 1);
                }}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                إضافة خامة
              </Button>
              {parsed.lineErrors.some((e) => e.qty || e.unitCost) && (
                <p role="alert" className="text-xs font-medium text-destructive">
                  الكمية يجب أن تكون عدداً صحيحاً، والسعر رقماً بحد أقصى منزلتين عشريتين.
                </p>
              )}
            </fieldset>

            <fieldset className="grid gap-4 sm:grid-cols-2">
              <legend className="mb-2 text-sm font-bold">٢. المصنعية والمصاريف المحمّلة على القطعة</legend>
              <MoneyField
                label="المصنعية (أجر العمالة)"
                value={money.labor}
                onChange={(v) => setMoney((s) => ({ ...s, labor: v }))}
                error={parsed.moneyErrors.labor}
              />
              <MoneyField
                label="التغليف"
                value={money.packaging}
                onChange={(v) => setMoney((s) => ({ ...s, packaging: v }))}
                error={parsed.moneyErrors.packaging}
              />
              <MoneyField
                label="النقل"
                value={money.transport}
                onChange={(v) => setMoney((s) => ({ ...s, transport: v }))}
                error={parsed.moneyErrors.transport}
              />
              <MoneyField
                label="مصاريف أخرى"
                value={money.other}
                onChange={(v) => setMoney((s) => ({ ...s, other: v }))}
                error={parsed.moneyErrors.other}
              />
            </fieldset>

            <fieldset>
              <legend className="mb-2 text-sm font-bold">٣. سعر البيع المقترح</legend>
              <MoneyField
                label="سعر بيع القطعة"
                hint="يُستخدم لحساب الربح المتوقع فقط، وليس ربحاً محققاً."
                value={money.price}
                onChange={(v) => setMoney((s) => ({ ...s, price: v }))}
                error={parsed.moneyErrors.price}
              />
            </fieldset>
          </div>

          <aside aria-live="polite" className="h-fit rounded-xl border border-border bg-muted/50 p-4 md:sticky md:top-0">
            <div className="mb-3 text-sm font-bold">النتيجة للقطعة الواحدة</div>
            <dl className="space-y-2 text-sm">
              <Row label="تكلفة الخامات" value={r ? formatEgp(r.materialsPiastres) : "—"} />
              <Row label="المصنعية" value={r ? formatEgp(r.laborPiastres) : "—"} />
              <Row label="المصاريف المحمّلة" value={r ? formatEgp(r.overheadPiastres) : "—"} />
              <div className="my-2 border-t border-dashed border-border" />
              <Row label="تكلفة القطعة" value={r ? formatEgp(r.unitCostPiastres) : "—"} strong />
              <Row label="سعر البيع" value={r ? formatEgp(r.sellingPricePiastres) : "—"} />
              <div className="my-2 border-t border-dashed border-border" />
              <Row
                label="الربح المتوقع"
                value={r ? formatEgp(r.expectedProfitPiastres) : "—"}
                strong
                tone={loss ? "loss" : "gain"}
              />
              <Row label="هامش الربح" value={r ? formatPercent(r.marginRatio) : "—"} />
            </dl>
            <p className="mt-4 text-[11px] leading-relaxed text-muted-foreground">
              تكلفة القطعة = الخامات + المصنعية + المصاريف. الهامش = الربح ÷ سعر البيع.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => {
                  setLines(EXAMPLE.lines);
                  setMoney(EXAMPLE.money);
                  setNextKey(4);
                }}
              >
                تعبئة مثال توضيحي
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setLines([{ key: nextKey, name: "", qty: "", unitCost: "" }]);
                  setNextKey((k) => k + 1);
                  setMoney(EMPTY_MONEY);
                }}
              >
                مسح
              </Button>
            </div>
          </aside>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function Row({
  label,
  value,
  strong,
  tone,
}: {
  label: string;
  value: string;
  strong?: boolean;
  tone?: "gain" | "loss";
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className={cn("text-muted-foreground", strong && "font-semibold text-foreground")}>{label}</dt>
      <dd
        className={cn(
          "num",
          strong && "text-base font-bold",
          tone === "gain" && "text-primary",
          tone === "loss" && "text-destructive",
        )}
      >
        {value}
      </dd>
    </div>
  );
}
