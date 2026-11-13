import { createFileRoute } from "@tanstack/react-router";
import { Download, ReceiptText, Search } from "lucide-react";

import { AppShell } from "@/components/app/app-shell";
import { EmptyState, Panel, StatCard } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatEgp } from "@/lib/format";
import { pageHead } from "@/lib/seo";
import { Banknote, PackageCheck, TrendingUp } from "lucide-react";

export const Route = createFileRoute("/sales")({
  head: () => pageHead("المبيعات", "سجل المبيعات المرحّلة مع الإيراد وتكلفة البضاعة ومجمل الربح المحقق."),
  component: SalesPage,
});

function SalesPage() {
  return (
    <AppShell
      title="المبيعات"
      description="كل عملية بيع تحفظ تكلفة المخزون الفعلية وقت البيع، فلا تتغير أرباحها لاحقاً بتغير أسعار الخامات."
      actions={
        <Button variant="outline" disabled>
          <Download className="h-4 w-4" aria-hidden="true" />
          تصدير CSV
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="الإيرادات" value={formatEgp(0)} icon={Banknote} />
        <StatCard label="تكلفة البضاعة المباعة" value={formatEgp(0)} icon={PackageCheck} tone="ink" />
        <StatCard label="مجمل الربح" value={formatEgp(0)} icon={TrendingUp} />
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        مجمل الربح هنا بعد تكاليف الإنتاج المسجلة فقط، وليس صافي ربح الشركة بعد الضرائب أو المصاريف غير المسجلة.
      </p>

      <Panel
        className="mt-6"
        title="سجل المبيعات"
        action={
          <div className="relative w-48 sm:w-64">
            <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <Input aria-label="بحث في المبيعات" placeholder="عميل أو منتج" className="ps-9" disabled />
          </div>
        }
      >
        <EmptyState
          icon={ReceiptText}
          title="لا توجد مبيعات مسجلة"
          description="تسجيل البيع سيتاح بعد توصيل قاعدة البيانات، ويُخصم من المخزون الجاهز تلقائياً مع منع البيع بأكثر من المتاح."
        />
      </Panel>
    </AppShell>
  );
}
