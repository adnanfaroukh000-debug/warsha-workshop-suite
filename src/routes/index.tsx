import { createFileRoute, Link } from "@tanstack/react-router";
import { Banknote, Boxes, Factory, LineChart, PackageCheck, TrendingUp, TriangleAlert } from "lucide-react";

import { AppShell } from "@/components/app/app-shell";
import { CostCalculatorDialog } from "@/components/app/cost-calculator";
import { EmptyState, Panel, StatCard } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { formatEgp, formatInt } from "@/lib/format";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/")({
  head: () => pageHead("نظرة عامة", "ملخص الإيرادات المسجلة وتكلفة البضاعة المباعة ومجمل الربح والمخزون والإنتاج."),
  component: Overview,
});

const STATUS = [
  { label: "في الانتظار", tone: "bg-muted-foreground/40" },
  { label: "قيد التنفيذ", tone: "bg-terracotta" },
  { label: "مكتمل", tone: "bg-primary" },
];

function Overview() {
  return (
    <AppShell
      title="نظرة عامة"
      description="الأرقام هنا تُحسب من المبيعات والحركات المسجلة فعلياً فقط. لا توجد سجلات بعد."
      actions={<CostCalculatorDialog />}
    >
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="الإيرادات المسجلة" value={formatEgp(0)} hint="من المبيعات المرحّلة" icon={Banknote} />
        <StatCard
          label="تكلفة البضاعة المباعة"
          value={formatEgp(0)}
          hint="بتكلفة الإنتاج الفعلية المجمّدة"
          icon={PackageCheck}
          tone="ink"
        />
        <StatCard
          label="مجمل الربح المحقق"
          value={formatEgp(0)}
          hint="بعد تكاليف الإنتاج المسجلة فقط"
          icon={TrendingUp}
        />
        <StatCard label="أوامر تشغيل نشطة" value={formatInt(0)} hint="في الانتظار أو قيد التنفيذ" icon={Factory} tone="terracotta" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Panel
          className="lg:col-span-2"
          title="الإيرادات مقابل التكلفة"
          description="يُرسم من المبيعات الفعلية فقط — بلا أرقام تقديرية"
        >
          <EmptyState
            icon={LineChart}
            title="لا توجد مبيعات مسجلة بعد"
            description="عند تسجيل أول عملية بيع سيظهر هنا مخطط شهري للإيراد وتكلفة البضاعة المباعة."
          />
        </Panel>

        <Panel title="تنبيهات المخزون" description="خامات وصلت لحد التنبيه أو أقل">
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
        </Panel>
      </div>

      <Panel className="mt-6" title="حالة الإنتاج" description="أوامر التشغيل حسب الحالة">
        <div className="mb-5 grid grid-cols-3 gap-3">
          {STATUS.map((s) => (
            <div key={s.label} className="rounded-lg border border-border bg-background px-4 py-3">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className={`h-2 w-2 rounded-full ${s.tone}`} aria-hidden="true" />
                {s.label}
              </div>
              <div className="num mt-1 text-xl font-bold">{formatInt(0)}</div>
            </div>
          ))}
        </div>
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
      </Panel>
    </AppShell>
  );
}
