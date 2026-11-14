import { useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  Banknote,
  Boxes,
  Factory,
  FlaskConical,
  Lock,
  Package,
  PackageCheck,
  TrendingUp,
  TriangleAlert,
  Warehouse,
} from "lucide-react";
import { toast } from "sonner";

import { BrandMark } from "@/components/app/brand";
import { EmptyState, Panel, StatCard } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { DEMO_MATERIALS, DEMO_PRODUCTS, DEMO_SALES, DEMO_WORK_ORDERS } from "@/lib/demo-data";
import { formatDate, formatEgp, formatInt } from "@/lib/format";
import { pageHead } from "@/lib/seo";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/demo")({
  head: () =>
    pageHead(
      "النسخة التجريبية — بيانات توضيحية",
      "جولة للقراءة فقط في ورشة ببيانات توضيحية خيالية: لوحة المتابعة والمخزون والإنتاج وتكلفة المنتجات.",
    ),
  component: DemoPage,
});

type Tab = "overview" | "inventory" | "production" | "products";

const TABS: { id: Tab; label: string; icon: typeof Warehouse }[] = [
  { id: "overview", label: "نظرة عامة", icon: Banknote },
  { id: "products", label: "المنتجات والتكلفة", icon: Package },
  { id: "inventory", label: "المخزون", icon: Warehouse },
  { id: "production", label: "الإنتاج", icon: Factory },
];

function readOnly() {
  toast.info("هذه نسخة عرض للقراءة فقط", {
    description: "التعديل والإضافة يتطلبان تسجيل الدخول بحساب ورشة فعلي.",
  });
}

const STATUS_STYLE: Record<string, string> = {
  queued: "bg-muted text-muted-foreground",
  working: "bg-brass-soft text-brass",
  completed: "bg-gain-soft text-gain",
};
const STATUS_TEXT: Record<string, string> = { queued: "في الانتظار", working: "قيد التنفيذ", completed: "مكتمل" };

function DemoPage() {
  const [tab, setTab] = useState<Tab>("overview");

  const revenue = DEMO_SALES.reduce((s, x) => s + x.revenue, 0);
  const cogs = DEMO_SALES.reduce((s, x) => s + x.cogs, 0);
  const profit = revenue - cogs;
  const activeOrders = DEMO_WORK_ORDERS.filter((w) => w.status !== "completed").length;
  const lowStock = DEMO_MATERIALS.filter((m) => m.stock <= m.minStock);

  return (
    <div className="flex min-h-screen w-full bg-background">
      {/* Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 bg-sidebar lg:block">
        <div className="flex h-full flex-col gap-6 px-4 py-6">
          <div className="flex items-center gap-3 px-2">
            <BrandMark />
            <div className="leading-tight">
              <div className="text-xl font-extrabold tracking-tight text-sidebar-accent-foreground">ورشة</div>
              <div className="text-[11px] font-medium text-sidebar-muted">نسخة عرض توضيحية</div>
            </div>
          </div>
          <nav aria-label="أقسام العرض" className="flex flex-col gap-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                aria-current={tab === t.id ? "page" : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
                  tab === t.id
                    ? "bg-sidebar-accent text-sidebar-accent-foreground"
                    : "text-sidebar-foreground hover:bg-sidebar-accent/60",
                )}
              >
                <t.icon
                  className={cn("h-[18px] w-[18px]", tab === t.id ? "text-sidebar-primary" : "text-sidebar-muted")}
                  aria-hidden="true"
                />
                {t.label}
                {tab === t.id && <span className="ms-auto h-1.5 w-1.5 rounded-full bg-sidebar-primary" aria-hidden="true" />}
              </button>
            ))}
          </nav>
          <div className="mt-auto rounded-xl border border-sidebar-border bg-sidebar-accent/40 p-4 text-xs leading-relaxed text-sidebar-muted">
            <div className="mb-1 flex items-center gap-1.5 font-semibold text-sidebar-foreground">
              <FlaskConical className="h-3.5 w-3.5 text-sidebar-primary" aria-hidden="true" />
              بيانات خيالية بالكامل
            </div>
            كل ما تراه هنا مُعدّ للتوضيح فقط وليس سجلات شركة حقيقية.
          </div>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur">
          <div className="flex h-14 items-center gap-3 px-4 sm:px-6 lg:px-10">
            <span className="text-base font-bold lg:hidden">ورشة — عرض توضيحي</span>
            <span className="ms-auto flex items-center gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/">الرئيسية</Link>
              </Button>
              <Button asChild size="sm">
                <Link to="/auth">تسجيل الدخول</Link>
              </Button>
            </span>
          </div>
          <div role="status" className="banner-warm border-t border-brass/25">
            <div className="flex items-center gap-2 px-4 py-2 text-xs font-medium text-foreground/85 sm:px-6 lg:px-10">
              <FlaskConical className="h-4 w-4 shrink-0 text-brass" aria-hidden="true" />
              نسخة عرض للقراءة فقط — كل الأرقام والأسماء هنا بيانات توضيحية خيالية وليست سجلات شركة حقيقية
            </div>
          </div>
          {/* Mobile tabs */}
          <div className="flex gap-1 overflow-x-auto px-4 py-2 lg:hidden">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={cn(
                  "whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold",
                  tab === t.id ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground",
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        </header>

        <main className="flex-1 px-4 py-8 sm:px-6 lg:px-10">
          <div className="mx-auto w-full max-w-6xl">
            {tab === "overview" && (
              <>
                <div className="mb-8">
                  <h1 className="text-2xl font-extrabold tracking-tight sm:text-[28px]">نظرة عامة</h1>
                  <p className="mt-1.5 text-sm text-muted-foreground">
                    هكذا تبدو لوحة المتابعة عندما تكون الورشة عاملة — محسوبة من المبيعات والحركات المسجلة.
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <StatCard label="الإيرادات المسجلة" value={formatEgp(revenue)} hint="من المبيعات المرحّلة" icon={Banknote} />
                  <StatCard label="تكلفة البضاعة المباعة" value={formatEgp(cogs)} hint="بتكلفة الإنتاج المجمّدة" icon={PackageCheck} tone="ink" />
                  <StatCard label="مجمل الربح المحقق" value={formatEgp(profit)} hint="قبل المصاريف غير المسجلة والضرائب" icon={TrendingUp} tone="gain" />
                  <StatCard label="أوامر تشغيل نشطة" value={formatInt(activeOrders)} hint="في الانتظار أو قيد التنفيذ" icon={Factory} tone="brass" />
                </div>

                <div className="mt-6 grid gap-6 lg:grid-cols-3">
                  <Panel className="lg:col-span-2" title="أحدث المبيعات" description="لقطات من سجل المبيعات">
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm">
                        <thead>
                          <tr className="border-b border-border text-start text-xs text-muted-foreground">
                            <th className="pb-2 pe-4 text-start font-medium">المنتج</th>
                            <th className="pb-2 pe-4 text-start font-medium">العميل</th>
                            <th className="pb-2 pe-4 text-start font-medium">الكمية</th>
                            <th className="pb-2 pe-4 text-start font-medium">الإيراد</th>
                            <th className="pb-2 text-start font-medium">مجمل الربح</th>
                          </tr>
                        </thead>
                        <tbody>
                          {DEMO_SALES.map((s) => (
                            <tr key={s.id} className="border-b border-border/60 last:border-0">
                              <td className="py-2.5 pe-4 font-medium">{s.product}</td>
                              <td className="py-2.5 pe-4 text-muted-foreground">{s.customer}</td>
                              <td className="num py-2.5 pe-4">{formatInt(s.qty)}</td>
                              <td className="num py-2.5 pe-4">{formatEgp(s.revenue)}</td>
                              <td className="num py-2.5 font-semibold text-gain">{formatEgp(s.profit)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </Panel>

                  <Panel title="تنبيهات المخزون" description="خامات وصلت لحد التنبيه أو أقل">
                    {lowStock.length === 0 ? (
                      <EmptyState icon={TriangleAlert} title="لا توجد تنبيهات" description="كل الخامات فوق حد التنبيه." />
                    ) : (
                      <ul className="space-y-2">
                        {lowStock.map((m) => (
                          <li key={m.id} className="flex items-center justify-between rounded-lg border border-brass/30 bg-brass-soft px-3 py-2 text-sm">
                            <span className="font-medium">{m.name}</span>
                            <span className="num text-xs text-brass">
                              المتبقي {formatInt(m.stock)} {m.unit} — الحد {formatInt(m.minStock)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Panel>
                </div>
              </>
            )}

            {tab === "products" && (
              <>
                <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <h1 className="text-2xl font-extrabold tracking-tight sm:text-[28px]">المنتجات والتكلفة</h1>
                    <p className="mt-1.5 text-sm text-muted-foreground">مكونات كل منتج وتكلفة القطعة وسعر البيع المقترح.</p>
                  </div>
                  <Button onClick={readOnly}>
                    <Lock className="h-4 w-4" aria-hidden="true" />
                    منتج جديد
                  </Button>
                </div>
                <div className="grid gap-5 lg:grid-cols-2">
                  {DEMO_PRODUCTS.map((p) => {
                    const materialsCost = p.recipe.reduce((s, r) => s + r.qty * r.unitCost, 0);
                    const overhead = p.packaging + p.transport + p.other;
                    const profitPerPiece = p.price - p.unitCost;
                    return (
                      <Panel key={p.id} title={p.name} description={`المخزون الجاهز: ${formatInt(p.finishedQty)} قطعة`}>
                        <dl className="space-y-2 text-sm">
                          {p.recipe.map((r) => (
                            <div key={r.material} className="flex items-baseline justify-between gap-3">
                              <dt className="text-muted-foreground">
                                {r.material} × {formatInt(r.qty)}
                              </dt>
                              <dd className="num">{formatEgp(r.qty * r.unitCost)}</dd>
                            </div>
                          ))}
                          <div className="flex items-baseline justify-between gap-3 border-t border-dashed border-border pt-2">
                            <dt className="text-muted-foreground">إجمالي الخامات</dt>
                            <dd className="num font-semibold">{formatEgp(materialsCost)}</dd>
                          </div>
                          <div className="flex items-baseline justify-between gap-3">
                            <dt className="text-muted-foreground">المصنعية</dt>
                            <dd className="num">{formatEgp(p.labor)}</dd>
                          </div>
                          <div className="flex items-baseline justify-between gap-3">
                            <dt className="text-muted-foreground">تغليف ونقل ومصاريف أخرى</dt>
                            <dd className="num">{formatEgp(overhead)}</dd>
                          </div>
                          <div className="flex items-baseline justify-between gap-3 border-t border-dashed border-border pt-2">
                            <dt className="font-semibold">تكلفة القطعة</dt>
                            <dd className="num text-base font-bold">{formatEgp(p.unitCost)}</dd>
                          </div>
                          <div className="flex items-baseline justify-between gap-3">
                            <dt className="text-muted-foreground">سعر البيع المقترح</dt>
                            <dd className="num">{formatEgp(p.price)}</dd>
                          </div>
                          <div className="flex items-baseline justify-between gap-3">
                            <dt className="font-semibold">الربح المتوقع للقطعة</dt>
                            <dd className="num font-bold text-gain">{formatEgp(profitPerPiece)}</dd>
                          </div>
                        </dl>
                      </Panel>
                    );
                  })}
                </div>
              </>
            )}

            {tab === "inventory" && (
              <>
                <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <h1 className="text-2xl font-extrabold tracking-tight sm:text-[28px]">المخزون</h1>
                    <p className="mt-1.5 text-sm text-muted-foreground">الخامات والكميات وقيمة المخزون بالمتوسط المرجّح.</p>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" onClick={readOnly}>
                      <Lock className="h-4 w-4" aria-hidden="true" />
                      توريد
                    </Button>
                    <Button variant="outline" onClick={readOnly}>
                      <Lock className="h-4 w-4" aria-hidden="true" />
                      صرف
                    </Button>
                  </div>
                </div>
                <Panel title="الخامات" description="الكميات الحالية وقيمة كل خامة">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border text-xs text-muted-foreground">
                          <th className="pb-2 pe-4 text-start font-medium">الخامة</th>
                          <th className="pb-2 pe-4 text-start font-medium">المخزون</th>
                          <th className="pb-2 pe-4 text-start font-medium">حد التنبيه</th>
                          <th className="pb-2 pe-4 text-start font-medium">متوسط تكلفة الوحدة</th>
                          <th className="pb-2 text-start font-medium">قيمة المخزون</th>
                        </tr>
                      </thead>
                      <tbody>
                        {DEMO_MATERIALS.map((m) => (
                          <tr key={m.id} className="border-b border-border/60 last:border-0">
                            <td className="py-2.5 pe-4 font-medium">{m.name}</td>
                            <td className="num py-2.5 pe-4">
                              {formatInt(m.stock)} {m.unit}
                              {m.stock <= m.minStock && (
                                <span className="ms-2 rounded-full bg-brass-soft px-2 py-0.5 text-[10px] font-semibold text-brass">منخفض</span>
                              )}
                            </td>
                            <td className="num py-2.5 pe-4 text-muted-foreground">{formatInt(m.minStock)}</td>
                            <td className="num py-2.5 pe-4">{formatEgp(m.avgUnitCost)}</td>
                            <td className="num py-2.5 font-semibold">{formatEgp(m.stockValue)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Panel>
              </>
            )}

            {tab === "production" && (
              <>
                <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <h1 className="text-2xl font-extrabold tracking-tight sm:text-[28px]">الإنتاج</h1>
                    <p className="mt-1.5 text-sm text-muted-foreground">
                      أوامر التشغيل: تستهلك الخامات عند الإنشاء وتضيف المنتج الجاهز عند الاكتمال — مرة واحدة فقط.
                    </p>
                  </div>
                  <Button onClick={readOnly}>
                    <Lock className="h-4 w-4" aria-hidden="true" />
                    أمر تشغيل جديد
                  </Button>
                </div>
                <Panel title="أوامر التشغيل" description="الحالة والتكلفة المجمّدة لكل أمر">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border text-xs text-muted-foreground">
                          <th className="pb-2 pe-4 text-start font-medium">رقم</th>
                          <th className="pb-2 pe-4 text-start font-medium">المنتج</th>
                          <th className="pb-2 pe-4 text-start font-medium">الكمية</th>
                          <th className="pb-2 pe-4 text-start font-medium">التسليم</th>
                          <th className="pb-2 pe-4 text-start font-medium">الحالة</th>
                          <th className="pb-2 text-start font-medium">التكلفة المجمّدة</th>
                        </tr>
                      </thead>
                      <tbody>
                        {DEMO_WORK_ORDERS.map((w) => (
                          <tr key={w.id} className="border-b border-border/60 last:border-0">
                            <td className="num py-2.5 pe-4 text-muted-foreground">#{w.no}</td>
                            <td className="py-2.5 pe-4 font-medium">{w.product}</td>
                            <td className="num py-2.5 pe-4">{formatInt(w.qty)}</td>
                            <td className="py-2.5 pe-4 text-muted-foreground">{formatDate(w.due)}</td>
                            <td className="py-2.5 pe-4">
                              <span className={cn("rounded-full px-2.5 py-0.5 text-[11px] font-semibold", STATUS_STYLE[w.status])}>
                                {STATUS_TEXT[w.status]}
                              </span>
                            </td>
                            <td className="num py-2.5 font-semibold">{formatEgp(w.totalCost)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Panel>
                <div className="mt-6">
                  <EmptyState
                    icon={Boxes}
                    title="جرّب الإجراءات بحساب فعلي"
                    description="بدء الأوامر وإكمالها وتسجيل المبيعات متاحة بعد تسجيل الدخول إلى ورشة حقيقية."
                    action={
                      <Button asChild variant="outline" size="sm">
                        <Link to="/auth">تسجيل الدخول</Link>
                      </Button>
                    }
                  />
                </div>
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
