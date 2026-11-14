import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, Pencil, RefreshCw, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PRICE_LIST, formatListPrice } from "@/lib/price-list";
import { listPriceOverrides, saveListPrice } from "@/lib/price-list-api";
import { parseListPrice, priceListKey } from "@/lib/price-list-prices";

type Edit = { key: number; value: string; version: number };

export function PriceListTable({ companyId }: { companyId: string }) {
  const client = useQueryClient();
  const query = useQuery({ queryKey: priceListKey(companyId), queryFn: ({ signal }) => listPriceOverrides(companyId, signal), retry: false, staleTime: 0 });
  const [search, setSearch] = useState("");
  const [edit, setEdit] = useState<Edit | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [conflict, setConflict] = useState(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const valid = edit ? parseListPrice(edit.value) : null;

  async function reload() {
    const result = await query.refetch();
    if (mounted.current && !result.isError) { setEdit(null); setConflict(false); setError(""); setSuccess(""); }
  }

  async function save() {
    if (!edit || valid === null || pending || query.isError || query.isFetching || conflict) return;
    setPending(true); setError(""); setSuccess("");
    try {
      await saveListPrice(companyId, edit.key, valid, edit.version);
      // Invalidate the captured company, never the newly selected company.
      await client.invalidateQueries({ queryKey: priceListKey(companyId) });
      if (mounted.current) { setEdit(null); setSuccess("تم حفظ السعر"); }
    } catch (e) {
      if (mounted.current) {
        setError(e instanceof Error ? e.message : "تعذّر حفظ السعر؛ حاول مرة أخرى");
        setConflict(e instanceof Error && "code" in e && e.code === "CONFLICT");
      }
    } finally { if (mounted.current) setPending(false); }
  }

  const rows = PRICE_LIST.map((row, index) => ({ ...row, key: index + 1 }))
    .filter((row) => row.name.toLowerCase().includes(search.trim().toLowerCase()));

  return <section aria-label="أسعار المنتجات" className="space-y-4">
    <div className="flex flex-wrap items-center gap-3">
      <div className="relative min-w-0 flex-1 sm:max-w-md">
        <Search className="absolute start-3 top-3 h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <Input aria-label="بحث باسم المنتج" value={search} onChange={(e) => setSearch(e.target.value)} className="ps-9 pe-10" placeholder="بحث باسم المنتج" />
        {search && <Button variant="ghost" size="icon" aria-label="مسح البحث" className="absolute end-0 top-0" onClick={() => setSearch("")}><X className="h-4 w-4" /></Button>}
      </div>
      <Button variant="outline" onClick={() => void reload()} disabled={pending || query.isFetching} aria-label="تحديث القائمة"><RefreshCw className={query.isFetching ? "h-4 w-4 animate-spin" : "h-4 w-4"} />تحديث</Button>
      <span className="text-xs text-muted-foreground">{rows.length} / 26 منتج</span>
    </div>
    {success && <p role="status" className="text-sm font-semibold text-gain">{success}</p>}
    {error && <div role="alert" className="border-s-2 border-destructive bg-destructive/5 p-3 text-sm text-destructive">{error}{conflict && <p className="mt-1">حدّث القائمة قبل تعديل السعر من جديد.</p>}</div>}
    {query.isError ? <div role="alert" className="border border-destructive/30 p-5"><p className="font-semibold text-destructive">تعذّر تحميل الأسعار المحفوظة</p><p className="my-2 break-words text-sm text-muted-foreground">{query.error.message}</p><Button variant="outline" onClick={() => void reload()} disabled={query.isFetching}>إعادة المحاولة</Button></div>
      : query.isPending ? <p role="status" className="py-8 text-muted-foreground">جارٍ تحميل الأسعار…</p>
      : <div className="overflow-x-auto border border-border bg-card">
        <table className="w-full table-fixed text-start text-xs sm:text-sm [&_td]:p-1.5 [&_th]:p-1.5 sm:[&_td]:p-3 sm:[&_th]:p-3">
          <caption className="sr-only">قائمة الأسعار الحالية للشركة</caption>
          <colgroup><col className="w-7 sm:w-12" /><col /><col className="w-24 sm:w-36" /><col className="w-20 sm:w-40" /></colgroup>
          <thead className="bg-muted text-xs text-muted-foreground"><tr>{["#", "المنتج", "السعر ج.م", "الإجراء"].map((label) => <th key={label} scope="col" className="p-3 text-start font-semibold">{label}</th>)}</tr></thead>
          <tbody>{rows.map((row) => {
            const override = query.data.find((r) => r.item_key === row.key);
            const price = override?.price_piastres ?? row.pricePiastres;
            const editing = edit?.key === row.key;
            const id = `price-${companyId}-${row.key}`;
            return <tr key={row.key} className="border-t border-border align-middle">
              <td className="p-3 text-muted-foreground num">{row.key}</td>
              <th scope="row" className="p-3 text-start font-medium"><div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:gap-3"><img src={row.imageUrl} alt={row.name} width="56" height="56" className="h-10 w-10 shrink-0 object-contain sm:h-14 sm:w-14" /><bdi dir="ltr" className="min-w-0 max-w-full break-words">{row.name}</bdi></div></th>
              <td className="p-3 num">{editing ? <><label htmlFor={id} className="sr-only">سعر {row.name} بالجنيه</label><Input id={id} dir="ltr" inputMode="decimal" autoFocus value={edit.value} disabled={pending} aria-invalid={valid === null} aria-describedby={valid === null ? `${id}-error` : undefined} onChange={(e) => setEdit({ ...edit, value: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void save(); } if (e.key === "Escape" && !pending) { setEdit(null); setError(""); } }} />{valid === null && <p id={`${id}-error`} className="mt-1 text-xs text-destructive">من 0 إلى 100,000,000 ج.م؛ منزلتان عشريتان كحد أقصى.</p>}</> : <bdi dir="ltr" className="whitespace-nowrap font-semibold">{formatListPrice(price)}</bdi>}</td>
              <td className="p-3">{editing ? <div className="flex flex-col gap-1"><Button size="sm" className="gap-1 px-1 text-xs sm:px-3" onClick={() => void save()} disabled={pending || valid === null || conflict || query.isFetching}>{pending ? <Loader2 className="h-4 w-4 animate-spin" aria-label="جارٍ الحفظ" /> : <Check className="h-4 w-4" />}حفظ</Button><Button size="sm" variant="ghost" className="gap-1 px-1 text-xs sm:px-3" onClick={() => { setEdit(null); setError(""); }} disabled={pending}><X className="h-4 w-4" />إلغاء</Button></div>
                : <Button size="sm" variant="outline" className="gap-1 px-1 text-xs sm:px-3" disabled={pending || edit !== null || conflict || query.isFetching} aria-label={`تعديل سعر ${row.name}`} onClick={() => { setEdit({ key: row.key, value: String(price / 100), version: override?.version ?? 0 }); setError(""); setSuccess(""); }}><Pencil className="h-3.5 w-3.5" />تعديل</Button>}</td>
            </tr>;
          })}</tbody>
        </table>
        {rows.length === 0 && <p role="status" className="p-8 text-center text-muted-foreground">لا توجد منتجات مطابقة للبحث</p>}
      </div>}
  </section>;
}