import { piastresToDecimal } from "@/lib/money";
import { useMemo, useState, type FormEvent } from "react";
import { createFileRoute, redirect } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Plus, ReceiptText, Search } from "lucide-react";
import { toast } from "sonner";

import { AppShell } from "@/components/app/app-shell";
import { Field, MoneyInput, QtyInput } from "@/components/app/fields";
import {
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  Panel,
  StatCard,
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
import { downloadCsv, toCsv } from "@/lib/csv";
import { formatDate, formatEgp, formatInt, todayCairo } from "@/lib/format";
import { pageHead } from "@/lib/seo";
import { permissions, useCompany } from "@/lib/session";
import { listProducts, listSales, recordSale } from "@/lib/warsha-api";
import type { Product } from "@/lib/warsha-types";
import { Banknote, PackageCheck, TrendingUp } from "lucide-react";
import { translate as tr, useLanguage } from "@/lib/language";

export const Route = createFileRoute("/_authenticated/sales")({
  head: () =>
    pageHead(
      tr("المبيعات — رابط محفوظ في مكتبي"),
      tr("رابط المبيعات السابق ينتقل إلى قائمة القطع والتكلفة الداخلية."),
    ),
  beforeLoad: () => {
    throw redirect({ to: "/price-list", replace: true });
  },
});

function NewSaleDialog({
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
  const [unitPrice, setUnitPrice] = useState("");
  const [customer, setCustomer] = useState("");
  const [saleDate, setSaleDate] = useState(todayCairo());
  const [idemKey, setIdemKey] = useState(() => crypto.randomUUID());
  const qc = useQueryClient();

  const mutation = useMutation({
    mutationFn: () => {
      const q = parseWholeQty(qty);
      const p = parseEgpToPiastres(unitPrice);
      if (!productId) throw new Error(tr("اختر المنتج"));
      if (q === null || q <= 0)
        throw new Error(tr("الكمية يجب أن تكون عدداً صحيحاً أكبر من صفر"));
      if (p === null) throw new Error(tr("سعر البيع غير صالح"));
      if (customer.trim().length < 2) throw new Error(tr("اسم العميل مطلوب"));
      if (!saleDate) throw new Error(tr("تاريخ البيع مطلوب"));
      return recordSale(
        companyId,
        productId,
        q,
        p,
        customer,
        saleDate,
        idemKey,
      );
    },
    onSuccess: () => {
      toast.success(tr("سُجّل البيع بتكلفته المجمّدة"));
      setOpen(false);
      setQty("");
      setUnitPrice("");
      setCustomer("");
      setIdemKey(crypto.randomUUID());
      void qc.invalidateQueries({ queryKey: ["sales", companyId] });
      void qc.invalidateQueries({ queryKey: ["products", companyId] });
      void qc.invalidateQueries({ queryKey: ["movements", companyId] });
    },
    onError: (e) => toast.error(e.message),
  });

  const selected = products.find((p) => p.id === productId);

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
          {tr("تسجيل بيع")}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr("تسجيل عملية بيع")}</DialogTitle>
          <DialogDescription>
            {tr(
              "تُخصم الكمية من المخزون الجاهز وتُجمَّد تكلفة البضاعة المباعة بالمتوسط المرجّح لحظة البيع — لا تتأثر بأسعار لاحقة.",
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
                  <SelectItem
                    key={p.id}
                    value={p.id}
                    disabled={p.finished_qty === 0}
                  >
                    {p.name}
                    {tr(" — جاهز ")}
                    {formatInt(p.finished_qty)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-4">
            <Field
              label={tr("الكمية")}
              hint={
                selected
                  ? tr("المتاح: {0}", tr(formatInt(selected.finished_qty)))
                  : undefined
              }
            >
              <QtyInput value={qty} onChange={setQty} />
            </Field>
            <Field label={tr("سعر بيع القطعة")}>
              <MoneyInput value={unitPrice} onChange={setUnitPrice} />
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <Field label={tr("اسم العميل")} htmlFor="sale-customer">
              <Input
                id="sale-customer"
                required
                minLength={2}
                maxLength={120}
                value={customer}
                onChange={(e) => setCustomer(e.target.value)}
              />
            </Field>
            <Field label={tr("تاريخ البيع")} htmlFor="sale-date">
              <Input
                id="sale-date"
                type="date"
                dir="ltr"
                required
                max={todayCairo()}
                value={saleDate}
                onChange={(e) => setSaleDate(e.target.value)}
                className="text-left"
              />
            </Field>
          </div>
          <Button
            type="submit"
            className="w-full"
            disabled={mutation.isPending}
          >
            {mutation.isPending ? tr("جارٍ التسجيل…") : tr("تسجيل البيع")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SalesPage() {
  useLanguage();
  const { companyId, role } = useCompany();
  const perms = permissions(role);
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const sales = useQuery({
    queryKey: ["sales", companyId],
    queryFn: () => listSales(companyId),
  });
  const products = useQuery({
    queryKey: ["products", companyId],
    queryFn: () => listProducts(companyId),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (sales.data ?? []).filter((s) => {
      if (
        q &&
        !s.product_name.toLowerCase().includes(q) &&
        !s.customer_name.toLowerCase().includes(q)
      )
        return false;
      if (from && s.sale_date < from) return false;
      if (to && s.sale_date > to) return false;
      return true;
    });
  }, [sales.data, search, from, to]);

  if (sales.isPending || products.isPending) {
    return (
      <AppShell title={tr("المبيعات")}>
        <LoadingBlock />
      </AppShell>
    );
  }
  const err = sales.error ?? products.error;
  if (err) {
    return (
      <AppShell title={tr("المبيعات")}>
        <ErrorBlock
          message={err.message}
          onRetry={() => void sales.refetch()}
        />
      </AppShell>
    );
  }

  const revenue = filtered.reduce((s, x) => s + x.revenue_piastres, 0);
  const cogs = filtered.reduce((s, x) => s + x.cogs_piastres, 0);

  function exportCsv() {
    const csv = toCsv(
      [
        tr("رقم البيع"),
        tr("التاريخ"),
        tr("المنتج"),
        tr("العميل"),
        tr("الكمية"),
        tr("سعر القطعة (ج.م)"),
        tr("الإيراد (ج.م)"),
        tr("التكلفة (ج.م)"),
        tr("مجمل الربح (ج.م)"),
      ],
      filtered.map((s) => [
        s.sale_no,
        s.sale_date,
        s.product_name,
        s.customer_name,
        s.quantity,
        piastresToDecimal(s.unit_price_piastres),
        piastresToDecimal(s.revenue_piastres),
        piastresToDecimal(s.cogs_piastres),
        piastresToDecimal(s.gross_profit_piastres),
      ]),
    );
    downloadCsv(`warsha-sales-${todayCairo()}.csv`, csv);
    toast.success(tr("نُزّل ملف المبيعات"));
  }

  return (
    <AppShell
      title={tr("المبيعات")}
      description={tr(
        "كل عملية بيع مسجلة بتكلفتها المجمّدة لحظة البيع — السجل لا يُعدّل ولا يُحذف.",
      )}
      actions={
        <>
          {filtered.length > 0 && (
            <Button variant="outline" onClick={exportCsv}>
              <Download className="h-4 w-4" aria-hidden="true" />
              {tr("تصدير CSV")}
            </Button>
          )}
          {perms.sell && (products.data ?? []).length > 0 && (
            <NewSaleDialog
              companyId={companyId}
              products={products.data ?? []}
            />
          )}
        </>
      }
    >
      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard
          label={tr("إيراد القائمة")}
          value={formatEgp(revenue)}
          hint={tr("{0} عملية بيع", tr(formatInt(filtered.length)))}
          icon={Banknote}
        />
        <StatCard
          label={tr("تكلفة البضاعة المباعة")}
          value={formatEgp(cogs)}
          hint={tr("بتكلفة مجمّدة لحظة البيع")}
          icon={PackageCheck}
          tone="ink"
        />
        <StatCard
          label={tr("مجمل الربح")}
          value={formatEgp(revenue - cogs)}
          hint={tr("قبل المصاريف غير المسجلة والضرائب")}
          icon={TrendingUp}
          tone="gain"
        />
      </div>

      <Panel
        title={tr("سجل المبيعات")}
        description={tr("مجمل الربح محسوب قبل المصاريف غير المسجلة والضرائب")}
        action={
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="absolute inset-y-0 start-2.5 my-auto h-4 w-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                aria-label={tr("بحث في المبيعات")}
                placeholder={tr("بحث بمنتج أو عميل")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-44 ps-8"
              />
            </div>
            <Input
              aria-label={tr("من تاريخ")}
              type="date"
              dir="ltr"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="w-36 text-left"
            />
            <Input
              aria-label={tr("إلى تاريخ")}
              type="date"
              dir="ltr"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="w-36 text-left"
            />
          </div>
        }
      >
        {filtered.length === 0 ? (
          <EmptyState
            icon={ReceiptText}
            title={
              (sales.data ?? []).length === 0
                ? tr("لا توجد مبيعات مسجلة بعد")
                : tr("لا نتائج مطابقة")
            }
            description={
              (sales.data ?? []).length === 0
                ? tr("سجّل أول عملية بيع بعد توفر مخزون جاهز من الإنتاج.")
                : tr("جرّب تعديل البحث أو نطاق التواريخ.")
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
                    {tr("التاريخ")}
                  </th>
                  <th className="pb-2 pe-4 text-start font-medium">
                    {tr("المنتج")}
                  </th>
                  <th className="pb-2 pe-4 text-start font-medium">
                    {tr("العميل")}
                  </th>
                  <th className="pb-2 pe-4 text-start font-medium">
                    {tr("الكمية")}
                  </th>
                  <th className="pb-2 pe-4 text-start font-medium">
                    {tr("سعر القطعة")}
                  </th>
                  <th className="pb-2 pe-4 text-start font-medium">
                    {tr("الإيراد")}
                  </th>
                  <th className="pb-2 pe-4 text-start font-medium">
                    {tr("التكلفة")}
                  </th>
                  <th className="pb-2 text-start font-medium">
                    {tr("مجمل الربح")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((s) => (
                  <tr
                    key={s.id}
                    className="border-b border-border/60 last:border-0"
                  >
                    <td className="num py-2.5 pe-4 text-muted-foreground">
                      #{s.sale_no}
                    </td>
                    <td className="py-2.5 pe-4 text-muted-foreground">
                      {formatDate(s.sale_date)}
                    </td>
                    <td className="py-2.5 pe-4 font-medium">
                      {s.product_name}
                    </td>
                    <td className="py-2.5 pe-4">{s.customer_name}</td>
                    <td className="num py-2.5 pe-4">{formatInt(s.quantity)}</td>
                    <td className="num py-2.5 pe-4">
                      {formatEgp(s.unit_price_piastres)}
                    </td>
                    <td className="num py-2.5 pe-4 font-semibold">
                      {formatEgp(s.revenue_piastres)}
                    </td>
                    <td className="num py-2.5 pe-4 text-muted-foreground">
                      {formatEgp(s.cogs_piastres)}
                    </td>
                    <td
                      className={`num py-2.5 font-semibold ${s.gross_profit_piastres < 0 ? "text-destructive" : "text-gain"}`}
                    >
                      {formatEgp(s.gross_profit_piastres)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </AppShell>
  );
}
