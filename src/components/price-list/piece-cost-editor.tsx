import { useEffect, useRef, useState } from "react";
import { Copy, Plus, Trash2 } from "lucide-react";
import { QuantityHelper } from "./quantity-helper";
import {
  RouteLeaveGuard,
  UnsavedChangesDialog,
} from "@/components/app/unsaved-guard";
import { copyRecipeToDraft } from "@/lib/recipe-copy";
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
import { translate as tr, useLanguage } from "@/lib/language";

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
  copySources = [],
}: {
  companyId: string;
  itemKey: number;
  name: string;
  /** null = no selling price set yet; never shown as 0 */
  sellingPrice: number | null;
  materials: CostMaterial[];
  recipe?: PieceRecipe | undefined;
  onClose: () => void;
  onSaved: () => Promise<void>;
  onRefresh: () => Promise<void>;
  readOnly?: boolean;
  dataUnavailable?: boolean;
  /** Saved detailed recipes of OTHER pieces in the same company */
  copySources?: { key: number; name: string; recipe: PieceRecipe }[];
}) {
  useLanguage();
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
        Object.entries(recipe?.expenses ?? emptyCostExpenses()).map(
          ([k, v]) => [k, String(v / 100)],
        ),
      ) as Record<keyof CostExpenses, string>,
  );
  const [initial] = useState(() => JSON.stringify([lines, money]));
  // Save always targets the version this draft was built from; a newer server version never gets adopted silently.
  const [baseVersion] = useState(() => recipe?.version ?? 0);
  const remoteChanged = (recipe?.version ?? 0) !== baseVersion;
  const dirty = !readOnly && JSON.stringify([lines, money]) !== initial;
  const [prompt, setPrompt] = useState(false);
  const [copyKey, setCopyKey] = useState("");
  const [copyConfirm, setCopyConfirm] = useState<number | null>(null);
  const [copied, setCopied] = useState<{
    name: string;
    skipped: string[];
  } | null>(null);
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
    if (
      new Set(parsedLines.map((l) => l.material_id)).size !== parsedLines.length
    )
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
  function requestClose() {
    if (pending) return;
    if (dirty && !committed) setPrompt(true);
    else onClose();
  }
  const copyLocked = pending || committed || dataUnavailable || readOnly;
  function applyCopy(key: number) {
    if (copyLocked) return;
    const source = copySources.find((c) => c.key === key);
    if (!source) return;
    const draft = copyRecipeToDraft(source.recipe, materials, companyId);
    setLines(draft.lines);
    setMoney(draft.money);
    setCopied({ name: source.name, skipped: draft.skipped });
    setCopyConfirm(null);
  }
  async function save() {
    if (
      total === null ||
      pending ||
      conflict ||
      committed ||
      readOnly ||
      dataUnavailable ||
      remoteChanged
    )
      return;
    setPending(true);
    setError("");
    try {
      const saved = await savePieceRecipe(
        companyId,
        itemKey,
        baseVersion,
        parsedLines,
        expenses,
      );
      if (!mounted.current) return;
      setCommitted(true);
      if (saved.snapshot_total_piastres !== total)
        throw new Error(tr("تعذّر تأكيد الحساب؛ حدّث التفاصيل"));
      try {
        await onSaved();
      } catch {
        if (mounted.current)
          setError(
            tr(
              "تم حفظ التفاصيل، لكن تعذّر تحديث القائمة؛ حدّث التفاصيل دون تكرار الحفظ.",
            ),
          );
        return;
      }
      if (mounted.current) onClose();
    } catch (e) {
      if (mounted.current) {
        setError(e instanceof Error ? e.message : tr("تعذّر الحفظ"));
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
        if (!open) requestClose();
      }}
    >
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>{tr("تفاصيل تكلفة القطعة")}</DialogTitle>
          <DialogDescription>
            <bdi dir="ltr">{name}</bdi>
            {tr(" — جميع الكميات والمصاريف لقطعة واحدة")}
          </DialogDescription>
        </DialogHeader>
        <FictionalPriceNotice />
        {remoteChanged && !committed && (
          <p role="alert" className="text-sm text-destructive">
            {tr("تغيّرت تفاصيل هذه القطعة المحفوظة (الإصدار ")}
            {recipe?.version ?? 0}
            {tr(") بعد أن بدأت التعديل من الإصدار ")}
            {baseVersion}
            {tr(
              ". احتفظنا بمسودتك والحفظ معطّل حتى لا تستبدل التغيير الأحدث؛ استخدم «تحديث التفاصيل» للبدء من الإصدار الجديد.",
            )}
          </p>
        )}
        {dataUnavailable && (
          <p role="alert" className="text-sm text-destructive">
            {tr(
              "بيانات التفاصيل غير متاحة أو جارٍ تحديثها؛ الحفظ معطّل مؤقتًا والتعديلات محفوظة هنا.",
            )}
          </p>
        )}
        {readOnly && (
          <p
            role="status"
            className="banner-warm px-3 py-2 text-sm font-semibold"
          >
            {tr("DEMO · أرقام خيالية للمعاينة، ليست قائمة أسعارك")}
          </p>
        )}
        <div className="grid grid-cols-2 gap-3 border-y border-border py-4">
          <div>
            <p className="text-xs text-muted-foreground">
              {tr("سعر البيع شامل الربح")}
            </p>
            <bdi className="mt-1 block font-bold" dir="ltr">
              {sellingPrice === null
                ? tr("لم يُحدد سعر بيع")
                : formatListPrice(sellingPrice)}
            </bdi>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">
              {tr("تكلفة القطعة بدون الربح")}
            </p>
            <bdi className="mt-1 block font-bold text-primary" dir="ltr">
              {!recipe && lines.length === 0 && total === 0
                ? tr("لم تُحسب بعد")
                : total === null
                  ? "—"
                  : formatListPrice(total)}
            </bdi>
          </div>
        </div>
        {recipe && (
          <p className="text-xs text-muted-foreground">
            {tr("التكلفة المحفوظة سابقًا:")}{" "}
            <bdi dir="ltr">
              {formatListPrice(recipe.snapshot_total_piastres)}
            </bdi>
            {recipe.materials_changed &&
              " — تغيّرت بيانات خامات منذ الحفظ؛ الحساب الحالي مستقل عن اللقطة المحفوظة."}
          </p>
        )}
        {!readOnly && (
          <section
            aria-label={tr("نسخ تكلفة قطعة مشابهة")}
            className="space-y-2 border border-border p-3"
          >
            <p className="text-sm font-semibold">
              {tr("نسخ تكلفة قطعة مشابهة بدل إدخالها من الأول")}
            </p>
            {copySources.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                {tr(
                  "لا توجد تفاصيل تكلفة محفوظة لقطع أخرى بعد. التكلفة المستوردة من PDF إجمالي فقط وليست تفاصيل قابلة للنسخ.",
                )}
              </p>
            ) : (
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-0 flex-1">
                  <Select
                    value={copyKey}
                    onValueChange={setCopyKey}
                    disabled={copyLocked}
                  >
                    <SelectTrigger
                      aria-label={tr("القطعة المصدر للنسخ")}
                      className="min-h-11"
                    >
                      <SelectValue
                        placeholder={tr("اختر قطعة محفوظة التفاصيل")}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {copySources.map((c) => (
                        <SelectItem key={c.key} value={String(c.key)}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  disabled={!copyKey || copyLocked}
                  onClick={() => {
                    const k = Number(copyKey);
                    if (dirty || lines.length) setCopyConfirm(k);
                    else applyCopy(k);
                  }}
                >
                  <Copy className="h-4 w-4" />
                  {tr(" نسخ إلى المسودة")}
                </Button>
              </div>
            )}
            {copyConfirm !== null && (
              <div role="alert" className="space-y-2 text-sm">
                <p>
                  {tr(
                    "سيستبدل النسخ الخامات والمصاريف الحالية في هذه المسودة فقط. لا يُنسخ سعر البيع ولا تتغيّر القطعة المصدر.",
                  )}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    className="min-h-10"
                    disabled={copyLocked}
                    onClick={() => applyCopy(copyConfirm)}
                  >
                    {tr("استبدال المسودة")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="min-h-10"
                    disabled={pending}
                    onClick={() => setCopyConfirm(null)}
                  >
                    {tr("إبقاء المسودة الحالية")}
                  </Button>
                </div>
              </div>
            )}
            {copied && (
              <p role="status" className="text-xs">
                {tr("نُسخت تفاصيل ")}
                <bdi dir="ltr">{copied.name}</bdi>
                {tr(" إلى المسودة بأسعار الخامات الحالية — راجعها ثم احفظ.")}
                {copied.skipped.length > 0 && (
                  <span className="block text-destructive">
                    {tr("لم تُنسخ خامات محذوفة أو تغيّرت وحدتها: ")}
                    {copied.skipped.join("، ")}
                  </span>
                )}
              </p>
            )}
          </section>
        )}
        <fieldset disabled={pending || readOnly} className="space-y-3">
          <legend className="mb-3 font-semibold">
            {tr("الخامات — الكمية من الوحدة المحددة فقط")}
          </legend>
          {lines.map((line, i) => {
            const m = materials.find((m) => m.id === line.id);
            return (
              <div key={i} className="border-b border-border/60 pb-2">
                <div className="grid grid-cols-[minmax(0,1fr)_100px_44px] items-end gap-2">
                  <div>
                    <Label className="mb-1.5 block text-xs">
                      {tr("الخامة ")}
                      {i + 1}
                    </Label>
                    <Select
                      value={line.id}
                      onValueChange={(id) => {
                        const m = materials.find((m) => m.id === id);
                        setLines((v) =>
                          v.map((l, index) =>
                            index === i
                              ? { ...l, id, version: m?.version ?? 0 }
                              : l,
                          ),
                        );
                      }}
                    >
                      <SelectTrigger aria-label={tr("الخامة {0}", tr(i + 1))}>
                        <SelectValue placeholder={tr("اختر الخامة")} />
                      </SelectTrigger>
                      <SelectContent>
                        {materials.map((m) => (
                          <SelectItem key={m.id} value={m.id}>
                            {m.name} · {tr(COST_UNIT_LABELS[m.unit])}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {m && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        <bdi dir="ltr">{formatListPrice(m.price_piastres)}</bdi>{" "}
                        / {tr(COST_UNIT_LABELS[m.unit])}
                      </p>
                    )}
                  </div>
                  <div>
                    <Label
                      htmlFor={`qty-${i}`}
                      className="mb-1.5 block text-xs"
                    >
                      {tr("الكمية ")}
                      {m ? `(${COST_UNIT_LABELS[m.unit]})` : ""}
                    </Label>
                    <Input
                      id={`qty-${i}`}
                      aria-label={tr("كمية الخامة {0}", tr(i + 1))}
                      dir="ltr"
                      inputMode="decimal"
                      value={line.quantity}
                      onChange={(e) =>
                        setLines((v) =>
                          v.map((l, index) =>
                            index === i
                              ? { ...l, quantity: e.target.value }
                              : l,
                          ),
                        )
                      }
                      aria-invalid={parseCostQuantity(line.quantity) === null}
                    />
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={tr("حذف الخامة {0}", tr(i + 1))}
                    onClick={() =>
                      setLines((v) => v.filter((_, index) => index !== i))
                    }
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                {m && !readOnly && (
                  <QuantityHelper
                    key={`${line.id}`}
                    unit={m.unit}
                    index={i}
                    onUse={(quantity) =>
                      setLines((v) =>
                        v.map((l, index) =>
                          index === i ? { ...l, quantity } : l,
                        ),
                      )
                    }
                  />
                )}
              </div>
            );
          })}
          <Button
            variant="outline"
            size="sm"
            disabled={!materials.length || lines.length >= 100}
            onClick={() =>
              setLines((v) => [...v, { id: "", quantity: "1", version: 0 }])
            }
          >
            <Plus className="h-4 w-4" />
            {tr("إضافة خامة")}
          </Button>
          {!materials.length && (
            <p className="text-xs text-muted-foreground">
              {tr("لم تُضف خامات إلى دليل تكلفة الخامات بعد.")}
            </p>
          )}
        </fieldset>
        <fieldset
          disabled={pending || readOnly}
          className="grid gap-3 sm:grid-cols-2"
        >
          <legend className="mb-3 font-semibold">
            {tr("المصنعية والمصاريف — ج.م لكل قطعة")}
          </legend>
          {Object.entries(EXPENSE_LABELS).map(([k, label]) => (
            <div key={k}>
              <Label htmlFor={`expense-${k}`} className="mb-1.5 block text-xs">
                {tr(label)}
              </Label>
              <Input
                id={`expense-${k}`}
                aria-label={label}
                inputMode="decimal"
                dir="ltr"
                value={money[k as keyof CostExpenses]}
                onChange={(e) =>
                  setMoney((v) => ({ ...v, [k]: e.target.value }))
                }
              />
            </div>
          ))}
        </fieldset>
        <p className="text-xs text-muted-foreground">
          {tr(
            "التشطيب والإكسسوارات المدرجة ضمن الخامات لا تُدخل مرة ثانية في المصاريف. الكميات حتى 6 منازل عشرية؛ لا تحويل بين اللوح والمتر.",
          )}
        </p>
        {total === null && (
          <p role="alert" className="text-sm text-destructive">
            {tr(
              "تحقق من الخامات والكميات الموجبة والمبالغ؛ حد التكلفة 100,000,000 ج.م.",
            )}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
        {readOnly ? (
          <p className="text-sm text-brass">
            {tr(
              "بيانات خيالية للقراءة فقط — الحفظ يتطلب تسجيل الدخول وعضوية مالية.",
            )}
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button
              disabled={
                pending ||
                total === null ||
                conflict ||
                committed ||
                dataUnavailable ||
                remoteChanged
              }
              onClick={() => void save()}
            >
              {pending ? tr("جارٍ الحفظ…") : tr("حفظ تفاصيل التكلفة")}
            </Button>
            {(conflict || committed || remoteChanged) && (
              <Button
                variant="outline"
                disabled={pending}
                onClick={async () => {
                  setPending(true);
                  try {
                    await onRefresh();
                    if (mounted.current) onClose();
                  } catch {
                    if (mounted.current)
                      setError(
                        tr(
                          "تعذّر تحديث التفاصيل؛ احتفظنا بالتعديلات، حاول مرة أخرى.",
                        ),
                      );
                  } finally {
                    if (mounted.current) setPending(false);
                  }
                }}
              >
                {tr("تحديث التفاصيل")}
              </Button>
            )}
            <Button variant="ghost" disabled={pending} onClick={requestClose}>
              {tr("إلغاء")}
            </Button>
          </div>
        )}
        <RouteLeaveGuard dirty={dirty && !committed} pending={pending} />
        <UnsavedChangesDialog
          open={prompt}
          pending={pending}
          canSave={
            total !== null &&
            !conflict &&
            !committed &&
            !dataUnavailable &&
            !remoteChanged
          }
          onSave={() => {
            setPrompt(false);
            void save();
          }}
          onDiscard={() => {
            setPrompt(false);
            onClose();
          }}
          onContinue={() => setPrompt(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
