import { useRef, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Pencil, RefreshCw } from "lucide-react";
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
import { COST_UNITS, COST_UNIT_LABELS, type CostUnit } from "@/lib/costing";
import {
  costingKey,
  listCostMaterials,
  saveCostMaterial,
  type CostMaterial,
} from "@/lib/piece-cost-api";
import { formatListPrice } from "@/lib/price-list";
import { parseListPrice } from "@/lib/price-list-prices";
import { notificationKey } from "@/lib/price-notification-key";

type Draft = {
  id: string;
  name: string;
  unit: CostUnit;
  price: string;
  version: number;
  referenced: boolean;
};
export function MaterialCostCatalog({ companyId }: { companyId: string }) {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: costingKey(companyId, "materials"),
    queryFn: ({ signal }) => listCostMaterials(companyId, signal),
    retry: false,
  });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [success, setSuccess] = useState("");
  const [search, setSearch] = useState("");
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const valid = draft ? parseListPrice(draft.price) : null;
  function edit(m?: CostMaterial) {
    setDraft(
      m
        ? { ...m, price: String(m.price_piastres / 100) }
        : {
            id: crypto.randomUUID(),
            name: "",
            unit: "piece",
            price: "",
            version: 0,
            referenced: false,
          },
    );
    setError("");
    setConflict(false);
    setSuccess("");
  }
  async function reload() {
    const result = await query.refetch();
    if (mounted.current && !result.isError) {
      setDraft(null);
      setError("");
      setConflict(false);
    }
  }
  async function save() {
    if (
      !draft ||
      valid === null ||
      pending ||
      conflict ||
      query.isError ||
      query.isFetching ||
      !draft.name.trim()
    )
      return;
    setPending(true);
    setError("");
    try {
      const saved = await saveCostMaterial(
        companyId,
        draft.id,
        draft.name.trim(),
        draft.unit,
        valid,
        draft.version,
      );
      if (!mounted.current) return;
      client.setQueryData(costingKey(companyId, "materials"), (rows: CostMaterial[] | undefined) =>
        [...(rows ?? []).filter((row) => row.id !== saved.id), saved]);
      setDraft(null);
      try {
        void client.invalidateQueries({ queryKey: notificationKey(companyId) });
        await client.invalidateQueries({ queryKey: ["piece-costing", companyId] }, { throwOnError: true });
      } catch {
        if (mounted.current) setSuccess("تم حفظ الخامة، لكن تعذّر تحديث الحسابات؛ أعد التحميل دون تكرار الحفظ.");
        return;
      }
      if (mounted.current) {
        setDraft(null);
        setSuccess("تم حفظ الخامة وتحديث حسابات القطع");
      }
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
    <section className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <Input
          className="sm:max-w-sm"
          aria-label="بحث بالخامات"
          placeholder="بحث بالخامات"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button onClick={() => edit()} disabled={!!draft || query.isError || query.isPending}>
          <Plus className="h-4 w-4" />
          خامة جديدة
        </Button>
        <Button
          variant="outline"
          disabled={pending || query.isFetching}
          onClick={() => void reload()}
        >
          <RefreshCw className="h-4 w-4" />
          تحديث
        </Button>
      </div>
      {query.isError ? (
        <div role="alert">
          <p className="text-destructive">تعذّر تحميل دليل الخامات — {query.error.message}</p>
          {success && <p role="status">{success}</p>}
          <Button variant="outline" onClick={() => void reload()} disabled={pending || query.isFetching}>
            إعادة المحاولة
          </Button>
        </div>
      ) : query.isPending ? (
        <p role="status">جارٍ تحميل الخامات…</p>
      ) : (
        <>
          {draft && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void save();
              }}
              className="space-y-4 border-y border-border py-5"
            >
              <h2 className="font-semibold">{draft.version ? "تعديل الخامة" : "خامة جديدة"}</h2>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label htmlFor="material-name">اسم الخامة</Label>
                  <Input
                    id="material-name"
                    maxLength={120}
                    value={draft.name}
                    disabled={pending}
                    onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  />
                </div>
                <div>
                  <Label>الوحدة</Label>
                  <Select
                    value={draft.unit}
                    disabled={pending || draft.referenced}
                    onValueChange={(unit) => setDraft({ ...draft, unit: unit as CostUnit })}
                  >
                    <SelectTrigger aria-label="وحدة الخامة">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {COST_UNITS.map((u) => (
                        <SelectItem key={u} value={u}>
                          {COST_UNIT_LABELS[u]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {draft.referenced && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      الوحدة ثابتة لارتباطها بتكلفة محفوظة.
                    </p>
                  )}
                </div>
                <div>
                  <Label htmlFor="material-price">سعر الوحدة ج.م</Label>
                  <Input
                    id="material-price"
                    dir="ltr"
                    inputMode="decimal"
                    value={draft.price}
                    disabled={pending}
                    aria-invalid={valid === null}
                    onChange={(e) => setDraft({ ...draft, price: e.target.value })}
                  />
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  type="submit"
                  disabled={
                    pending || valid === null || !draft.name.trim() || conflict || query.isFetching
                  }
                >
                  {pending ? "جارٍ الحفظ…" : "حفظ الخامة"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => {
                    setDraft(null);
                    setError("");
                  }}
                >
                  إلغاء
                </Button>
              </div>
            </form>
          )}
          {success && (
            <p role="status" className="text-sm text-gain">
              {success}
            </p>
          )}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
              {conflict && " — حدّث القائمة أولاً."}
            </p>
          )}
          <div className="border border-border bg-card">
            <table className="w-full table-fixed text-sm">
              <thead className="bg-muted text-xs text-muted-foreground">
                <tr>
                  <th className="p-3 text-start">الخامة</th>
                  <th className="w-20 p-3 text-start">الوحدة</th>
                  <th className="w-28 p-3 text-start">سعر الوحدة</th>
                  <th className="w-12 p-3">
                    <span className="sr-only">تعديل</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {query.data
                  .filter((m) => m.name.includes(search))
                  .map((m) => (
                    <tr key={m.id} className="border-t border-border">
                      <th scope="row" className="break-words p-3 text-start font-medium">
                        {m.name}
                      </th>
                      <td className="p-3">{COST_UNIT_LABELS[m.unit]}</td>
                      <td className="p-3">
                        <bdi dir="ltr">{formatListPrice(m.price_piastres)}</bdi>
                      </td>
                      <td>
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={`تعديل ${m.name}`}
                          disabled={!!draft || pending}
                          onClick={() => edit(m)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
            {!query.data.length && (
              <p className="p-8 text-center text-muted-foreground">لا توجد خامات تكلفة مسجلة بعد</p>
            )}
          </div>
        </>
      )}
    </section>
  );
}
