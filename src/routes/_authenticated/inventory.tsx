import { useMemo, useState, type FormEvent } from "react";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { PackagePlus, PackageMinus, Plus, Warehouse } from "lucide-react";
import { toast } from "sonner";

import { AppShell } from "@/components/app/app-shell";
import { Field, MoneyInput, QtyInput } from "@/components/app/fields";
import { EmptyState, ErrorBlock, LoadingBlock, Panel } from "@/components/app/ui-bits";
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
import { formatDateTime, formatEgp, formatInt } from "@/lib/format";
import { pageHead } from "@/lib/seo";
import { permissions, useCompany } from "@/lib/session";
import {
  createMaterial,
  issueMaterial,
  listMaterialFinance,
  listMaterials,
  listMovementCosts,
  listMovements,
  receiveMaterial,
} from "@/lib/warsha-api";
import { MOVEMENT_LABELS, type RawMaterial } from "@/lib/warsha-types";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/inventory")({
  head: () => pageHead("المخزون — رابط محفوظ في ورشة", "رابط المخزون السابق ينتقل إلى قائمة القطع والتكلفة الداخلية."),
  beforeLoad: () => { throw redirect({ to: "/price-list", replace: true }); },
});

function NewMaterialDialog({ companyId }: { companyId: string }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [unit, setUnit] = useState("");
  const [minStock, setMinStock] = useState("0");
  const qc = useQueryClient();

  const mutation = useMutation({
    mutationFn: () => {
      const min = parseWholeQty(minStock);
      if (min === null) throw new Error("حد التنبيه يجب أن يكون عدداً صحيحاً");
      return createMaterial(companyId, name, unit, min);
    },
    onSuccess: () => {
      toast.success("أُضيفت الخامة");
      setOpen(false);
      setName("");
      setUnit("");
      setMinStock("0");
      void qc.invalidateQueries({ queryKey: ["materials", companyId] });
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus className="h-4 w-4" aria-hidden="true" />
          خامة جديدة
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>خامة جديدة</DialogTitle>
          <DialogDescription>عرّف الخامة ووحدة قياسها وحد التنبيه. الكمية تُضاف لاحقاً عبر التوريد.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            mutation.mutate();
          }}
        >
          <Field label="اسم الخامة" htmlFor="mat-name">
            <Input id="mat-name" required maxLength={120} value={name} onChange={(e) => setName(e.target.value)} placeholder="مثال: خشب زان" />
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="وحدة القياس" htmlFor="mat-unit">
              <Input id="mat-unit" required maxLength={30} value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="متر، لوح، لتر…" />
            </Field>
            <Field label="حد التنبيه" htmlFor="mat-min" hint="تنبيه عند بلوغ هذا الحد أو أقل">
              <QtyInput id="mat-min" value={minStock} onChange={setMinStock} />
            </Field>
          </div>
          <Button type="submit" className="w-full" disabled={mutation.isPending}>
            {mutation.isPending ? "جارٍ الحفظ…" : "إضافة الخامة"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ReceiveDialog({ companyId, materials }: { companyId: string; materials: RawMaterial[] }) {
  const [open, setOpen] = useState(false);
  const [materialId, setMaterialId] = useState("");
  const [qty, setQty] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [note, setNote] = useState("");
  const qc = useQueryClient();

  const mutation = useMutation({
    mutationFn: () => {
      const q = parseWholeQty(qty);
      const c = parseEgpToPiastres(unitCost);
      if (!materialId) throw new Error("اختر الخامة");
      if (q === null || q <= 0) throw new Error("الكمية يجب أن تكون عدداً صحيحاً أكبر من صفر");
      if (c === null) throw new Error("تكلفة الوحدة غير صالحة");
      return receiveMaterial(materialId, q, c, note);
    },
    onSuccess: () => {
      toast.success("سُجّل التوريد وتحدّث المتوسط المرجّح");
      setOpen(false);
      setQty("");
      setUnitCost("");
      setNote("");
      void qc.invalidateQueries({ queryKey: ["materials", companyId] });
      void qc.invalidateQueries({ queryKey: ["material-finance", companyId] });
      void qc.invalidateQueries({ queryKey: ["movements", companyId] });
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <PackagePlus className="h-4 w-4" aria-hidden="true" />
          توريد
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>توريد خامة</DialogTitle>
          <DialogDescription>إضافة كمية جديدة بتكلفتها — يُعاد حساب متوسط التكلفة المرجّح تلقائياً.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            mutation.mutate();
          }}
        >
          <Field label="الخامة">
            <Select value={materialId} onValueChange={setMaterialId}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="اختر الخامة" />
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
          <div className="grid grid-cols-2 gap-4">
            <Field label="الكمية الواردة">
              <QtyInput value={qty} onChange={setQty} />
            </Field>
            <Field label="تكلفة الوحدة">
              <MoneyInput value={unitCost} onChange={setUnitCost} />
            </Field>
          </div>
          <Field label="ملاحظة (اختياري)" htmlFor="rcv-note">
            <Input id="rcv-note" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="رقم الفاتورة أو المورد" />
          </Field>
          <Button type="submit" className="w-full" disabled={mutation.isPending}>
            {mutation.isPending ? "جارٍ التسجيل…" : "تسجيل التوريد"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function IssueDialog({ companyId, materials }: { companyId: string; materials: RawMaterial[] }) {
  const [open, setOpen] = useState(false);
  const [materialId, setMaterialId] = useState("");
  const [qty, setQty] = useState("");
  const [reason, setReason] = useState("");
  const qc = useQueryClient();

  const mutation = useMutation({
    mutationFn: () => {
      const q = parseWholeQty(qty);
      if (!materialId) throw new Error("اختر الخامة");
      if (q === null || q <= 0) throw new Error("الكمية يجب أن تكون عدداً صحيحاً أكبر من صفر");
      if (reason.trim().length < 3) throw new Error("سبب الصرف مطلوب (3 أحرف على الأقل)");
      return issueMaterial(materialId, q, reason);
    },
    onSuccess: () => {
      toast.success("سُجّل الصرف");
      setOpen(false);
      setQty("");
      setReason("");
      void qc.invalidateQueries({ queryKey: ["materials", companyId] });
      void qc.invalidateQueries({ queryKey: ["material-finance", companyId] });
      void qc.invalidateQueries({ queryKey: ["movements", companyId] });
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline">
          <PackageMinus className="h-4 w-4" aria-hidden="true" />
          صرف
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>صرف خامة</DialogTitle>
          <DialogDescription>صرف خارج الإنتاج (هالك، عينة…). السبب إلزامي ويُسجَّل في التدقيق.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            mutation.mutate();
          }}
        >
          <Field label="الخامة">
            <Select value={materialId} onValueChange={setMaterialId}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder="اختر الخامة" />
              </SelectTrigger>
              <SelectContent>
                {materials.map((m) => (
                  <SelectItem key={m.id} value={m.id}>
                    {m.name} — متاح {formatInt(m.stock_qty)} {m.unit}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label="الكمية">
              <QtyInput value={qty} onChange={setQty} />
            </Field>
            <Field label="السبب" htmlFor="issue-reason">
              <Input id="issue-reason" required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="مثال: عينة لعميل" />
            </Field>
          </div>
          <Button type="submit" className="w-full" disabled={mutation.isPending}>
            {mutation.isPending ? "جارٍ التسجيل…" : "تسجيل الصرف"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function InventoryPage() {
  const { companyId, role } = useCompany();
  const perms = permissions(role);

  const materials = useQuery({ queryKey: ["materials", companyId], queryFn: () => listMaterials(companyId) });
  const finance = useQuery({
    queryKey: ["material-finance", companyId],
    queryFn: () => listMaterialFinance(companyId),
    enabled: perms.seeFinance,
  });
  const movements = useQuery({
    queryKey: ["movements", companyId],
    queryFn: () => listMovements(companyId),
    enabled: perms.seeMovements,
  });
  const movementCosts = useQuery({
    queryKey: ["movement-costs", companyId],
    queryFn: () => listMovementCosts(companyId),
    enabled: perms.seeFinance,
  });

  const financeById = useMemo(
    () => new Map((finance.data ?? []).map((f) => [f.material_id, f])),
    [finance.data],
  );
  const costByMovement = useMemo(
    () => new Map((movementCosts.data ?? []).map((c) => [c.movement_id, c])),
    [movementCosts.data],
  );

  if (materials.isPending) {
    return (
      <AppShell title="المخزون">
        <LoadingBlock />
      </AppShell>
    );
  }
  if (materials.error) {
    return (
      <AppShell title="المخزون">
        <ErrorBlock message={materials.error.message} onRetry={() => void materials.refetch()} />
      </AppShell>
    );
  }

  const mats = materials.data ?? [];

  return (
    <AppShell
      title="المخزون"
      description={
        perms.seeFinance
          ? "الخامات والكميات وقيمة المخزون بالمتوسط المرجّح."
          : "كميات الخامات وحدود التنبيه — القيم المالية متاحة للمالك والمحاسب فقط."
      }
      actions={
        <>
          {perms.manageMaterialDefs && <NewMaterialDialog companyId={companyId} />}
          {perms.receiveMaterials && mats.length > 0 && <ReceiveDialog companyId={companyId} materials={mats} />}
          {perms.issueMaterials && mats.length > 0 && <IssueDialog companyId={companyId} materials={mats} />}
        </>
      }
    >
      <Panel title="الخامات" description={perms.seeFinance ? "الكميات الحالية وقيمة كل خامة" : "الكميات الحالية وحدود التنبيه"}>
        {mats.length === 0 ? (
          <EmptyState
            icon={Warehouse}
            title="لا توجد خامات بعد"
            description="عرّف أول خامة ثم سجّل توريدها بتكلفتها ليبدأ حساب المتوسط المرجّح."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th className="pb-2 pe-4 text-start font-medium">الخامة</th>
                  <th className="pb-2 pe-4 text-start font-medium">المخزون</th>
                  <th className="pb-2 pe-4 text-start font-medium">حد التنبيه</th>
                  {perms.seeFinance && <th className="pb-2 pe-4 text-start font-medium">متوسط تكلفة الوحدة</th>}
                  {perms.seeFinance && <th className="pb-2 text-start font-medium">قيمة المخزون</th>}
                </tr>
              </thead>
              <tbody>
                {mats.map((m) => {
                  const f = financeById.get(m.id);
                  const avg = f && m.stock_qty > 0 ? Math.round(f.stock_value_piastres / m.stock_qty) : null;
                  const low = m.min_stock > 0 && m.stock_qty <= m.min_stock;
                  return (
                    <tr key={m.id} className="border-b border-border/60 last:border-0">
                      <td className="py-2.5 pe-4 font-medium">{m.name}</td>
                      <td className="num py-2.5 pe-4">
                        {formatInt(m.stock_qty)} {m.unit}
                        {low && (
                          <span className="ms-2 rounded-full bg-brass-soft px-2 py-0.5 text-[10px] font-semibold text-brass">
                            منخفض
                          </span>
                        )}
                      </td>
                      <td className="num py-2.5 pe-4 text-muted-foreground">{formatInt(m.min_stock)}</td>
                      {perms.seeFinance && <td className="num py-2.5 pe-4">{avg !== null ? formatEgp(avg) : "—"}</td>}
                      {perms.seeFinance && (
                        <td className="num py-2.5 font-semibold">{f ? formatEgp(f.stock_value_piastres) : "—"}</td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      {perms.seeMovements && (
        <Panel className="mt-6" title="حركات المخزون" description="آخر الحركات المسجلة — لا تُعدّل ولا تُحذف">
          {movements.isPending ? (
            <LoadingBlock />
          ) : (movements.data ?? []).length === 0 ? (
            <EmptyState icon={Warehouse} title="لا توجد حركات بعد" description="التوريد والصرف والاستهلاك والإنتاج والمبيعات تظهر هنا." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-xs text-muted-foreground">
                    <th className="pb-2 pe-4 text-start font-medium">التاريخ</th>
                    <th className="pb-2 pe-4 text-start font-medium">النوع</th>
                    <th className="pb-2 pe-4 text-start font-medium">الصنف</th>
                    <th className="pb-2 pe-4 text-start font-medium">الكمية</th>
                    <th className="pb-2 pe-4 text-start font-medium">الرصيد بعد</th>
                    <th className="pb-2 pe-4 text-start font-medium">السبب</th>
                    {perms.seeFinance && <th className="pb-2 text-start font-medium">التكلفة</th>}
                  </tr>
                </thead>
                <tbody>
                  {(movements.data ?? []).map((mv) => {
                    const c = costByMovement.get(mv.id);
                    return (
                      <tr key={mv.id} className="border-b border-border/60 last:border-0">
                        <td className="py-2.5 pe-4 text-muted-foreground">{formatDateTime(mv.created_at)}</td>
                        <td className="py-2.5 pe-4">
                          <span
                            className={cn(
                              "rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                              mv.kind === "material_receive" && "bg-gain-soft text-gain",
                              mv.kind === "material_issue" && "bg-brass-soft text-brass",
                              mv.kind === "material_consume" && "bg-primary-soft text-primary",
                              mv.kind === "product_in" && "bg-gain-soft text-gain",
                              mv.kind === "product_sale" && "bg-muted text-muted-foreground",
                            )}
                          >
                            {MOVEMENT_LABELS[mv.kind]}
                          </span>
                        </td>
                        <td className="py-2.5 pe-4 font-medium">{mv.item_name}</td>
                        <td className="num py-2.5 pe-4">{formatInt(mv.quantity)}</td>
                        <td className="num py-2.5 pe-4 text-muted-foreground">{formatInt(mv.balance_after)}</td>
                        <td className="py-2.5 pe-4 text-muted-foreground">{mv.reason ?? "—"}</td>
                        {perms.seeFinance && (
                          <td className="num py-2.5">{c ? formatEgp(c.total_cost_piastres) : "—"}</td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}
    </AppShell>
  );
}
