import { ProductPhoto } from "./product-photo";
import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import {
  Check,
  Loader2,
  Pencil,
  RefreshCw,
  Search,
  X,
  ImageOff,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PRICE_LIST, formatListPrice } from "@/lib/price-list";
import { listPriceOverrides, saveListPrice } from "@/lib/price-list-api";
import { parseListPrice, priceListKey } from "@/lib/price-list-prices";
import {
  costingKey,
  listCostMaterials,
  listPieceRecipes,
} from "@/lib/piece-cost-api";
import { PieceCostEditor } from "./piece-cost-editor";
import { FictionalPriceNotice } from "./fictional-price-notice";
import { notificationKey } from "@/lib/price-notification-key";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  RouteLeaveGuard,
  UnsavedChangesDialog,
} from "@/components/app/unsaved-guard";
import {
  COST_FILTERS,
  COST_FILTER_LABELS,
  matchesCostFilter,
  type CostFilter,
} from "@/lib/costing-status";
import { copyCandidates } from "@/lib/recipe-copy";

import { PdfImporter } from "./pdf-importer";
import { readPdfCatalog, pdfCatalogKey } from "@/lib/pdf-import/catalog";
import { translate as tr, useLanguage } from "@/lib/language";

type Edit = { key: number; value: string; initial: string; version: number };

export function PriceListTable({
  companyId,
  filter: filterProp,
  q,
  onSearchChange,
}: {
  companyId: string;
  /** URL-owned status filter and name search (optional; local state otherwise) */
  filter?: CostFilter;
  q?: string;
  onSearchChange?: (next: { q: string; filter: CostFilter }) => void;
}) {
  useLanguage();
  const mobile = useIsMobile();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: priceListKey(companyId),
    queryFn: ({ signal }) => listPriceOverrides(companyId, signal),
    retry: false,
    staleTime: 0,
  });
  const catalog = useQuery({
    queryKey: pdfCatalogKey(companyId),
    queryFn: ({ signal }) => readPdfCatalog(companyId, signal),
    retry: false,
  });
  const materials = useQuery({
    queryKey: costingKey(companyId, "materials"),
    queryFn: ({ signal }) => listCostMaterials(companyId, signal),
    retry: false,
  });
  const recipes = useQuery({
    queryKey: costingKey(companyId, "recipes"),
    queryFn: ({ signal }) => listPieceRecipes(companyId, signal),
    retry: false,
  });
  const [detail, setDetail] = useState<number | null>(null);
  const [localSearch, setLocalSearch] = useState("");
  const [localFilter, setLocalFilter] = useState<CostFilter>("all");
  const search = q ?? localSearch;
  const filter = filterProp ?? localFilter;
  const setSearch = (value: string) => {
    if (onSearchChange) onSearchChange({ q: value, filter });
    else setLocalSearch(value);
  };
  const setFilter = (value: CostFilter) => {
    if (onSearchChange) onSearchChange({ q: search, filter: value });
    else setLocalFilter(value);
  };
  const [leave, setLeave] = useState<null | (() => void)>(null);
  const [edit, setEdit] = useState<Edit | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [conflict, setConflict] = useState(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const valid = edit ? parseListPrice(edit.value) : null;
  const priceDirty = !!edit && edit.value !== edit.initial;
  function guarded(action: () => void) {
    if (pending) return; // never proceed or discard while a save outcome is unresolved
    if (priceDirty) setLeave(() => action);
    else action();
  }
  function discardEdit() {
    setEdit(null);
    setError("");
  }

  async function reload() {
    const results = await Promise.all([
      materials.refetch(),
      recipes.refetch(),
      query.refetch(),
      catalog.refetch(),
    ]);
    if (results.some((result) => result.isError)) {
      if (mounted.current)
        setError(tr("تعذّر تحديث القائمة؛ احتفظنا بالتعديلات، حاول مرة أخرى."));
      return false;
    }
    // Never drops a draft here: dirty edits are discarded only through the confirmed guard.
    if (mounted.current) {
      setEdit((e) => (e && e.value !== e.initial ? e : null));
      setConflict(false);
      setError("");
      setSuccess("");
    }
    return true;
  }

  async function save(): Promise<boolean> {
    if (
      !edit ||
      valid === null ||
      pending ||
      query.isError ||
      query.isFetching ||
      conflict
    )
      return false;
    setPending(true);
    setError("");
    setSuccess("");
    try {
      const saved = await saveListPrice(
        companyId,
        edit.key,
        valid,
        edit.version,
      );
      if (!mounted.current) return false;
      client.setQueryData(priceListKey(companyId), (rows: typeof query.data) =>
        rows?.map((row) => (row.item_key === saved.item_key ? saved : row)),
      );
      setEdit(null);
      void client.invalidateQueries({ queryKey: notificationKey(companyId) });
      void client.invalidateQueries({
        queryKey: costingKey(companyId, "events"),
      });
      // Invalidate the captured company, never the newly selected company.
      try {
        await client.invalidateQueries(
          { queryKey: priceListKey(companyId) },
          { throwOnError: true },
        );
      } catch {
        if (mounted.current)
          setSuccess(
            tr(
              "تم حفظ السعر، لكن تعذّر تحديث القائمة؛ أعد التحميل دون تكرار الحفظ.",
            ),
          );
        return true;
      }
      if (mounted.current) {
        setEdit(null);
        setSuccess(tr("تم حفظ السعر"));
      }
      return true;
    } catch (e) {
      if (mounted.current) {
        setError(
          e instanceof Error ? e.message : tr("تعذّر حفظ السعر؛ حاول مرة أخرى"),
        );
        setConflict(e instanceof Error && "code" in e && e.code === "CONFLICT");
      }
      return false;
    } finally {
      if (mounted.current) setPending(false);
    }
  }

  const allPieces =
    catalog.data?.pieces ??
    PRICE_LIST.map((row, index) => ({ ...row, key: index + 1 }));
  const statusUnavailable = filter !== "all" && !recipes.isSuccess;
  // The row being edited stays visible under any search/filter so a dirty edit is never hidden.
  const rows = allPieces.filter(
    (row) =>
      row.key === edit?.key ||
      (row.name.toLowerCase().includes(search.trim().toLowerCase()) &&
        (statusUnavailable ||
          matchesCostFilter(
            filter,
            recipes.data?.find((r) => r.item_key === row.key),
          ))),
  );
  const nameOf = (key: number) =>
    catalog.data?.pieces.find((p) => p.key === key)?.name ??
    PRICE_LIST[key - 1]?.name ??
    "";

  function rowData(row: { key: number }) {
    const override = query.data?.find((r) => r.item_key === row.key);
    return {
      override,
      price: override?.price_piastres,
      declared: catalog.data?.declared.find((d) => d.item_key === row.key),
      editing: edit?.key === row.key,
      recipe: recipes.data?.find((r) => r.item_key === row.key),
      id: `price-${companyId}-${row.key}`,
    };
  }
  function renderImage(row: { name: string; imageUrl?: string }) {
    return row.imageUrl ? (
      <ProductPhoto
        src={row.imageUrl}
        name={row.name}
        className="h-16 w-16 object-contain sm:h-20 sm:w-20"
      />
    ) : (
      <span
        role="img"
        aria-label={tr("لا توجد صورة لـ {0}", row.name)}
        className="flex h-16 w-16 shrink-0 items-center justify-center border border-border text-muted-foreground sm:h-20 sm:w-20"
      >
        <ImageOff className="h-5 w-5" />
      </span>
    );
  }
  function renderPrice(row: { key: number; name: string }) {
    const { override, price, editing, id } = rowData(row);
    return (
      <div className="space-y-2">
        {editing ? (
          <>
            <label htmlFor={id} className="sr-only">
              {tr("سعر ")}
              {row.name}
              {tr(" بالجنيه")}
            </label>
            <Input
              id={id}
              dir="ltr"
              inputMode="decimal"
              autoFocus
              value={edit?.value ?? ""}
              disabled={pending}
              aria-invalid={valid === null}
              onChange={(e) =>
                setEdit((cur) =>
                  cur ? { ...cur, value: e.target.value } : cur,
                )
              }
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void save();
                }
                if (e.key === "Escape" && !pending) guarded(discardEdit);
              }}
            />
            {valid === null && (
              <p className="text-xs text-destructive">
                {tr("مبلغ موجب أو صفر؛ منزلتان عشريتان.")}
              </p>
            )}
            <Button
              size="sm"
              className="min-h-10 w-full gap-1 px-1 text-xs"
              onClick={() => void save()}
              disabled={
                pending || valid === null || conflict || query.isFetching
              }
            >
              {pending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Check className="h-4 w-4" />
              )}
              {tr("حفظ")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="min-h-10 w-full px-1 text-xs"
              disabled={pending}
              onClick={() => guarded(discardEdit)}
            >
              {tr("إلغاء")}
            </Button>
          </>
        ) : (
          <>
            <bdi dir="ltr" className="block break-words font-semibold">
              {price === undefined
                ? tr("لم يُحدد سعر بيع")
                : formatListPrice(price)}
            </bdi>
            <Button
              size="sm"
              variant="ghost"
              className="min-h-10 gap-1 px-1 text-xs"
              disabled={
                pending ||
                edit !== null ||
                conflict ||
                query.isFetching ||
                (row.key > 26 && !catalog.isSuccess)
              }
              aria-label={tr("تعديل سعر {0}", row.name)}
              onClick={() => {
                setEdit({
                  key: row.key,
                  value: price === undefined ? "" : String(price / 100),
                  initial: price === undefined ? "" : String(price / 100),
                  version: override?.version ?? 0,
                });
                setError("");
                setSuccess("");
              }}
            >
              <Pencil className="h-3 w-3" />
              {tr("تعديل")}
            </Button>
          </>
        )}
      </div>
    );
  }
  function renderCost(row: { key: number; name: string }) {
    const { declared, recipe } = rowData(row);
    return (
      <div className="space-y-2">
        {declared && (
          <div className="text-xs">
            <span className="font-semibold">{tr("تكلفة مستوردة من PDF")}</span>
            <span className="block text-[10px] text-muted-foreground">
              {tr("إجمالي مُعلن، ليس تفاصيل تصنيع")}
            </span>
            <bdi className="block">
              {formatListPrice(declared.cost_piastres)}
            </bdi>
            <span className="block break-words">
              {declared.filename}
              {tr(" · صفحة ")}
              {declared.source_page}
            </span>
            {recipe && (
              <span className="block">
                {tr("فرق المصدرين: ")}
                {formatListPrice(
                  Math.abs(
                    recipe.current_total_piastres - declared.cost_piastres,
                  ),
                )}
              </span>
            )}
          </div>
        )}
        <span className="block text-[10px] text-muted-foreground">
          {tr("محسوبة من تفاصيل التصنيع")}
        </span>
        {recipes.isPending ? (
          <span className="text-muted-foreground">{tr("جارٍ التحميل…")}</span>
        ) : recipes.isError ? (
          <span>{tr("غير متاحة")}</span>
        ) : recipe ? (
          <>
            <bdi dir="ltr" className="block font-semibold text-primary">
              {formatListPrice(recipe.current_total_piastres)}
            </bdi>
            {recipe.materials_changed && (
              <span className="block text-[10px] text-brass">
                {tr("تغيّرت الخامات")}
              </span>
            )}
          </>
        ) : (
          <span className="text-muted-foreground">{tr("لم تُحسب بعد")}</span>
        )}
        <Button
          size="sm"
          variant="outline"
          className="min-h-10 max-w-full px-1 text-xs sm:px-3"
          aria-label={tr("تفاصيل تكلفة {0}", row.name)}
          disabled={
            materials.isError ||
            recipes.isError ||
            materials.isPending ||
            recipes.isPending ||
            pending
          }
          onClick={() =>
            guarded(() => {
              discardEdit();
              setDetail(row.key);
            })
          }
        >
          {tr("التفاصيل")}
        </Button>
        <PieceReportLink
          itemKey={row.key}
          name={row.name}
          blocked={priceDirty || pending}
          onBlocked={(go) =>
            guarded(() => {
              discardEdit();
              go();
            })
          }
        />
      </div>
    );
  }
  return (
    <section aria-label={tr("أسعار المنتجات")} className="space-y-4">
      <FictionalPriceNotice />
      <PdfImporter companyId={companyId} />
      {catalog.isError && (
        <p role="alert" className="text-sm">
          {tr(
            "تعذّر تحميل القطع المضافة والتكاليف المستوردة؛ لا توجد قيم بديلة. أعد التحديث بعد تفعيل الاستيراد.",
          )}
        </p>
      )}
      {detail !== null && materials.data && (
        <PieceCostEditor
          key={`${companyId}:${detail}`}
          companyId={companyId}
          itemKey={detail}
          name={nameOf(detail)}
          sellingPrice={
            query.data?.find((r) => r.item_key === detail)?.price_piastres ??
            null
          }
          copySources={copyCandidates(
            recipes.data ?? [],
            companyId,
            detail,
          ).map((r) => ({
            key: r.item_key,
            name: nameOf(r.item_key) || `#${r.item_key}`,
            recipe: r,
          }))}
          materials={materials.data}
          recipe={recipes.data?.find((r) => r.item_key === detail)}
          dataUnavailable={
            query.isError ||
            materials.isError ||
            recipes.isError ||
            query.isFetching ||
            materials.isFetching ||
            recipes.isFetching
          }
          onClose={() => setDetail(null)}
          onSaved={async () => {
            if (!mounted.current) return;
            await client.invalidateQueries(
              { queryKey: costingKey(companyId, "recipes") },
              { throwOnError: true },
            );
            if (mounted.current) setSuccess(tr("تم حفظ تفاصيل التكلفة"));
          }}
          onRefresh={async () => {
            if (!(await reload()))
              throw new Error(
                tr("تعذّر تحديث التفاصيل؛ احتفظنا بالتعديلات، حاول مرة أخرى."),
              );
          }}
        />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 flex-1 sm:max-w-md">
          <Search
            className="absolute start-3 top-3 h-4 w-4 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            aria-label={tr("بحث باسم المنتج")}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="ps-9 pe-10"
            placeholder={tr("بحث باسم المنتج")}
          />
          {search && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={tr("مسح البحث")}
              className="absolute end-0 top-0"
              onClick={() => setSearch("")}
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
        <Button
          variant="outline"
          onClick={() =>
            guarded(() => {
              discardEdit();
              void reload();
            })
          }
          disabled={pending || query.isFetching}
          aria-label={tr("تحديث القائمة")}
        >
          <RefreshCw
            className={query.isFetching ? "h-4 w-4 animate-spin" : "h-4 w-4"}
          />
          {tr("تحديث")}
        </Button>
        <span className="text-xs text-muted-foreground">
          {rows.length} / {catalog.data ? catalog.data.pieces.length : "…"}
          {tr(" منتج")}
        </span>
      </div>
      <div
        role="group"
        aria-label={tr("تصفية حسب حالة التكلفة المحسوبة")}
        className="flex flex-wrap gap-2"
      >
        {COST_FILTERS.map((f) => (
          <Button
            key={f}
            type="button"
            size="sm"
            variant={filter === f ? "default" : "outline"}
            className="min-h-10"
            aria-pressed={filter === f}
            onClick={() => setFilter(f)}
          >
            {tr(COST_FILTER_LABELS[f])}
          </Button>
        ))}
      </div>
      {filter !== "all" && (
        <p className="text-xs text-muted-foreground">
          {tr(
            "التصفية حسب تفاصيل التصنيع المحفوظة فقط؛ التكلفة المستوردة من PDF إجمالي مستقل لا يُعدّ حسابًا تفصيليًا.",
          )}
        </p>
      )}
      {statusUnavailable && !recipes.isError && (
        <p role="status" className="text-sm text-muted-foreground">
          {tr("جارٍ تحميل حالة التكلفة… تُعرض كل القطع المطابقة للاسم مؤقتًا.")}
        </p>
      )}
      {success && (
        <p role="status" className="text-sm font-semibold text-gain">
          {success}
        </p>
      )}
      {(materials.isError || recipes.isError) && (
        <div role="alert" className="border-s-2 border-destructive p-3 text-sm">
          {tr(
            "تعذّر تحميل تفاصيل التكلفة. الأسعار مستقلة؛ حساب التكلفة معطّل حتى نجاح التحميل.",
          )}
          <Button variant="ghost" onClick={() => void reload()}>
            {tr("إعادة المحاولة")}
          </Button>
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="border-s-2 border-destructive bg-destructive/5 p-3 text-sm text-destructive"
        >
          {error}
          {conflict && (
            <p className="mt-1">
              {tr("حدّث القائمة قبل تعديل السعر من جديد.")}
            </p>
          )}
        </div>
      )}
      {query.isError ? (
        <div role="alert" className="border border-destructive/30 p-5">
          <p className="font-semibold text-destructive">
            {tr("تعذّر تحميل الأسعار المحفوظة")}
          </p>
          <p className="my-2 break-words text-sm text-muted-foreground">
            {tr(query.error.message)}
          </p>
          <Button
            variant="outline"
            onClick={() => void reload()}
            disabled={query.isFetching}
          >
            {tr("إعادة المحاولة")}
          </Button>
        </div>
      ) : query.isPending ? (
        <p role="status" className="py-8 text-muted-foreground">
          {tr("جارٍ تحميل الأسعار…")}
        </p>
      ) : mobile ? (
        <div className="space-y-3">
          <ul
            className="space-y-3"
            aria-label={tr("قائمة الأسعار الحالية للشركة")}
          >
            {rows.map((row) => (
              <li
                key={row.key}
                className="min-w-0 space-y-3 border border-border bg-card p-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  {renderImage(row)}
                  <h3 className="min-w-0 flex-1 font-medium">
                    <span className="me-1 text-xs text-muted-foreground num">
                      {row.key}
                    </span>
                    <bdi dir="ltr" className="break-words">
                      {row.name}
                    </bdi>
                  </h3>
                </div>
                <div className="grid min-w-0 grid-cols-2 gap-3 border-t border-border pt-3 text-sm">
                  <div className="min-w-0">
                    <p className="mb-1 text-xs text-muted-foreground">
                      {tr("سعر البيع شامل الربح")}
                    </p>
                    {renderPrice(row)}
                  </div>
                  <div className="min-w-0">
                    <p className="mb-1 text-xs text-muted-foreground">
                      {tr("تكلفة القطعة بدون الربح")}
                    </p>
                    {renderCost(row)}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {rows.length === 0 && (
            <div
              role="status"
              className="space-y-3 border border-border p-6 text-center text-muted-foreground"
            >
              <p>
                {filter === "all"
                  ? tr("لا توجد منتجات مطابقة للبحث")
                  : tr(
                      "لا توجد قطع ضمن «{0}»{1}",
                      tr(COST_FILTER_LABELS[filter]),
                      tr(search ? tr(" بهذا الاسم") : ""),
                    )}
              </p>
              <Button
                variant="outline"
                className="min-h-10"
                onClick={() => {
                  if (onSearchChange) onSearchChange({ q: "", filter: "all" });
                  else {
                    setLocalSearch("");
                    setLocalFilter("all");
                  }
                }}
              >
                {tr("إعادة ضبط البحث والتصفية")}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto border border-border bg-card">
          <table className="w-full table-fixed text-start text-xs sm:text-sm [&_td]:p-1.5 [&_th]:p-1.5 sm:[&_td]:p-3 sm:[&_th]:p-3">
            <caption className="sr-only">
              {tr("قائمة الأسعار الحالية للشركة")}
            </caption>
            <colgroup>
              <col className="w-6 sm:w-10" />
              <col />
              <col className="w-24 sm:w-44" />
              <col className="w-24 sm:w-44" />
            </colgroup>
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr>
                {[
                  "#",
                  tr("القطعة"),
                  tr("سعر البيع شامل الربح"),
                  tr("تكلفة القطعة بدون الربح"),
                ].map((label) => (
                  <th
                    key={label}
                    scope="col"
                    className="p-3 text-start font-semibold"
                  >
                    {tr(label)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.key}
                  className="border-t border-border align-middle"
                >
                  <td className="p-3 text-muted-foreground num">{row.key}</td>
                  <th scope="row" className="p-3 text-start font-medium">
                    <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-3">
                      {renderImage(row)}
                      <bdi dir="ltr" className="min-w-0 max-w-full break-words">
                        {row.name}
                      </bdi>
                    </div>
                  </th>
                  <td className="p-3 num">{renderPrice(row)}</td>
                  <td className="p-3">{renderCost(row)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && (
            <div
              role="status"
              className="space-y-3 p-8 text-center text-muted-foreground"
            >
              <p>
                {filter === "all"
                  ? tr("لا توجد منتجات مطابقة للبحث")
                  : tr(
                      "لا توجد قطع ضمن «{0}»{1}",
                      tr(COST_FILTER_LABELS[filter]),
                      tr(search ? tr(" بهذا الاسم") : ""),
                    )}
              </p>
              <Button
                variant="outline"
                className="min-h-10"
                onClick={() => {
                  if (onSearchChange) onSearchChange({ q: "", filter: "all" });
                  else {
                    setLocalSearch("");
                    setLocalFilter("all");
                  }
                }}
              >
                {tr("إعادة ضبط البحث والتصفية")}
              </Button>
            </div>
          )}
        </div>
      )}
      <RouteLeaveGuard
        dirty={priceDirty}
        pending={pending}
        allowSameRouteSearch
      />
      <UnsavedChangesDialog
        open={leave !== null}
        pending={pending}
        canSave={valid !== null && !conflict && !query.isFetching}
        onSave={async () => {
          const action = leave;
          if (await save()) {
            setLeave(null);
            action?.();
          } else setLeave(null);
        }}
        onDiscard={() => {
          const action = leave;
          setLeave(null);
          discardEdit();
          action?.();
        }}
        onContinue={() => setLeave(null)}
      />
    </section>
  );
}

/** Report link; renders nothing outside a router (unit tests). A dirty/pending price edit goes through the same guard. */
function PieceReportLink({
  itemKey,
  name,
  blocked,
  onBlocked,
}: {
  itemKey: number;
  name: string;
  blocked: boolean;
  onBlocked: (go: () => void) => void;
}) {
  useLanguage();
  const router = useRouter({ warn: false });
  if (!router) return null;
  const params = { itemKey: String(itemKey) };
  return (
    <Button
      size="sm"
      variant="ghost"
      className="min-h-10 max-w-full px-1 text-xs sm:px-3"
      asChild
    >
      <Link
        to="/reports/piece/$itemKey"
        params={params}
        aria-label={tr("تقرير تكلفة {0}", tr(name))}
        onClick={(e) => {
          if (blocked) {
            e.preventDefault();
            onBlocked(
              () =>
                void router.navigate({ to: "/reports/piece/$itemKey", params }),
            );
          }
        }}
      >
        {tr("تقرير")}
      </Link>
    </Button>
  );
}
