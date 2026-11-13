import { createFileRoute } from "@tanstack/react-router";
import { Package, Search } from "lucide-react";

import { AppShell } from "@/components/app/app-shell";
import { CostCalculatorDialog } from "@/components/app/cost-calculator";
import { EmptyState, Panel } from "@/components/app/ui-bits";
import { Input } from "@/components/ui/input";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/products")({
  head: () => pageHead("المنتجات والتكلفة", "مكونات كل منتج ديكور وتفصيل تكلفة القطعة والربح المتوقع."),
  component: ProductsPage,
});

const FORMULA = [
  { label: "تكلفة الخامات", note: "كمية كل خامة × متوسط سعرها المرجّح" },
  { label: "المصنعية", note: "أجر العمالة للقطعة" },
  { label: "المصاريف المحمّلة", note: "تغليف + نقل + أخرى" },
];

function ProductsPage() {
  return (
    <AppShell
      title="المنتجات والتكلفة"
      description="لكل منتج: مكوناته من الخامات، والمصنعية، والمصاريف المحمّلة، وسعر البيع المقترح."
      actions={<CostCalculatorDialog />}
    >
      <section aria-label="طريقة حساب التكلفة" className="surface mb-6 p-5">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {FORMULA.map((f, i) => (
            <div key={f.label} className="flex items-center gap-2">
              <div className="rounded-lg bg-primary-soft px-3 py-2">
                <div className="font-bold text-primary">{f.label}</div>
                <div className="text-[11px] text-muted-foreground">{f.note}</div>
              </div>
              {i < FORMULA.length - 1 && <span className="font-bold text-muted-foreground">+</span>}
            </div>
          ))}
          <span className="font-bold text-muted-foreground">=</span>
          <div className="rounded-lg bg-foreground px-3 py-2 text-background">
            <div className="font-bold">تكلفة القطعة</div>
            <div className="text-[11px] opacity-70">الربح المتوقع = السعر − التكلفة</div>
          </div>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          الربح المتوقع يُحسب من سعر البيع المقترح. الربح المحقق يظهر فقط من المبيعات الفعلية في صفحة المبيعات.
        </p>
      </section>

      <Panel
        title="قائمة المنتجات"
        action={
          <div className="relative w-48 sm:w-64">
            <Search className="pointer-events-none absolute inset-y-0 start-3 my-auto h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <Input aria-label="بحث في المنتجات" placeholder="بحث بالاسم" className="ps-9" disabled />
          </div>
        }
      >
        <EmptyState
          icon={Package}
          title="لا توجد منتجات بعد"
          description="إضافة المنتجات وحفظ مكوناتها ستتاح بعد توصيل قاعدة البيانات. يمكنك تجربة الحساب الآن بالحاسبة المحلية."
        />
      </Panel>
    </AppShell>
  );
}
