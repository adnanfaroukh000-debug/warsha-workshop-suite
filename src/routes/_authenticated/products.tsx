import { useMemo, useState, type FormEvent } from "react";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Package, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { AppShell } from "@/components/app/app-shell";
import { CostCalculatorDialog } from "@/components/app/cost-calculator";
import { Field, MoneyInput, QtyInput } from "@/components/app/fields";
import {
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  Panel,
} from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { parseEgpToPiastres, parseWholeQty } from "@/lib/costing";
import { formatEgp, formatInt } from "@/lib/format";
import { pageHead } from "@/lib/seo";
import { permissions, useCompany } from "@/lib/session";
import {
  createProduct,
  listMaterials,
  listProductFinance,
  listProducts,
  listRecipeItems,
  updateProduct,
  type ProductInput,
} from "@/lib/warsha-api";
import type {
  Product,
  ProductFinance,
  ProductRecipeItem,
  RawMaterial,
} from "@/lib/warsha-types";
import { translate as tr, useLanguage } from "@/lib/language";

export const Route = createFileRoute("/_authenticated/products")({
  head: () =>
    pageHead(
      tr("المنتجات — رابط محفوظ في مكتبي"),
      tr("رابط المنتجات السابق ينتقل إلى قائمة القطع والتكلفة الداخلية."),
    ),
  beforeLoad: () => {
    throw redirect({ to: "/price-list", replace: true });
  },
});

type RecipeLine = { key: number; materialId: string; qty: string };

function ProductDialog({
  companyId,
  materials,
  existing,
  existingFinance,
  existingRecipe,
}: {
  companyId: string;
  materials: RawMaterial[];
  existing?: Product | undefined;
  existingFinance?: ProductFinance | undefined;
  existingRecipe?: ProductRecipeItem[] | undefined;
}) {
  useLanguage();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(existing?.name ?? "");
  const [money, setMoney] = useState(() => ({
    labor: existingFinance ? String(existingFinance.labor_piastres / 100) : "",
    packaging: existingFinance
      ? String(existingFinance.packaging_piastres / 100)
      : "",
    transport: existingFinance
      ? String(existingFinance.transport_piastres / 100)
      : "",
    other: existingFinance
      ? String(existingFinance.other_overhead_piastres / 100)
      : "",
    price: existingFinance
      ? String(existingFinance.suggested_price_piastres / 100)
      : "",
  }));
  const [lines, setLines] = useState<RecipeLine[]>(
    existingRecipe && existingRecipe.length > 0
      ? existingRecipe.map((r, i) => ({
          key: i + 1,
          materialId: r.material_id,
          qty: String(r.qty_per_piece),
        }))
      : [{ key: 1, materialId: "", qty: "" }],
  );
  const [nextKey, setNextKey] = useState(lines.length + 1);
  const qc = useQueryClient();

  const mutation = useMutation({
    mutationFn: () => {
      const m = (v: string, label: string) => {
        const p = v.trim() === "" ? 0 : parseEgpToPiastres(v);
        if (p === null) throw new Error(tr("قيمة {0} غير صالحة", tr(label)));
        return p;
      };
      const recipe = lines
        .filter((l) => l.materialId !== "" || l.qty.trim() !== "")
        .map((l) => {
          const q = parseWholeQty(l.qty);
          if (!l.materialId)
            throw new Error(tr("اختر الخامة لكل سطر في المكونات"));
          if (q === null || q <= 0)
            throw new Error(
              tr("كمية الخامة يجب أن تكون عدداً صحيحاً أكبر من صفر"),
            );
          return { material_id: l.materialId, qty: q };
        });
      if (recipe.length === 0)
        throw new Error(tr("أضف خامة واحدة على الأقل لمكونات المنتج"));
      const input: ProductInput = {
        name,
        labor: m(money.labor, tr("المصنعية")),
        packaging: m(money.packaging, tr("التغليف")),
        transport: m(money.transport, tr("النقل")),
        other: m(money.other, tr("المصاريف الأخرى")),
        price: m(money.price, tr("سعر البيع")),
        recipe,
      };
      return existing
        ? updateProduct(existing.id, input)
        : createProduct(companyId, input);
    },
    onSuccess: () => {
      toast.success(existing ? tr("حُدّث المنتج") : tr("أُضيف المنتج"));
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ["products", companyId] });
      void qc.invalidateQueries({ queryKey: ["product-finance", companyId] });
      void qc.invalidateQueries({ queryKey: ["recipe-items", companyId] });
    },
    onError: (e) => toast.error(e.message),
  });

  const updateLine = (key: number, patch: Partial<RecipeLine>) =>
    setLines((prev) =>
      prev.map((l) => (l.key === key ? { ...l, ...patch } : l)),
    );

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {existing ? (
          <Button variant="outline" size="sm">
            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
            {tr("تعديل")}
          </Button>
        ) : (
          <Button>
            <Plus className="h-4 w-4" aria-hidden="true" />
            {tr("منتج جديد")}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[92vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            {existing ? tr("تعديل المنتج") : tr("منتج جديد")}
          </DialogTitle>
          <DialogDescription>
            {tr(
              "المكونات والتكاليف تُستخدم لحساب تكلفة الإنتاج وتُجمَّد في كل أمر تشغيل لحظة إنشائه.",
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-5"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            mutation.mutate();
          }}
        >
          <Field label={tr("اسم المنتج")} htmlFor="prod-name">
            <Input
              id="prod-name"
              required
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={tr("مثال: برواز مرآة زان")}
            />
          </Field>

          <fieldset className="space-y-3">
            <legend className="text-sm font-bold">
              {tr("المكونات للقطعة الواحدة")}
            </legend>
            {lines.map((l, i) => (
              <div
                key={l.key}
                className="grid grid-cols-[1fr_88px_auto] items-end gap-2"
              >
                <Field label={tr("الخامة {0}", tr(i + 1))}>
                  <Select
                    value={l.materialId}
                    onValueChange={(v) => updateLine(l.key, { materialId: v })}
                  >
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder={tr("اختر الخامة")} />
                    </SelectTrigger>
                    <SelectContent>
                      {materials.map((m) => (
                        <SelectItem key={m.id} value={m.id}>
                          {m.name} ({m.unit})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
                <Field label={tr("الكمية")}>
                  <QtyInput
                    value={l.qty}
                    onChange={(v) => updateLine(l.key, { qty: v })}
                  />
                </Field>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={tr("حذف الخامة {0}", tr(i + 1))}
                  disabled={lines.length === 1}
                  onClick={() =>
                    setLines((prev) => prev.filter((x) => x.key !== l.key))
                  }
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
                setLines((prev) => [
                  ...prev,
                  { key: nextKey, materialId: "", qty: "" },
                ]);
                setNextKey((k) => k + 1);
              }}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              {tr("إضافة خامة")}
            </Button>
          </fieldset>

          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="mb-1 text-sm font-bold">
              {tr("المصنعية والمصاريف للقطعة")}
            </legend>
            <Field label={tr("المصنعية (أجر العمالة)")}>
              <MoneyInput
                value={money.labor}
                onChange={(v) => setMoney((s) => ({ ...s, labor: v }))}
              />
            </Field>
            <Field label={tr("التغليف")}>
              <MoneyInput
                value={money.packaging}
                onChange={(v) => setMoney((s) => ({ ...s, packaging: v }))}
              />
            </Field>
            <Field label={tr("النقل")}>
              <MoneyInput
                value={money.transport}
                onChange={(v) => setMoney((s) => ({ ...s, transport: v }))}
              />
            </Field>
            <Field label={tr("مصاريف أخرى")}>
              <MoneyInput
                value={money.other}
                onChange={(v) => setMoney((s) => ({ ...s, other: v }))}
              />
            </Field>
          </fieldset>

          <Field
            label={tr("سعر البيع المقترح للقطعة")}
            hint={tr(
              "يُستخدم لحساب الربح المتوقع، ويمكن تغييره عند كل عملية بيع.",
            )}
          >
            <MoneyInput
              value={money.price}
              onChange={(v) => setMoney((s) => ({ ...s, price: v }))}
            />
          </Field>

          <Button
            type="submit"
            className="w-full"
            disabled={mutation.isPending}
          >
            {mutation.isPending
              ? tr("جارٍ الحفظ…")
              : existing
                ? tr("حفظ التعديلات")
                : tr("إضافة المنتج")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ProductsPage() {
  useLanguage();
  const { companyId, role } = useCompany();
  const perms = permissions(role);

  const products = useQuery({
    queryKey: ["products", companyId],
    queryFn: () => listProducts(companyId),
  });
  const materials = useQuery({
    queryKey: ["materials", companyId],
    queryFn: () => listMaterials(companyId),
  });
  const recipes = useQuery({
    queryKey: ["recipe-items", companyId],
    queryFn: () => listRecipeItems(companyId),
  });
  const finance = useQuery({
    queryKey: ["product-finance", companyId],
    queryFn: () => listProductFinance(companyId),
    enabled: perms.seeFinance,
  });
  const materialFinance = useQuery({
    queryKey: ["material-finance", companyId],
    queryFn: () =>
      import("@/lib/warsha-api").then((m) => m.listMaterialFinance(companyId)),
    enabled: perms.seeFinance,
  });

  const materialById = useMemo(
    () => new Map((materials.data ?? []).map((m) => [m.id, m])),
    [materials.data],
  );
  const avgCostByMaterial = useMemo(() => {
    const map = new Map<string, number>();
    for (const f of materialFinance.data ?? []) {
      const mat = materialById.get(f.material_id);
      if (mat && mat.stock_qty > 0)
        map.set(f.material_id, f.stock_value_piastres / mat.stock_qty);
    }
    return map;
  }, [materialFinance.data, materialById]);
  const financeById = useMemo(
    () => new Map((finance.data ?? []).map((f) => [f.product_id, f])),
    [finance.data],
  );
  const recipeByProduct = useMemo(() => {
    const map = new Map<string, ProductRecipeItem[]>();
    for (const r of recipes.data ?? []) {
      map.set(r.product_id, [...(map.get(r.product_id) ?? []), r]);
    }
    return map;
  }, [recipes.data]);

  if (products.isPending || materials.isPending || recipes.isPending) {
    return (
      <AppShell title={tr("المنتجات والتكلفة")}>
        <LoadingBlock />
      </AppShell>
    );
  }
  const err = products.error ?? materials.error ?? recipes.error;
  if (err) {
    return (
      <AppShell title={tr("المنتجات والتكلفة")}>
        <ErrorBlock
          message={err.message}
          onRetry={() => void products.refetch()}
        />
      </AppShell>
    );
  }

  const rows = products.data ?? [];

  return (
    <AppShell
      title={tr("المنتجات والتكلفة")}
      description={
        perms.seeFinance
          ? tr(
              "مكونات كل منتج وتكلفة القطعة بالمتوسط المرجّح الحالي وسعر البيع المقترح.",
            )
          : tr(
              "مكونات كل منتج والمخزون الجاهز — التكاليف متاحة للمالك والمحاسب فقط.",
            )
      }
      actions={
        <>
          <CostCalculatorDialog />
          {perms.manageProducts && (materials.data ?? []).length > 0 && (
            <ProductDialog
              companyId={companyId}
              materials={materials.data ?? []}
            />
          )}
        </>
      }
    >
      {rows.length === 0 ? (
        <Panel title={tr("المنتجات")}>
          <EmptyState
            icon={Package}
            title={tr("لا توجد منتجات بعد")}
            description={
              perms.manageProducts
                ? tr(
                    "عرّف أول منتج بمكوناته وتكاليفه ليبدأ حساب تكلفة الإنتاج.",
                  )
                : tr(
                    "لم تُعرَّف منتجات بعد. تعريف المنتجات متاح للمالك والمحاسب.",
                  )
            }
          />
        </Panel>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {rows.map((p) => {
            const recipe = recipeByProduct.get(p.id) ?? [];
            const f = financeById.get(p.id);
            const materialsCost = perms.seeFinance
              ? recipe.reduce(
                  (s, r) =>
                    s +
                    r.qty_per_piece *
                      (avgCostByMaterial.get(r.material_id) ?? 0),
                  0,
                )
              : 0;
            const overhead = f
              ? f.packaging_piastres +
                f.transport_piastres +
                f.other_overhead_piastres
              : 0;
            const unitCost = f
              ? Math.round(materialsCost) + f.labor_piastres + overhead
              : 0;
            const expectedProfit = f
              ? f.suggested_price_piastres - unitCost
              : 0;
            return (
              <Panel
                key={p.id}
                title={p.name}
                description={tr(
                  "المخزون الجاهز: {0} قطعة",
                  tr(formatInt(p.finished_qty)),
                )}
                action={
                  perms.manageProducts ? (
                    <ProductDialog
                      companyId={companyId}
                      materials={materials.data ?? []}
                      existing={p}
                      existingFinance={f}
                      existingRecipe={recipe}
                    />
                  ) : undefined
                }
              >
                <dl className="space-y-2 text-sm">
                  {recipe.map((r) => {
                    const mat = materialById.get(r.material_id);
                    const avg = avgCostByMaterial.get(r.material_id);
                    return (
                      <div
                        key={r.material_id}
                        className="flex items-baseline justify-between gap-3"
                      >
                        <dt className="text-muted-foreground">
                          {mat?.name ?? "خامة"} × {formatInt(r.qty_per_piece)}{" "}
                          {mat?.unit ?? ""}
                        </dt>
                        {perms.seeFinance && (
                          <dd className="num">
                            {avg !== undefined
                              ? formatEgp(Math.round(r.qty_per_piece * avg))
                              : "—"}
                          </dd>
                        )}
                      </div>
                    );
                  })}
                  {perms.seeFinance && f && (
                    <>
                      <div className="flex items-baseline justify-between gap-3 border-t border-dashed border-border pt-2">
                        <dt className="text-muted-foreground">
                          {tr("إجمالي الخامات (بالمتوسط الحالي)")}
                        </dt>
                        <dd className="num font-semibold">
                          {formatEgp(Math.round(materialsCost))}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="text-muted-foreground">
                          {tr("المصنعية")}
                        </dt>
                        <dd className="num">{formatEgp(f.labor_piastres)}</dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="text-muted-foreground">
                          {tr("تغليف ونقل ومصاريف أخرى")}
                        </dt>
                        <dd className="num">{formatEgp(overhead)}</dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3 border-t border-dashed border-border pt-2">
                        <dt className="font-semibold">
                          {tr("تكلفة القطعة التقديرية")}
                        </dt>
                        <dd className="num text-base font-bold">
                          {formatEgp(unitCost)}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="text-muted-foreground">
                          {tr("سعر البيع المقترح")}
                        </dt>
                        <dd className="num">
                          {formatEgp(f.suggested_price_piastres)}
                        </dd>
                      </div>
                      <div className="flex items-baseline justify-between gap-3">
                        <dt className="font-semibold">
                          {tr("الربح المتوقع للقطعة")}
                        </dt>
                        <dd
                          className={`num font-bold ${expectedProfit < 0 ? "text-destructive" : "text-gain"}`}
                        >
                          {formatEgp(expectedProfit)}
                        </dd>
                      </div>
                      <p className="pt-1 text-[11px] leading-relaxed text-muted-foreground">
                        {tr(
                          "التكلفة الفعلية تُجمَّد في أمر التشغيل لحظة إنشائه ولا تتغير بأسعار الموردين اللاحقة.",
                        )}
                      </p>
                    </>
                  )}
                </dl>
              </Panel>
            );
          })}
        </div>
      )}
    </AppShell>
  );
}
