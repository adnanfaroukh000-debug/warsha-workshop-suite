import { createFileRoute } from "@tanstack/react-router";
import { ScrollText } from "lucide-react";

import { AppShell } from "@/components/app/app-shell";
import { EmptyState, Panel } from "@/components/app/ui-bits";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/audit")({
  head: () => pageHead("سجل التدقيق", "سجل غير قابل للتعديل لتغييرات الأموال والمخزون والإنتاج والصلاحيات."),
  component: AuditPage,
});

function AuditPage() {
  return (
    <AppShell
      title="سجل التدقيق"
      description="كل تغيير في الأموال أو المخزون أو الإنتاج أو الصلاحيات يُسجّل هنا ولا يمكن تعديله أو حذفه."
    >
      <Panel title="السجل" description="متاح للمالك فقط">
        <EmptyState
          icon={ScrollText}
          title="لا توجد أحداث مسجلة"
          description="سيبدأ التسجيل تلقائياً مع أول عملية بعد توصيل قاعدة البيانات."
        />
      </Panel>
    </AppShell>
  );
}
