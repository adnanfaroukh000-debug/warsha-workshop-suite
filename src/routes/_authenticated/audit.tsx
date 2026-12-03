import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ScrollText, Search } from "lucide-react";

import { AppShell } from "@/components/app/app-shell";
import {
  EmptyState,
  ErrorBlock,
  LoadingBlock,
  Panel,
} from "@/components/app/ui-bits";
import { Input } from "@/components/ui/input";
import { formatDateTime } from "@/lib/format";
import { pageHead } from "@/lib/seo";
import { permissions, useCompany, useSession } from "@/lib/session";
import { listAuditLogs, listAuditorActivity } from "@/lib/warsha-api";
import { ACTION_LABELS as COSTING_ACTION_LABELS } from "@/lib/team-activity";
import { translate as tr, useLanguage } from "@/lib/language";

export const Route = createFileRoute("/_authenticated/audit")({
  head: () =>
    pageHead(
      tr("سجل التدقيق"),
      tr("كل إجراء مسجل باسم من قام به — سجل لا يُعدّل ولا يُحذف."),
    ),
  component: AuditPage,
});

const ACTION_LABELS: Record<string, string> = {
  ...COSTING_ACTION_LABELS,
  "owner.initialized": "تهيئة حساب المالك",
  "company.renamed": "إعادة تسمية الشركة",
  "invitation.created": "إنشاء دعوة",
  "invitation.accepted": "قبول دعوة",
  "invitation.revoked": "إلغاء دعوة",
  "member.role_changed": "تغيير دور عضو",
  "member.revoked": "إلغاء عضوية",
  "owner.role_preview": "تجربة صلاحيات",
  "material.created": "إضافة خامة",
  "material.updated": "تعديل خامة",
  "material.received": "توريد خامة",
  "material.issued": "صرف خامة",
  "product.created": "إضافة منتج",
  "product.updated": "تعديل منتج",
  "work_order.created": "إنشاء أمر تشغيل",
  "work_order.started": "بدء أمر تشغيل",
  "work_order.completed": "اكتمال أمر تشغيل",
  "sale.recorded": "تسجيل بيع",
  "demo.seeded": "إنشاء بيانات تجريبية",
};

function AuditPage() {
  useLanguage();
  const { effectiveRole, status } = useSession();
  if (status !== "ready" || !permissions(effectiveRole).seeAudit)
    return (
      <AppShell title={tr("سجل التدقيق")}>
        <p role="alert">{tr("سجل التدقيق متاح للمالك والمراجع فقط.")}</p>
      </AppShell>
    );
  return <OwnerAuditPage />;
}

function OwnerAuditPage() {
  useLanguage();
  const { companyId } = useCompany();
  const { user, effectiveRole } = useSession();
  const [search, setSearch] = useState("");

  const showDetails = effectiveRole === "owner";
  const logs = useQuery({
    queryKey: ["audit", companyId, user?.id, effectiveRole],
    queryFn: () =>
      showDetails ? listAuditLogs(companyId) : listAuditorActivity(companyId),
  });

  const q = search.trim().toLowerCase();
  const filtered = (logs.data ?? []).filter(
    (l) =>
      !q ||
      (l.actor_email ?? "").toLowerCase().includes(q) ||
      l.action.toLowerCase().includes(q) ||
      tr(ACTION_LABELS[l.action] ?? "")
        .toLowerCase()
        .includes(q) ||
      l.entity.includes(q),
  );

  if (logs.isPending) {
    return (
      <AppShell title={tr("سجل التدقيق")}>
        <LoadingBlock />
      </AppShell>
    );
  }
  if (logs.error) {
    return (
      <AppShell title={tr("سجل التدقيق")}>
        <ErrorBlock
          message={logs.error.message}
          onRetry={() => void logs.refetch()}
        />
      </AppShell>
    );
  }

  return (
    <AppShell
      title={tr("سجل التدقيق")}
      description={tr(
        "كل إجراء مسجل باسم من قام به ووقته — السجل لا يُعدّل ولا يُحذف.",
      )}
    >
      <Panel
        title={tr("الأحداث")}
        description={tr("{0} حدث", tr(filtered.length))}
        action={
          <div className="relative">
            <Search
              className="absolute inset-y-0 start-2.5 my-auto h-4 w-4 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              aria-label={tr("بحث في السجل")}
              placeholder={tr("بحث ببريد أو إجراء")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-48 ps-8"
            />
          </div>
        }
      >
        {filtered.length === 0 ? (
          <EmptyState
            icon={ScrollText}
            title={
              (logs.data ?? []).length === 0
                ? tr("لا توجد أحداث بعد")
                : tr("لا نتائج مطابقة")
            }
            description={
              (logs.data ?? []).length === 0
                ? tr("كل إجراء في الورشة سيُسجَّل هنا تلقائياً.")
                : tr("جرّب كلمة بحث أخرى.")
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-xs text-muted-foreground">
                  <th className="pb-2 pe-4 text-start font-medium">
                    {tr("الوقت")}
                  </th>
                  <th className="pb-2 pe-4 text-start font-medium">
                    {tr("الإجراء")}
                  </th>
                  <th className="pb-2 pe-4 text-start font-medium">
                    {tr("بواسطة")}
                  </th>
                  {showDetails && (
                    <th className="pb-2 text-start font-medium">
                      {tr("التفاصيل")}
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {filtered.map((l) => (
                  <tr
                    id={"audit-" + l.id}
                    key={l.id}
                    className="border-b border-border/60 align-top last:border-0"
                  >
                    <td className="py-2.5 pe-4 whitespace-nowrap text-muted-foreground">
                      {formatDateTime(l.created_at)}
                    </td>
                    <td className="py-2.5 pe-4 font-medium">
                      {tr(ACTION_LABELS[l.action] ?? l.action)}
                    </td>
                    <td className="py-2.5 pe-4 text-muted-foreground" dir="ltr">
                      {l.actor_email ?? "—"}
                    </td>
                    {showDetails && "details" in l && (
                      <td className="py-2.5 text-xs text-muted-foreground">
                        <code className="break-all" dir="ltr">
                          {JSON.stringify(l.details)}
                        </code>
                      </td>
                    )}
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
