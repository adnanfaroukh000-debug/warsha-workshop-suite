import { useEffect, useRef, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  COST_UNIT_LABELS,
  EXPENSE_LABELS,
  computeDetailedCost,
  emptyCostExpenses,
  parseCostQuantity,
  type CostExpenses,
} from "@/lib/costing";
import { parseListPrice } from "@/lib/price-list-prices";
import { formatListPrice } from "@/lib/price-list";
import { FictionalPriceNotice } from "./fictional-price-notice";
import {
  savePieceRecipe,
  type CostMaterial,
  type PieceRecipe,
  type RecipeLine,
} from "@/lib/piece-cost-api";

export function PieceCostEditor({
  companyId,
  itemKey,
  name,
  sellingPrice,
  materials,
  recipe,
  onClose,
  onSaved,
  onRefresh,
  readOnly = false,
  dataUnavailable = false,
}: {
  companyId: string;
  itemKey: number;
  name: string;
  sellingPrice: number;
  materials: CostMaterial[];
  recipe?: PieceRecipe | undefined;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onRefresh: () => Promise<void>;
  readOnly?: boolean;
  dataUnavailable?: boolean;
}) {
  const [lines, setLines] = useState(() =>
    (recipe?.lines ?? []).map((l) => ({
      id: l.material_id,
      quantity: String(l.quantity_micros / 1_000_000),
      version: l.material_version,
    })),
  );
  const [money, setMoney] = useState(
    () =>
      Object.fromEntries(
        Object.entries(recipe?.expenses ?? emptyCostExpenses()).map(([k, v]) => [
          k,
          String(v / 100),
        ]),
      ) as Record<keyof CostExpenses, string>,
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [committed, setCommitted] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  let total: number | null = null;
  let parsedLines: RecipeLine[] = [];
  let expenses = emptyCostExpenses();
  try {
    expenses = Object.fromEntries(
      Object.entries(money).map(([k, v]) => {
        const p = parseListPrice(v);
        if (p === null) throw new Error();
        return [k, p];
      }),
    ) as CostExpenses;
    parsedLines = lines.map((l) => {
      const m = materials.find((m) => m.id === l.id);
      const q = parseCostQuantity(l.quantity);
      if (!m || q === null) throw new Error();
      return {
        material_id: m.id,
        unit: m.unit,
        material_version: l.version,
        quantity_micros: q,
        price_piastres: m.price_piastres,
      };
    });
    if (new Set(parsedLines.map((l) => l.material_id)).size !== parsedLines.length)
      throw new Error();
    total = computeDetailedCost(
      parsedLines.map((l) => ({
        quantity_micros: l.quantity_micros,
        price_piastres: l.price_piastres ?? 0,
      })),
      expenses,
    );
  } catch {
    total = null;
  }
  async function save() {
    if (total === null || pending || conflict || committed || readOnly || dataUnavailable) return;
    setPending(true);
    setError("");
    try {
      const saved = await savePieceRecipe(
        companyId,
        itemKey,
        recipe?.version ?? 0,
        parsedLines,
        expenses,
      );
      if (!mounted.current) return;
      setCommitted(true);
      if (saved.snapshot_total_piastres !== total)
        throw new Error("تعذّر تأكيد الحساب؛ حدّث التفاصيل");
      try {
        await onSaved();
      } catch {
        if (mounted.current) setError("تم حفظ التفاصيل، لكن تعذّر تحديث القائمة؛ حدّث التفاصيل دون تكرار الحفظ.");
        return;
      }
      if (mounted.current) onClose();
    } catch (e) {
      if (mounted.current) {
        setError(e instanceof Error ? e.message : "تعذّر الحفظ");
        setConflict(e instanceof Error && "code" in e && e.code === "CONFLICT");
      }
    } finally {
      if (mounted.current) setPending(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) onClose();
      }}
    >
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>تفاصيل تكلفة القطعة</DialogTitle>
          <DialogDescription>
            <bdi dir="ltr">{name}</bdi> — جميع الكميات والمصاريف لقطعة واحدة
          </DialogDescription>
        </DialogHeader>
        <FictionalPriceNotice />
        {dataUnavailable && <p role="alert" className="text-sm text-destructive">بيانات التفاصيل غير متاحة أو جارٍ تحديثها؛ الحفظ معطّل مؤقتًا والتعديلات محفوظة هنا.</p>}
        {readOnly && (
          <p role="status" className="banner-warm px-3 py-2 text-sm font-semibold">
            DEMO · أرقام خيالية للمعاينة، ليست قائمة أسعارك
          </p>
        )}
        <div className="grid grid-cols-2 gap-3 border-y border-border py-4">
          <div>
            <p className="text-xs text-muted-foreground">سعر البيع شامل الربح</p>
            <bdi className="mt-1 block font-bold" dir="ltr">
              {formatListPrice(sellingPrice)}
            </bdi>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">تكلفة القطعة بدون الربح</p>
            <bdi className="mt-1 block font-bold text-primary" dir="ltr">
              {!recipe && lines.length === 0 && total === 0
                ? "لم تُحسب بعد"
                : total === null ? "—" : formatListPrice(total)}
            </bdi>
          </div>
        </div>
        {recipe && (
          <p className="text-xs text-muted-foreground">
            التكلفة المحفوظة سابقًا:{" "}
            <bdi dir="ltr">{formatListPrice(recipe.snapshot_total_piastres)}</bdi>
            {recipe.materials_changed &&
              " — تغيّرت بيانات خامات منذ الحفظ؛ الحساب الحالي مستقل عن اللقطة المحفوظة."}
          </p>
        )}
        <fieldset disabled={pending || readOnly} className="space-y-3">
          <legend className="mb-3 font-semibold">الخامات — الكمية من الوحدة المحددة فقط</legend>
          {lines.map((line, i) => {
            const m = materials.find((m) => m.id === line.id);
            return (
              <div key={i} className="grid grid-cols-[minmax(0,1fr)_100px_36px] items-end gap-2">
                <div>
                  <Label className="mb-1.5 block text-xs">الخامة {i + 1}</Label>
                  <Select
                    value={line.id}
                    onValueChange={(id) => {
                      const m = materials.find((m) => m.id === id);
                      setLines((v) =>
                        v.map((l, index) =>
                          index === i ? { ...l, id, version: m?.version ?? 0 } : l,
                        ),
                      );
                    }}
                  >
                    <SelectTrigger aria-label={`الخامة ${i + 1}`}>
                      <SelectValue placeholder="اختر الخامة" />
                    </SelectTrigger>
                    <SelectContent>
                      {materials.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.name} · {COST_UNIT_LABELS[m.unit]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {m && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      <bdi dir="ltr">{formatListPrice(m.price_piastres)}</bdi> /{" "}
                      {COST_UNIT_LABELS[m.unit]}
                    </p>
                  )}
                </div>
                <div>
                  <Label htmlFor={`qty-${i}`} className="mb-1.5 block text-xs">
                    الكمية {m ? `(${COST_UNIT_LABELS[m.unit]})` : ""}
                  </Label>
                  <Input
                    id={`qty-${i}`}
                    aria-label={`كمية الخامة ${i + 1}`}
                    dir="ltr"
                    inputMode="decimal"
                    value={line.quantity}
                    onChange={(e) =>
                      setLines((v) =>
                        v.map((l, index) => (index === i ? { ...l, quantity: e.target.value } : l)),
                      )
                    }
                    aria-invalid={parseCostQuantity(line.quantity) === null}
                  />
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`حذف الخامة ${i + 1}`}
                  onClick={() => setLines((v) => v.filter((_, index) => index !== i))}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            );
          })}
          <Button
            variant="outline"
            size="sm"
            disabled={!materials.length || lines.length >= 100}
            onClick={() => setLines((v) => [...v, { id: "", quantity: "1", version: 0 }])}
          >
            <Plus className="h-4 w-4" />
            إضافة خامة
          </Button>
          {!materials.length && (
            <p className="text-xs text-muted-foreground">
              لم تُضف خامات إلى دليل تكلفة الخامات بعد.
            </p>
          )}
        </fieldset>
        <fieldset disabled={pending || readOnly} className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-3 font-semibold">المصنعية والمصاريف — ج.م لكل قطعة</legend>
          {Object.entries(EXPENSE_LABELS).map(([k, label]) => (
            <div key={k}>
              <Label htmlFor={`expense-${k}`} className="mb-1.5 block text-xs">
                {label}
              </Label>
              <Input
                id={`expense-${k}`}
                aria-label={label}
                inputMode="decimal"
                dir="ltr"
                value={money[k as keyof CostExpenses]}
                onChange={(e) => setMoney((v) => ({ ...v, [k]: e.target.value }))}
              />
            </div>
          ))}
        </fieldset>
        <p className="text-xs text-muted-foreground">
          التشطيب والإكسسوارات المدرجة ضمن الخامات لا تُدخل مرة ثانية في المصاريف. الكميات حتى 6
          منازل عشرية؛ لا تحويل بين اللوح والمتر.
        </p>
        {total === null && (
          <p role="alert" className="text-sm text-destructive">
            تحقق من الخامات والكميات الموجبة والمبالغ؛ حد التكلفة 100,000,000 ج.م.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {readOnly ? (
          <p className="text-sm text-brass">
            بيانات خيالية للقراءة فقط — الحفظ يتطلب تسجيل الدخول وعضوية مالية.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button disabled={pending || total === null || conflict || committed || dataUnavailable} onClick={() => void save()}>
              {pending ? "جارٍ الحفظ…" : "حفظ تفاصيل التكلفة"}
            </Button>
            {(conflict || committed) && (
              <Button variant="outline" disabled={pending} onClick={async () => {
                setPending(true);
                try { await onRefresh(); if (mounted.current) onClose(); }
                catch { if (mounted.current) setError("تعذّر تحديث التفاصيل؛ احتفظنا بالتعديلات، حاول مرة أخرى."); }
                finally { if (mounted.current) setPending(false); }
              }}>
                تحديث التفاصيل
              </Button>
            )}
            <Button variant="ghost" disabled={pending} onClick={onClose}>
              إلغاء
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
