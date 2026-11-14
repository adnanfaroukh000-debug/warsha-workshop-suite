import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Banknote, Boxes, Factory, LineChart, Package, PackageCheck, TrendingUp, TriangleAlert, Warehouse } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { AppShell } from "@/components/app/app-shell";
import { CostCalculatorDialog } from "@/components/app/cost-calculator";
import { EmptyState, ErrorBlock, LoadingBlock, Panel, StatCard } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { formatEgp, formatInt } from "@/lib/format";
import { pageHead } from "@/lib/seo";
import { permissions, useCompany } from "@/lib/session";
import { listMaterials, listSales, listWorkOrders } from "@/lib/warsha-api";
import { STATUS_LABELS, type WorkOrderStatus } from "@/lib/warsha-types";

export const Route = createFileRoute("/_authenticated/overview")({
  head: () => pageHead("نظرة عامة", "ملخص الإيرادات المسجلة وتكلفة البضاعة المباعة ومجمل الربح والمخزون والإنتاج."),
  component: Overview,
});

const STATUS_TONE: Record<WorkOrderStatus, string> = {
  queued: "bg-muted-foreground/40",
  working: "bg-brass",
  completed: "bg-gain",
};

function Overview() {
  const { companyId, role } = useCompany();
  const perms = permissions(role);

  const sales = useQuery({
    queryKey: ["sales", companyId],
    queryFn: () => listSales(companyId),
    enabled: perms.seeSales,
  });
  const materials = useQuery({ queryKey: ["materials", companyId], queryFn: () => listMaterials(companyId) });
  const workOrders = useQuery({ queryKey: ["work-orders", companyId], queryFn: () => listWorkOrders(companyId) });

  const loading = materials.isPending || workOrders.isPending || (perms.seeSales && sales.isPending);
  const failed = materials.error || workOrders.error || (perms.seeSales && sales.error);

  if (loading) {
    return (
      <AppShell title="نظرة عامة">
        <LoadingBlock />
      </AppShell>
    );
  }
  if (failed) {
    return (
      <AppShell title="نظرة عامة">
        <ErrorBlock
          message={failed instanceof Error ? failed.message : "خطأ غير متوقع"}
          onRetry={() => {
            void materials.refetch();
            void workOrders.refetch();
            if (perms.seeSales) void sales.refetch();
          }}
        />
      </AppShell>
    );
  }

  const salesRows = sales.data ?? [];
  const revenue = salesRows.reduce((s, x) => s + x.revenue_piastres, 0);
  const cogs = salesRows.reduce((s, x) => s + x.cogs_piastres, 0);
  const profit = revenue - cogs;
  const orders = workOrders.data ?? [];
  const activeOrders = orders.filter((o) => o.status !== "completed").length;
  const byStatus = (["queued", "working", "completed"] as const).map((st) => ({
    status: st,
    count: orders.filter((o) => o.status === st).length,
  }));
  const lowStock = (materials.data ?? []).filter((m) => m.min_stock > 0 && m.stock_qty <= m.min_stock);

  // Monthly revenue vs COGS from real sales only.
  const monthly = new Map<string, { month: string; revenue: number; cogs: number }>();
  for (const s of salesRows) {
    const key = s.sale_date.slice(0, 7);
    const row = monthly.get(key) ?? { month: key, revenue: 0, cogs: 0 };
    row.revenue += s.revenue_piastres / 100;
    row.cogs += s.cogs_piastres / 100;
    monthly.set(key, row);
  }
  const chart = [...monthly.values()].sort((a, b) => a.month.localeCompare(b.month));

  return (
    <AppShell
      title="نظرة عامة"
      description={
        perms.seeFinance
          ? "الأرقام هنا تُحسب من المبيعات والحركات المسجلة فعلياً فقط."
          : "ملخص الكميات والإنتاج — البيانات المالية متاحة للمالك والمحاسب فقط."
      }
      actions={<CostCalculatorDialog />}
    >
      {perms.seeFinance ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="الإيرادات المسجلة" value={formatEgp(revenue)} hint="من المبيعات المرحّلة" icon={Banknote} />
          <StatCard label="تكلفة البضاعة المباعة" value={formatEgp(cogs)} hint="بتكلفة الإنتاج الفعلية المجمّدة" icon={PackageCheck} tone="ink" />
          <StatCard label="مجمل الربح المحقق" value={formatEgp(profit)} hint="قبل المصاريف غير المسجلة والضرائب" icon={TrendingUp} tone="gain" />
          <StatCard label="أوامر تشغيل نشطة" value={formatInt(activeOrders)} hint="في الانتظار أو قيد التنفيذ" icon={Factory} tone="brass" />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <StatCard label="أوامر تشغيل نشطة" value={formatInt(activeOrders)} hint="في الانتظار أو قيد التنفيذ" icon={Factory} tone="brass" />
          <StatCard label="أصناف الخامات" value={formatInt(materials.data?.length ?? 0)} hint="خامات معرّفة في المخزون" icon={Warehouse} />
          <StatCard label="تنبيهات المخزون" value={formatInt(lowStock.length)} hint="خامات عند حد التنبيه أو أقل" icon={TriangleAlert} tone="ink" />
        </div>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        {perms.seeFinance && (
          <Panel className="lg:col-span-2" title="الإيرادات مقابل التكلفة" description="يُرسم من المبيعات الفعلية فقط — بلا أرقام تقديرية">
            {chart.length === 0 ? (
              <EmptyState
                icon={LineChart}
                title="لا توجد مبيعات مسجلة بعد"
                description="عند تسجيل أول عملية بيع سيظهر هنا مخطط شهري للإيراد وتكلفة البضاعة المباعة."
              />
            ) : (
              <div dir="ltr" className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chart} margin={{ top: 8, right: 8, bottom: 0, left: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
                    <XAxis dataKey="month" tick={{ fontSize: 11 }} stroke="var(--color-muted-foreground)" />
                    <YAxis tick={{ fontSize: 11 }} stroke="var(--color-muted-foreground)" width={70} />
                    <Tooltip
                      formatter={(value: number, name: string) => [
                        formatEgp(Math.round(value * 100)),
                        name === "revenue" ? "الإيراد" : "التكلفة",
                      ]}
                      labelFormatter={(label: string) => `شهر ${label}`}
                    />
                    <Bar dataKey="revenue" fill="var(--color-chart-1)" radius={[4, 4, 0, 0]} name="revenue" />
                    <Bar dataKey="cogs" fill="var(--color-chart-2)" radius={[4, 4, 0, 0]} name="cogs" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </Panel>
        )}

        <Panel
          className={perms.seeFinance ? "" : "lg:col-span-3"}
          title="تنبيهات المخزون"
          description="خامات وصلت لحد التنبيه أو أقل"
        >
          {lowStock.length === 0 ? (
            <EmptyState
              icon={TriangleAlert}
              title="لا توجد تنبيهات"
              description="أضف خامات وحدد حد التنبيه لكل منها لتظهر التنبيهات هنا."
              action={
                <Button asChild variant="outline" size="sm">
                  <Link to="/inventory">إلى المخزون</Link>
                </Button>
              }
            />
          ) : (
            <ul className="space-y-2">
              {lowStock.map((m) => (
                <li
                  key={m.id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-brass/30 bg-brass-soft px-3 py-2 text-sm"
                >
                  <span className="font-medium">{m.name}</span>
                  <span className="num text-xs text-brass">
                    المتبقي {formatInt(m.stock_qty)} {m.unit} — الحد {formatInt(m.min_stock)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel className="mt-6" title="حالة الإنتاج" description="أوامر التشغيل حسب الحالة">
        <div className="mb-5 grid grid-cols-3 gap-3">
          {byStatus.map((s) => (
            <div key={s.status} className="rounded-lg border border-border bg-background px-4 py-3">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className={`h-2 w-2 rounded-full ${STATUS_TONE[s.status]}`} aria-hidden="true" />
                {STATUS_LABELS[s.status]}
              </div>
              <div className="num mt-1 text-xl font-bold">{formatInt(s.count)}</div>
            </div>
          ))}
        </div>
        {orders.length === 0 && (
          <EmptyState
            icon={Boxes}
            title="لا توجد أوامر تشغيل"
            description="أوامر التشغيل تستهلك الخامات عند إنشائها وتضيف المنتج الجاهز للمخزون عند اكتمالها."
            action={
              <Button asChild variant="outline" size="sm">
                <Link to="/production">إلى الإنتاج</Link>
              </Button>
            }
          />
        )}
      </Panel>

      {!perms.seeFinance && (
        <p className="mt-6 flex items-center gap-2 text-xs text-muted-foreground">
          <Package className="h-3.5 w-3.5" aria-hidden="true" />
          الأرقام المالية (إيرادات، تكاليف، أرباح) محجوبة عن دورك وتظهر للمالك والمحاسب فقط.
        </p>
      )}
    </AppShell>
  );
}
