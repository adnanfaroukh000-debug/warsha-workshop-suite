import { useMemo, useState, type FormEvent } from "react";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Factory, Play, Plus } from "lucide-react";
import { toast } from "sonner";

import { AppShell } from "@/components/app/app-shell";
import { Field, QtyInput } from "@/components/app/fields";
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
import { parseWholeQty } from "@/lib/costing";
import {
  formatDate,
  formatDateTime,
  formatEgp,
  formatInt,
  todayCairo,
} from "@/lib/format";
import { pageHead } from "@/lib/seo";
import { permissions, useCompany } from "@/lib/session";
import {
  completeWorkOrder,
  createWorkOrder,
  listProducts,
  listWorkOrderCosts,
  listWorkOrders,
  startWorkOrder,
} from "@/lib/warsha-api";
import {
  STATUS_LABELS,
  type Product,
  type WorkOrderStatus,
} from "@/lib/warsha-types";
import { cn } from "@/lib/utils";
import { translate as tr, useLanguage } from "@/lib/language";

export const Route = createFileRoute("/_authenticated/production")({
  head: () =>
    pageHead(
      tr("الإنتاج — رابط محفوظ في مكتبي"),
      tr("رابط الإنتاج السابق ينتقل إلى قائمة القطع والتكلفة الداخلية."),
    ),
  beforeLoad: () => {
    if (import.meta.env.MODE === "warsha-isolated")
      throw redirect({
        href: "/practice/?section=factory",
        reloadDocument: true,
      });
    throw redirect({ to: "/price-list", replace: true });
  },
});

const STATUS_STYLE: Record<WorkOrderStatus, string> = {
  queued: "bg-muted text-muted-foreground",
  working: "bg-brass-soft text-brass",
  completed: "bg-gain-soft text-gain",
};

function NewWorkOrderDialog({
  companyId,
  products,
}: {
  companyId: string;
  products: Product[];
}) {
  useLanguage();
  const [open, setOpen] = useState(false);
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState("");
  const [due, setDue] = useState("");
  const [note, setNote] = useState("");
  // One key per dialog opening: a double-submit returns the same order instead of duplicating it.
  const [idemKey, setIdemKey] = useState(() => crypto.randomUUID());
  const qc = useQueryClient();

  const mutation = useMutation({
    mutationFn: () => {
      const q = parseWholeQty(qty);
      if (!productId) throw new Error(tr("اختر المنتج"));
      if (q === null || q <= 0)
        throw new Error(tr("الكمية يجب أن تكون عدداً صحيحاً أكبر من صفر"));
      return createWorkOrder(
        companyId,
        productId,
        q,
        due || null,
        note,
        idemKey,
      );
    },
    onSuccess: () => {
      toast.success(tr("أُنشئ أمر التشغيل واستُهلكت الخامات"));
      setOpen(false);
      setQty("");
      setDue("");
      setNote("");
      setIdemKey(crypto.randomUUID());
      void qc.invalidateQueries({ queryKey: ["work-orders", companyId] });
      void qc.invalidateQueries({ queryKey: ["work-order-costs", companyId] });
      void qc.invalidateQueries({ queryKey: ["materials", companyId] });
    },
    onError: (e) => toast.error(e.message),
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (v) setIdemKey(crypto.randomUUID());
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus className="h-4 w-4" aria-hidden="true" />
          {tr("أمر تشغيل جديد")}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr("أمر تشغيل جديد")}</DialogTitle>
          <DialogDescription>
            {tr(
              "عند الإنشاء تُستهلك الخامات من المخزون فوراً وتُجمَّد تكلفة الإنتاج — لا يمكن إنشاء الأمر إن لم تكفِ الخامات.",
            )}
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            mutation.mutate();
          }}
        >
          <Field label={tr("المنتج")}>
            <Select value={productId} onValueChange={setProductId}>
              <SelectTrigger className="w-full">
                <SelectValue placeholder={tr("اختر المنتج")} />
              </SelectTrigger>
              <SelectContent>
                {products.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field label={tr("الكمية")}>
              <QtyInput value={qty} onChange={setQty} />
            </Field>
            <Field label={tr("تاريخ التسليم (اختياري)")} htmlFor="wo-due">
              <Input
                id="wo-due"
                type="date"
                dir="ltr"
                min={todayCairo()}
                value={due}
                onChange={(e) => setDue(e.target.value)}
                className="text-left"
              />
            </Field>
          </div>
          <Field label={tr("ملاحظة (اختياري)")} htmlFor="wo-note">
            <Input
              id="wo-note"
              maxLength={500}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </Field>
          <Button
            type="submit"
            className="w-full"
            disabled={mutation.isPending}
          >
            {mutation.isPending ? tr("جارٍ الإنشاء…") : tr("إنشاء أمر التشغيل")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ProductionPage() {
  useLanguage();
  const { companyId, role } = useCompany();
  const perms = permissions(role);
  const qc = useQueryClient();

  const workOrders = useQuery({
    queryKey: ["work-orders", companyId],
    queryFn: () => listWorkOrders(companyId),
  });
  const costs = useQuery({
    queryKey: ["work-order-costs", companyId],
    queryFn: () => listWorkOrderCosts(companyId),
    enabled: perms.seeFinance,
  });
  const products = useQuery({
    queryKey: ["products", companyId],
    queryFn: () => listProducts(companyId),
  });

  const costByOrder = useMemo(
    () => new Map((costs.data ?? []).map((c) => [c.work_order_id, c])),
    [costs.data],
  );

  const action = useMutation({
    mutationFn: async ({
      id,
      kind,
    }: {
      id: string;
      kind: "start" | "complete";
    }) => (kind === "start" ? startWorkOrder(id) : completeWorkOrder(id)),
    onSuccess: (_d, v) => {
      toast.success(
        v.kind === "start"
          ? tr("بدأ تنفيذ الأمر")
          : tr("اكتمل الأمر وأُضيف المنتج الجاهز للمخزون"),
      );
      void qc.invalidateQueries({ queryKey: ["work-orders", companyId] });
      void qc.invalidateQueries({ queryKey: ["products", companyId] });
      void qc.invalidateQueries({ queryKey: ["movements", companyId] });
    },
    onError: (e) => toast.error(e.message),
  });

  if (workOrders.isPending || products.isPending) {
    return (
      <AppShell title={tr("الإنتاج")}>
        <LoadingBlock />
      </AppShell>
    );
  }
  const err = workOrders.error ?? products.error;
  if (err) {
    return (
      <AppShell title={tr("الإنتاج")}>
        <ErrorBlock
          message={err.message}
          onRetry={() => void workOrders.refetch()}
        />
      </AppShell>
    );
  }

  const orders = workOrders.data ?? [];

  return (
    <AppShell
      title={tr("الإنتاج")}
      description={tr(
        "أوامر التشغيل: تستهلك الخامات مرة واحدة عند الإنشاء وتضيف المنتج الجاهز مرة واحدة عند الاكتمال.",
      )}
      actions={
        perms.manageWorkOrders && (products.data ?? []).length > 0 ? (
          <NewWorkOrderDialog
            companyId={companyId}
            products={products.data ?? []}
          />
        ) : undefined
      }
    >
      <Panel
        title={tr("أوامر التشغيل")}
        description={
          perms.seeFinance
            ? tr("الحالة والتكلفة المجمّدة لكل أمر")
            : tr("حالة كل أمر تشغيل")
        }
      >
        {orders.length === 0 ? (
          <EmptyState
            icon={Factory}
            title={tr("لا توجد أوامر تشغيل")}
            description={
              perms.manageWorkOrders
                ? tr(
                    "أنشئ أول أمر تشغيل — ستحتاج منتجاً بمكونات وخامات كافية في المخزون.",
                  )
                : tr("إنشاء أوامر التشغيل متاح للمالك ومدير الإنتاج.")
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th className="pb-2 pe-4 text-start font-medium">
                    {tr("رقم")}
                  </th>
                  <th className="pb-2 pe-4 text-start font-medium">
                    {tr("المنتج")}
                  </th>
                  <th className="pb-2 pe-4 text-start font-medium">
                    {tr("الكمية")}
                  </th>
                  <th className="pb-2 pe-4 text-start font-medium">
                    {tr("التسليم")}
                  </th>
                  <th className="pb-2 pe-4 text-start font-medium">
                    {tr("الحالة")}
                  </th>
                  {perms.seeFinance && (
                    <th className="pb-2 pe-4 text-start font-medium">
                      {tr("التكلفة المجمّدة")}
                    </th>
                  )}
                  {perms.seeFinance && (
                    <th className="pb-2 pe-4 text-start font-medium">
                      {tr("تكلفة القطعة")}
                    </th>
                  )}
                  {perms.manageWorkOrders && (
                    <th className="pb-2 text-start font-medium">
                      {tr("إجراء")}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {orders.map((w) => {
                  const c = costByOrder.get(w.id);
                  return (
                    <tr
                      key={w.id}
                      className="border-b border-border/60 last:border-0"
                    >
                      <td className="num py-2.5 pe-4 text-muted-foreground">
                        #{w.order_no}
                      </td>
                      <td className="py-2.5 pe-4 font-medium">
                        {w.product_name}
                        {w.note && (
                          <div className="text-[11px] font-normal text-muted-foreground">
                            {w.note}
                          </div>
                        )}
                      </td>
                      <td className="num py-2.5 pe-4">
                        {formatInt(w.quantity)}
                      </td>
                      <td className="py-2.5 pe-4 text-muted-foreground">
                        {w.due_date ? formatDate(w.due_date) : "—"}
                      </td>
                      <td className="py-2.5 pe-4">
                        <span
                          className={cn(
                            "rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
                            STATUS_STYLE[w.status],
                          )}
                        >
                          {STATUS_LABELS[w.status]}
                        </span>
                        {w.status === "completed" && w.completed_at && (
                          <div className="mt-0.5 text-[10px] text-muted-foreground">
                            {formatDateTime(w.completed_at)}
                          </div>
                        )}
                      </td>
                      {perms.seeFinance && (
                        <td className="num py-2.5 pe-4 font-semibold">
                          {c ? formatEgp(c.total_cost_piastres) : "—"}
                        </td>
                      )}
                      {perms.seeFinance && (
                        <td className="num py-2.5 pe-4">
                          {c
                            ? formatEgp(
                                Math.round(Number(c.unit_cost_piastres)),
                              )
                            : "—"}
                        </td>
                      )}
                      {perms.manageWorkOrders && (
                        <td className="py-2.5">
                          {w.status === "queued" && (
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={action.isPending}
                              onClick={() =>
                                action.mutate({ id: w.id, kind: "start" })
                              }
                            >
                              <Play
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              {tr("بدء")}
                            </Button>
                          )}
                          {w.status === "working" && (
                            <Button
                              size="sm"
                              disabled={action.isPending}
                              onClick={() =>
                                action.mutate({ id: w.id, kind: "complete" })
                              }
                            >
                              <CheckCircle2
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              {tr("إكمال")}
                            </Button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </AppShell>
  );
}
