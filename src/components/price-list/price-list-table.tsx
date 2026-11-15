import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, Pencil, RefreshCw, Search, X, ImageOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PRICE_LIST, formatListPrice } from "@/lib/price-list";
import { listPriceOverrides, saveListPrice } from "@/lib/price-list-api";
import { parseListPrice, priceListKey } from "@/lib/price-list-prices";
import { costingKey, listCostMaterials, listPieceRecipes } from "@/lib/piece-cost-api";
import { PieceCostEditor } from "./piece-cost-editor";
import { FictionalPriceNotice } from "./fictional-price-notice";
import { notificationKey } from "@/lib/price-notification-key";

import { PdfImporter } from "./pdf-importer";
import { readPdfCatalog, pdfCatalogKey } from "@/lib/pdf-import/catalog";

type Edit = { key: number; value: string; version: number };

export function PriceListTable({ companyId }: { companyId: string }) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: priceListKey(companyId),
    queryFn: ({ signal }) => listPriceOverrides(companyId, signal),
    retry: false,
    staleTime: 0,
  });
  const catalog = useQuery({queryKey:pdfCatalogKey(companyId),queryFn:({signal})=>readPdfCatalog(companyId,signal),retry:false});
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
  const [search, setSearch] = useState("");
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

  async function reload() {
    const results = await Promise.all([materials.refetch(), recipes.refetch(), query.refetch(), catalog.refetch()]);
    if (results.some((result) => result.isError)) {
      if (mounted.current) setError("تعذّر تحديث القائمة؛ احتفظنا بالتعديلات، حاول مرة أخرى.");
      return false;
    }
    if (mounted.current) {
      setEdit(null);
      setConflict(false);
      setError("");
      setSuccess("");
    }
    return true;
  }

  async function save() {
    if (!edit || valid === null || pending || query.isError || query.isFetching || conflict) return;
    setPending(true);
    setError("");
    setSuccess("");
    try {
      const saved = await saveListPrice(companyId, edit.key, valid, edit.version);
      if (!mounted.current) return;
      client.setQueryData(priceListKey(companyId), (rows: typeof query.data) =>
        rows?.map((row) => row.item_key === saved.item_key ? saved : row));
      setEdit(null);
      void client.invalidateQueries({ queryKey: notificationKey(companyId) });
      void client.invalidateQueries({ queryKey: costingKey(companyId, "events") });
      // Invalidate the captured company, never the newly selected company.
      try {
        await client.invalidateQueries({ queryKey: priceListKey(companyId) }, { throwOnError: true });
      } catch {
        if (mounted.current) setSuccess("تم حفظ السعر، لكن تعذّر تحديث القائمة؛ أعد التحميل دون تكرار الحفظ.");
        return;
      }
      if (mounted.current) {
        setEdit(null);
        setSuccess("تم حفظ السعر");
      }
    } catch (e) {
      if (mounted.current) {
        setError(e instanceof Error ? e.message : "تعذّر حفظ السعر؛ حاول مرة أخرى");
        setConflict(e instanceof Error && "code" in e && e.code === "CONFLICT");
      }
    } finally {
      if (mounted.current) setPending(false);
    }
  }

  const rows = (catalog.data?.pieces ?? PRICE_LIST.map((row,index)=>({...row,key:index+1}))).filter((row) =>
    row.name.toLowerCase().includes(search.trim().toLowerCase()),
  );

  return (
    <section aria-label="أسعار المنتجات" className="space-y-4">
      <FictionalPriceNotice />
      <PdfImporter companyId={companyId}/>
      {catalog.isError && <p role="alert" className="text-sm">تعذّر تحميل القطع المضافة والتكاليف المستوردة؛ لا توجد قيم بديلة. أعد التحديث بعد تفعيل الاستيراد.</p>}
      {detail !== null && materials.data && (
        <PieceCostEditor
          key={`${companyId}:${detail}`}
          companyId={companyId}
          itemKey={detail}
          name={catalog.data?.pieces.find(p=>p.key===detail)?.name ?? PRICE_LIST[detail - 1]?.name ?? ""}
          sellingPrice={query.data?.find((r) => r.item_key === detail)?.price_piastres ?? 0}
          materials={materials.data}
          recipe={recipes.data?.find((r) => r.item_key === detail)}
          dataUnavailable={query.isError || materials.isError || recipes.isError || query.isFetching || materials.isFetching || recipes.isFetching}
          onClose={() => setDetail(null)}
          onSaved={async () => {
            if (!mounted.current) return;
            await client.invalidateQueries({ queryKey: costingKey(companyId, "recipes") }, { throwOnError: true });
            if (mounted.current) setSuccess("تم حفظ تفاصيل التكلفة");
          }}
          onRefresh={async () => {
            if (!await reload()) throw new Error("تعذّر تحديث التفاصيل؛ احتفظنا بالتعديلات، حاول مرة أخرى.");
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
            aria-label="بحث باسم المنتج"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="ps-9 pe-10"
            placeholder="بحث باسم المنتج"
          />
          {search && (
            <Button
              variant="ghost"
              size="icon"
              aria-label="مسح البحث"
              className="absolute end-0 top-0"
              onClick={() => setSearch("")}
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
        <Button
          variant="outline"
          onClick={() => void reload()}
          disabled={pending || query.isFetching}
          aria-label="تحديث القائمة"
        >
          <RefreshCw className={query.isFetching ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
          تحديث
        </Button>
        <span className="text-xs text-muted-foreground">{rows.length} / {catalog.data?.pieces.length ?? 26} منتج</span>
      </div>
      {success && (
        <p role="status" className="text-sm font-semibold text-gain">
          {success}
        </p>
      )}
      {(materials.isError || recipes.isError) && (
        <div role="alert" className="border-s-2 border-destructive p-3 text-sm">
          تعذّر تحميل تفاصيل التكلفة. الأسعار مستقلة؛ حساب التكلفة معطّل حتى نجاح التحميل.
          <Button variant="ghost" onClick={() => void reload()}>
            إعادة المحاولة
          </Button>
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="border-s-2 border-destructive bg-destructive/5 p-3 text-sm text-destructive"
        >
          {error}
          {conflict && <p className="mt-1">حدّث القائمة قبل تعديل السعر من جديد.</p>}
        </div>
      )}
      {query.isError ? (
        <div role="alert" className="border border-destructive/30 p-5">
          <p className="font-semibold text-destructive">تعذّر تحميل الأسعار المحفوظة</p>
          <p className="my-2 break-words text-sm text-muted-foreground">{query.error.message}</p>
          <Button variant="outline" onClick={() => void reload()} disabled={query.isFetching}>
            إعادة المحاولة
          </Button>
        </div>
      ) : query.isPending ? (
        <p role="status" className="py-8 text-muted-foreground">
          جارٍ تحميل الأسعار…
        </p>
      ) : (
        <div className="overflow-x-auto border border-border bg-card">
          <table className="w-full table-fixed text-start text-xs sm:text-sm [&_td]:p-1.5 [&_th]:p-1.5 sm:[&_td]:p-3 sm:[&_th]:p-3">
            <caption className="sr-only">قائمة الأسعار الحالية للشركة</caption>
            <colgroup>
              <col className="w-6 sm:w-10" />
              <col />
              <col className="w-24 sm:w-44" />
              <col className="w-24 sm:w-44" />
            </colgroup>
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr>
                {["#", "القطعة", "سعر البيع شامل الربح", "تكلفة القطعة بدون الربح"].map((label) => (
                  <th key={label} scope="col" className="p-3 text-start font-semibold">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const override = query.data.find((r) => r.item_key === row.key);
                const price = override?.price_piastres;
                const declared = catalog.data?.declared.find(d=>d.item_key===row.key);
                const editing = edit?.key === row.key;
                const recipe = recipes.data?.find((r) => r.item_key === row.key);
                const id = `price-${companyId}-${row.key}`;
                return (
                  <tr key={row.key} className="border-t border-border align-middle">
                    <td className="p-3 text-muted-foreground num">{row.key}</td>
                    <th scope="row" className="p-3 text-start font-medium">
                      <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-3">
                        {row.imageUrl ? <img
                          src={row.imageUrl}
                          alt={row.name}
                          width="56"
                          height="56"
                          className="h-10 w-10 shrink-0 object-contain sm:h-14 sm:w-14"
                        /> : <span role="img" aria-label={`لا توجد صورة لـ ${row.name}`} className="flex h-10 w-10 shrink-0 items-center justify-center border border-border text-muted-foreground sm:h-14 sm:w-14"><ImageOff className="h-5 w-5"/></span>}
                        <bdi dir="ltr" className="min-w-0 max-w-full break-words">
                          {row.name}
                        </bdi>
                      </div>
                    </th>
                    <td className="p-3 num">
                      <div className="space-y-2">
                        {editing ? (
                          <>
                            <label htmlFor={id} className="sr-only">
                              سعر {row.name} بالجنيه
                            </label>
                            <Input
                              id={id}
                              dir="ltr"
                              inputMode="decimal"
                              autoFocus
                              value={edit.value}
                              disabled={pending}
                              aria-invalid={valid === null}
                              onChange={(e) => setEdit({ ...edit, value: e.target.value })}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  void save();
                                }
                                if (e.key === "Escape" && !pending) setEdit(null);
                              }}
                            />
                            {valid === null && (
                              <p className="text-xs text-destructive">
                                مبلغ موجب أو صفر؛ منزلتان عشريتان.
                              </p>
                            )}
                            <Button
                              size="sm"
                              className="w-full gap-1 px-1 text-xs"
                              onClick={() => void save()}
                              disabled={pending || valid === null || conflict || query.isFetching}
                            >
                              {pending ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : (
                                <Check className="h-4 w-4" />
                              )}
                              حفظ
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="w-full px-1 text-xs"
                              disabled={pending}
                              onClick={() => {
                                setEdit(null);
                                setError("");
                              }}
                            >
                              إلغاء
                            </Button>
                          </>
                        ) : (
                          <>
                            <bdi dir="ltr" className="block break-words font-semibold">
                              {price === undefined ? "لم يُحدد سعر بيع" : formatListPrice(price)}
                            </bdi>
                            <Button
                              size="sm"
                              variant="ghost"
                              className="gap-1 px-1 text-xs"
                              disabled={pending || edit !== null || conflict || query.isFetching || (row.key>26 && !catalog.isSuccess)}
                              aria-label={`تعديل سعر ${row.name}`}
                              onClick={() => {
                                setEdit({
                                  key: row.key,
                                  value: price === undefined ? "" : String(price / 100),
                                  version: override?.version ?? 0,
                                });
                                setError("");
                                setSuccess("");
                              }}
                            >
                              <Pencil className="h-3 w-3" />
                              تعديل
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                    <td className="p-3">
                      <div className="space-y-2">
                        {declared && <div className="text-xs"><span>تكلفة مستوردة من PDF</span><bdi className="block">{formatListPrice(declared.cost_piastres)}</bdi><span className="block break-words">{declared.filename} · صفحة {declared.source_page}</span>{recipe && <span className="block">فرق المصدرين: {formatListPrice(Math.abs(recipe.current_total_piastres-declared.cost_piastres))}</span>}</div>}
                        <span className="block text-[10px] text-muted-foreground">محسوبة من تفاصيل التصنيع</span>
                        {recipes.isPending ? (
                          <span className="text-muted-foreground">جارٍ التحميل…</span>
                        ) : recipes.isError ? (
                          <span>غير متاحة</span>
                        ) : recipe ? (
                          <>
                            <bdi dir="ltr" className="block font-semibold text-primary">
                              {formatListPrice(recipe.current_total_piastres)}
                            </bdi>
                            {recipe.materials_changed && (
                              <span className="block text-[10px] text-brass">تغيّرت الخامات</span>
                            )}
                          </>
                        ) : (
                          <span className="text-muted-foreground">لم تُحسب بعد</span>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          className="max-w-full px-1 text-xs sm:px-3"
                          aria-label={`تفاصيل تكلفة ${row.name}`}
                          disabled={
                            materials.isError ||
                            recipes.isError ||
                            materials.isPending ||
                            recipes.isPending ||
                            pending
                          }
                          onClick={() => setDetail(row.key)}
                        >
                          التفاصيل
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.length === 0 && (
            <p role="status" className="p-8 text-center text-muted-foreground">
              لا توجد منتجات مطابقة للبحث
            </p>
          )}
        </div>
      )}
    </section>
  );
}
