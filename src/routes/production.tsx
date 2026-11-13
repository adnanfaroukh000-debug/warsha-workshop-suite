import { createFileRoute } from "@tanstack/react-router";
import { Clock3, Hammer, CircleCheck } from "lucide-react";

import { AppShell } from "@/components/app/app-shell";
import { EmptyState } from "@/components/app/ui-bits";
import { formatInt } from "@/lib/format";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/production")({
  head: () => pageHead("الإنتاج", "أوامر التشغيل من الانتظار إلى التنفيذ إلى الاكتمال مع توفر الخامات."),
  component: ProductionPage,
});

const COLUMNS = [
  { key: "queued", label: "في الانتظار", icon: Clock3, note: "تُستهلك الخامات عند إنشاء الأمر" },
  { key: "working", label: "قيد التنفيذ", icon: Hammer, note: "بدأ العمل على الأمر" },
  { key: "completed", label: "مكتمل", icon: CircleCheck, note: "أُضيف المنتج الجاهز للمخزون" },
];

function ProductionPage() {
  return (
    <AppShell
      title="الإنتاج"
      description="أوامر التشغيل: المنتج، الكمية، تاريخ التسليم، والحالة. لا يمكن تكرار الإكمال أو تخطي المراحل."
    >
      <div className="grid gap-4 md:grid-cols-3">
        {COLUMNS.map((c) => (
          <section key={c.key} aria-label={c.label} className="surface flex flex-col">
            <header className="flex items-center justify-between border-b border-border px-4 py-3">
              <div className="flex items-center gap-2 text-sm font-bold">
                <c.icon className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                {c.label}
              </div>
              <span className="num rounded-full bg-muted px-2 py-0.5 text-xs font-semibold">{formatInt(0)}</span>
            </header>
            <EmptyState icon={c.icon} title="لا توجد أوامر" description={c.note} />
          </section>
        ))}
      </div>
    </AppShell>
  );
}
