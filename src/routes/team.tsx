import { createFileRoute } from "@tanstack/react-router";
import { Check, Minus, UserPlus, Users } from "lucide-react";

import { AppShell } from "@/components/app/app-shell";
import { EmptyState, Panel } from "@/components/app/ui-bits";
import { Button } from "@/components/ui/button";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/team")({
  head: () => pageHead("الفريق والصلاحيات", "أعضاء الشركة بالدعوة فقط، وأدوار المالك والحسابات والمخزن والمصنع."),
  component: TeamPage,
});

const ROLES = ["المالك", "الحسابات", "المخزن", "المصنع"];
const MATRIX: { area: string; access: boolean[] }[] = [
  { area: "إعدادات الشركة والفريق وسجل التدقيق", access: [true, false, false, false] },
  { area: "الأسعار والتكاليف والمبيعات والأرباح", access: [true, true, false, false] },
  { area: "تكلفة شراء الخامات وإعداد تكلفة المنتج", access: [true, true, false, false] },
  { area: "كميات المخزون وحركاته وصرف الخامات", access: [true, false, true, false] },
  { area: "إنشاء وبدء وإكمال أوامر التشغيل", access: [true, false, false, true] },
  { area: "عرض الإنتاج وتوفر الخامات", access: [true, true, true, true] },
];

function TeamPage() {
  return (
    <AppShell
      title="الفريق والصلاحيات"
      description="العضوية بالدعوة فقط. من يسجّل دون دعوة يرى رسالة «بانتظار الموافقة»."
      actions={
        <Button disabled>
          <UserPlus className="h-4 w-4" aria-hidden="true" />
          دعوة عضو
        </Button>
      }
    >
      <Panel title="مصفوفة الصلاحيات" description="ستُطبّق على مستوى قاعدة البيانات، لا بإخفاء الأزرار فقط">
        <div className="-mx-5 overflow-x-auto px-5">
          <table className="w-full min-w-[520px] text-sm">
            <thead>
              <tr className="text-xs text-muted-foreground">
                <th scope="col" className="pb-3 text-start font-semibold">المجال</th>
                {ROLES.map((r) => (
                  <th key={r} scope="col" className="pb-3 text-center font-semibold">{r}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {MATRIX.map((row) => (
                <tr key={row.area} className="border-t border-border">
                  <th scope="row" className="py-3 text-start font-medium">{row.area}</th>
                  {row.access.map((ok, i) => (
                    <td key={i} className="py-3 text-center">
                      {ok ? (
                        <Check className="mx-auto h-4 w-4 text-primary" aria-label="مسموح" />
                      ) : (
                        <Minus className="mx-auto h-4 w-4 text-muted-foreground/50" aria-label="غير مسموح" />
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      <Panel className="mt-6" title="الأعضاء والدعوات">
        <EmptyState
          icon={Users}
          title="لا يوجد أعضاء بعد"
          description="الدعوات تُسجّل باسم البريد الإلكتروني، وينضم العضو عند تسجيله بنفس البريد بعد تأكيده. لن تُرسل رسائل دعوة تلقائياً في هذه المرحلة."
        />
      </Panel>
    </AppShell>
  );
}
