import { createFileRoute } from "@tanstack/react-router";
import { FolderOpen, ShieldAlert } from "lucide-react";
import { AppShell } from "@/components/app/app-shell";
import { permissions, useSession } from "@/lib/session";
import { pageHead } from "@/lib/seo";

export const Route = createFileRoute("/_authenticated/projects")({
  head: () => pageHead("مشاريع", "صفحة مبدئية لقسم المشاريع؛ سيتم تحديد تفاصيلها لاحقًا."),
  component: ProjectsPage,
});

function ProjectsPage() {
  const { status, current, effectiveRole } = useSession();
  const allowed = status === "ready" && current !== null && permissions(effectiveRole).seeFinance;
  return (
    <AppShell title="مشاريع" description="صفحة مبدئية؛ سيتم تحديد تفاصيل قسم المشاريع لاحقًا.">
      {allowed ? (
        <div className="flex flex-col items-center gap-4 border border-dashed border-border px-6 py-16 text-center">
          <span className="flex h-14 w-14 items-center justify-center rounded-full border border-brass/30 bg-brass-soft">
            <FolderOpen className="h-7 w-7 text-brass" aria-hidden="true" />
          </span>
          <div className="space-y-1.5">
            <p className="text-base font-semibold">تفاصيل المشاريع قريبًا</p>
            <p className="max-w-md text-sm leading-relaxed text-muted-foreground">
              سيتم إضافة تفاصيل المشاريع لاحقًا.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-3 border border-border p-5" role="alert">
          <ShieldAlert className="h-5 w-5 text-muted-foreground" aria-hidden="true" />
          <p>صفحة المشاريع متاحة للمالك والمحاسب فقط.</p>
        </div>
      )}
    </AppShell>
  );
}
