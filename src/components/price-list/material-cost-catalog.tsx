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
import { deleteCostMaterial } from "@/lib/piece-cost-api";
import { permissions, useSession } from "@/lib/session";
import {
  RouteLeaveGuard,
  UnsavedChangesDialog,
} from "@/components/app/unsaved-guard";
import { JotunAccountLink, JotunBadge } from "@/components/supplier/jotun-link";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogCancel,
} from "@/components/ui/alert-dialog";
import { translate as tr, useLanguage, currentLanguage } from "@/lib/language";

type Draft = {
  initial?: string;
  id: string;
  name: string;
  unit: CostUnit;
  price: string;
  version: number;
  referenced: boolean;
  /** Optional supplier metadata; initialSupplier decides whether the extended save is needed. */
  supplier: "jotun" | null;
  initialSupplier: "jotun" | null;
};
export function MaterialCostCatalog({ companyId }: { companyId: string }) {
  useLanguage();
  const session = useSession();
  const canDelete =
    session.status === "ready" &&
    session.current?.company_id === companyId &&
    !!session.user?.email_confirmed_at &&
    permissions(session.effectiveRole).seeFinance;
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
  const [deleting, setDeleting] = useState<CostMaterial | null>(null);
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [deleteBlocked, setDeleteBlocked] = useState(false);
  const identity = `${companyId}:${session.user?.id}:${session.effectiveRole}`;
  useEffect(() => {
    setDeleting(null);
    setDeleteError("");
    setDeleteBlocked(false);
  }, [identity]);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const valid = draft ? parseListPrice(draft.price) : null;
  const draftDirty =
    !!draft &&
    JSON.stringify([draft.name, draft.unit, draft.price, draft.supplier]) !==
      draft.initial;
  const [leavePrompt, setLeavePrompt] = useState(false);
  const afterLeave = useRef<null | (() => void)>(null);
  const selectedMaterial = draft?.version
    ? query.data?.find(
        (row) => row.id === draft.id && row.version === draft.version,
      )
    : undefined;
  function confirmDelete(material: CostMaterial) {
    if (!canDelete || material.referenced || pending || deletePending) return;
    setDeleting({ ...material });
    setDeleteError("");
    setDeleteBlocked(false);
  }
  async function remove() {
    if (
      !canDelete ||
      !deleting ||
      deleting.referenced ||
      pending ||
      deletePending ||
      deleteBlocked
    )
      return;
    setDeletePending(true);
    setDeleteError("");
    try {
      await deleteCostMaterial(companyId, deleting.id, deleting.version);
      if (!mounted.current) return;
      client.setQueryData(
        costingKey(companyId, "materials"),
        (rows: CostMaterial[] | undefined) =>
          rows?.filter((row) => row.id !== deleting.id),
      );
      setDeleting(null);
      setDraft((existing) => (existing?.id === deleting.id ? null : existing));
      setSuccess(tr("تم حذف الخامة"));
      try {
        await Promise.all([
          client.invalidateQueries(
            { queryKey: ["piece-costing", companyId] },
            { throwOnError: true },
          ),
          client.invalidateQueries(
            { queryKey: notificationKey(companyId) },
            { throwOnError: true },
          ),
        ]);
      } catch {
        if (mounted.current)
          setSuccess(
            tr(
              "تم حذف الخامة، لكن تعذّر تحديث القائمة؛ أعد التحديث دون تكرار الحذف.",
            ),
          );
      }
    } catch (e) {
      if (!mounted.current) return;
      setDeleteError(e instanceof Error ? e.message : tr("تعذّر حذف الخامة"));
      // Never retry uncertain/stale acknowledgements blindly. Closing + refreshing is required.
      setDeleteBlocked(
        !(
          e instanceof Error &&
          "code" in e &&
          !["CONFLICT", "NOT_FOUND", "MATERIAL_REFERENCED"].includes(
            String(e.code),
          )
        ),
      );
    } finally {
      if (mounted.current) setDeletePending(false);
    }
  }
  function edit(m?: CostMaterial) {
    const next: Draft = m
      ? {
          ...m,
          price: String(m.price_piastres / 100),
          supplier: m.supplier_key ?? null,
          initialSupplier: m.supplier_key ?? null,
        }
      : {
          id: crypto.randomUUID(),
          name: "",
          unit: "piece",
          price: "",
          version: 0,
          referenced: false,
          supplier: null,
          initialSupplier: null,
        };
    setDraft({
      ...next,
      initial: JSON.stringify([
        next.name,
        next.unit,
        next.price,
        next.supplier,
      ]),
    });
    setError("");
    setConflict(false);
    setSuccess("");
  }
  async function reload() {
    const result = await query.refetch();
    // A failed reload keeps everything; a successful one never drops a dirty draft (discard is confirmed separately).
    if (mounted.current && !result.isError) {
      setDraft((existing) =>
        !existing ||
        existing.version === 0 ||
        JSON.stringify([
          existing.name,
          existing.unit,
          existing.price,
          existing.supplier,
        ]) !== existing.initial
          ? existing
          : null,
      );
      setError("");
      setConflict(false);
    }
  }
  async function save(): Promise<boolean> {
    if (
      !draft ||
      valid === null ||
      pending ||
      deletePending ||
      conflict ||
      query.isError ||
      query.isFetching ||
      !draft.name.trim()
    )
      return false;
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
        draft.supplier !== draft.initialSupplier ? draft.supplier : undefined,
      );
      if (!mounted.current) return false;
      client.setQueryData(
        costingKey(companyId, "materials"),
        (rows: CostMaterial[] | undefined) => [
          ...(rows ?? []).filter((row) => row.id !== saved.id),
          saved,
        ],
      );
      setDraft(null);
      try {
        void client.invalidateQueries({ queryKey: notificationKey(companyId) });
        await client.invalidateQueries(
          { queryKey: ["piece-costing", companyId] },
          { throwOnError: true },
        );
      } catch {
        if (mounted.current)
          setSuccess(
            tr(
              "تم حفظ الخامة، لكن تعذّر تحديث الحسابات؛ أعد التحميل دون تكرار الحفظ.",
            ),
          );
        return true;
      }
      if (mounted.current) {
        setDraft(null);
        setSuccess(tr("تم حفظ الخامة وتحديث حسابات القطع"));
      }
      return true;
    } catch (e) {
      if (mounted.current) {
        setError(e instanceof Error ? e.message : tr("تعذّر الحفظ"));
        setConflict(e instanceof Error && "code" in e && e.code === "CONFLICT");
      }
      return false;
    } finally {
      if (mounted.current) setPending(false);
    }
  }
  return (
    <section className="space-y-5">
      <div className="flex flex-wrap gap-2">
        <Input
          className="sm:max-w-sm"
          aria-label={tr("بحث بالخامات")}
          placeholder={tr("بحث بالخامات")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Button
          onClick={() => edit()}
          disabled={
            !!draft ||
            deletePending ||
            !!deleting ||
            query.isError ||
            query.isPending
          }
        >
          <Plus className="h-4 w-4" />
          {tr("خامة جديدة")}
        </Button>
        <Button
          variant="outline"
          disabled={pending || deletePending || !!deleting || query.isFetching}
          onClick={() => {
            if (draftDirty) {
              afterLeave.current = () => void reload();
              setLeavePrompt(true);
            } else void reload();
          }}
        >
          <RefreshCw className="h-4 w-4" />
          {tr("تحديث")}
        </Button>
      </div>
      {query.isError ? (
        <div role="alert">
          <p className="text-destructive">
            {tr("تعذّر تحميل دليل الخامات — ")}
            {tr(query.error.message)}
          </p>
          {success && <p role="status">{success}</p>}
          <Button
            variant="outline"
            onClick={() => void reload()}
            disabled={pending || query.isFetching}
          >
            {tr("إعادة المحاولة")}
          </Button>
        </div>
      ) : query.isPending ? (
        <p role="status">{tr("جارٍ تحميل الخامات…")}</p>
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
              <h2 className="font-semibold">
                {draft.version ? tr("تعديل الخامة") : tr("خامة جديدة")}
              </h2>
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <Label htmlFor="material-name">{tr("اسم الخامة")}</Label>
                  <Input
                    id="material-name"
                    maxLength={120}
                    value={draft.name}
                    disabled={pending}
                    onChange={(e) =>
                      setDraft({ ...draft, name: e.target.value })
                    }
                  />
                </div>
                <div>
                  <Label>{tr("الوحدة")}</Label>
                  <Select
                    value={draft.unit}
                    disabled={pending || draft.referenced}
                    onValueChange={(unit) =>
                      setDraft({ ...draft, unit: unit as CostUnit })
                    }
                  >
                    <SelectTrigger aria-label={tr("وحدة الخامة")}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {COST_UNITS.map((u) => (
                        <SelectItem key={u} value={u}>
                          {tr(COST_UNIT_LABELS[u])}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {draft.referenced && (
                    <p className="mt-1 text-xs text-muted-foreground">
                      {tr("الوحدة ثابتة لارتباطها بتكلفة محفوظة.")}
                    </p>
                  )}
                </div>
                <div>
                  <Label htmlFor="material-price">{tr("سعر الوحدة ج.م")}</Label>
                  <Input
                    id="material-price"
                    dir="ltr"
                    inputMode="decimal"
                    value={draft.price}
                    disabled={pending}
                    aria-invalid={valid === null}
                    onChange={(e) =>
                      setDraft({ ...draft, price: e.target.value })
                    }
                  />
                </div>
                <div>
                  <Label htmlFor="material-supplier">
                    {tr("المورد (اختياري)")}
                  </Label>
                  <select
                    id="material-supplier"
                    className="min-h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    value={draft.supplier ?? "none"}
                    disabled={pending}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        supplier: e.target.value === "jotun" ? "jotun" : null,
                      })
                    }
                  >
                    <option value="none">{tr("غير محدد")}</option>
                    <option value="jotun">{tr("جوتن")}</option>
                  </select>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {tr(
                      "ربط وصفي فقط؛ لا يعني شراءً ولا منتجًا رسميًا من جوتن.",
                    )}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  disabled={
                    pending ||
                    valid === null ||
                    !draft.name.trim() ||
                    conflict ||
                    query.isFetching
                  }
                >
                  {pending ? tr("جارٍ الحفظ…") : tr("حفظ الخامة")}
                </Button>
                {draft.version > 0 && canDelete && (
                  <Button
                    type="button"
                    variant="destructive"
                    disabled={
                      !selectedMaterial ||
                      selectedMaterial.referenced ||
                      pending ||
                      deletePending ||
                      !!deleting ||
                      conflict ||
                      query.isFetching
                    }
                    aria-describedby={
                      draft.referenced ? `material-used-${draft.id}` : undefined
                    }
                    onClick={() => {
                      if (selectedMaterial) confirmDelete(selectedMaterial);
                    }}
                  >
                    {tr("مسح الخامة")}
                  </Button>
                )}
                {draft.version === 0 && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending || deletePending || !!deleting}
                    onClick={() => {
                      if (pending || deletePending || deleting) return;
                      setDraft((existing) =>
                        existing?.version === 0
                          ? {
                              ...existing,
                              name: "",
                              price: "",
                              unit: "piece",
                              supplier: null,
                            }
                          : existing,
                      );
                      setError("");
                      setConflict(false);
                      setSuccess("");
                      setDeleteError("");
                      setDeleteBlocked(false);
                    }}
                  >
                    {tr("مسح الخانات")}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => {
                    if (draftDirty) {
                      setLeavePrompt(true);
                      return;
                    }
                    setDraft(null);
                    setError("");
                  }}
                >
                  {tr("إلغاء")}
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
                  <th className="p-3 text-start">{tr("الخامة")}</th>
                  <th className="w-20 p-3 text-start">{tr("الوحدة")}</th>
                  <th className="w-28 p-3 text-start">{tr("سعر الوحدة")}</th>
                  <th className="w-20 p-2">
                    <span className="sr-only">{tr("تعديل")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {query.data
                  .filter((m) => m.name.includes(search))
                  .map((m) => (
                    <tr id={m.id} key={m.id} className="border-t border-border">
                      <th
                        scope="row"
                        className="break-words p-3 text-start font-medium"
                      >
                        {m.name}
                        {m.supplier_key === "jotun" && (
                          <>
                            <JotunBadge /> <JotunAccountLink />
                          </>
                        )}
                      </th>
                      <td className="p-3">{tr(COST_UNIT_LABELS[m.unit])}</td>
                      <td className="p-3">
                        <bdi dir="ltr">{formatListPrice(m.price_piastres)}</bdi>
                      </td>
                      <td className="p-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          aria-label={tr("تعديل {0}", m.name)}
                          disabled={
                            !!draft || pending || deletePending || !!deleting
                          }
                          onClick={() => edit(m)}
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        {canDelete && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 px-2"
                            aria-label={tr("حذف {0}", m.name)}
                            aria-describedby={
                              m.referenced ? `material-used-${m.id}` : undefined
                            }
                            disabled={
                              m.referenced ||
                              pending ||
                              deletePending ||
                              !!deleting ||
                              draft?.id === m.id ||
                              query.isFetching
                            }
                            onClick={() => confirmDelete(m)}
                          >
                            {tr("حذف")}
                          </Button>
                        )}
                        {m.referenced && (
                          <span
                            id={`material-used-${m.id}`}
                            className="block text-[10px] text-muted-foreground"
                          >
                            {tr(
                              "مرتبطة بتكاليف محفوظة؛ صحّحها أو أضف خامة جديدة",
                            )}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
            {!query.data.length && (
              <p className="p-8 text-center text-muted-foreground">
                {tr("لا توجد خامات تكلفة مسجلة بعد")}
              </p>
            )}
          </div>
        </>
      )}
      <RouteLeaveGuard dirty={draftDirty} pending={pending || deletePending} />
      <UnsavedChangesDialog
        open={leavePrompt}
        pending={pending}
        canSave={
          valid !== null &&
          !!draft?.name.trim() &&
          !conflict &&
          !query.isFetching
        }
        onSave={async () => {
          const next = afterLeave.current;
          afterLeave.current = null;
          setLeavePrompt(false);
          if (await save()) next?.();
        }}
        onDiscard={() => {
          const next = afterLeave.current;
          afterLeave.current = null;
          setLeavePrompt(false);
          setDraft(null);
          setError("");
          next?.();
        }}
        onContinue={() => {
          afterLeave.current = null;
          setLeavePrompt(false);
        }}
      />
      <AlertDialog
        open={!!deleting}
        onOpenChange={(open) => {
          if (!open && !deletePending) setDeleting(null);
        }}
      >
        <AlertDialogContent
          dir={currentLanguage() === "ar" ? "rtl" : "ltr"}
          className="max-w-[calc(100vw-2rem)] sm:max-w-lg"
        >
          <AlertDialogTitle className="break-words">
            {tr("حذف الخامة «")}
            {deleting?.name}»؟
          </AlertDialogTitle>
          <AlertDialogDescription>
            {tr(
              "سيُحذف هذا الإدخال فقط. لا يمكن حذف خامة مرتبطة بأي تكلفة محفوظة؛ يمكنك تصحيح الاسم أو السعر أو إضافة خامة جديدة.",
            )}
          </AlertDialogDescription>
          {deleteError && (
            <p role="alert" className="text-sm text-destructive">
              {deleteError}
              {deleteBlocked &&
                " — أغلق التأكيد وحدّث القائمة قبل المحاولة مجددًا."}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <AlertDialogCancel disabled={deletePending}>
              {tr("إلغاء")}
            </AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={deletePending || deleteBlocked}
              onClick={() => void remove()}
            >
              {deletePending ? tr("جارٍ الحذف…") : tr("حذف")}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
