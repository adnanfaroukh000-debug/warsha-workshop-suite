import { useState, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { Building2, Eye, LogOut, Menu } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Brand } from "./brand";
import { navForRole } from "./nav-items";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { permissions, useSession } from "@/lib/session";
import { setRolePreview } from "@/lib/warsha-api";
import { ROLE_LABELS } from "@/lib/warsha-types";
import { cn } from "@/lib/utils";
import { NotificationGate } from "@/components/notifications/notification-gate";

function SidebarNav({ onNavigate }: { onNavigate?: (() => void) | undefined }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { effectiveRole } = useSession();
  const items = navForRole(effectiveRole);
  return (
    <nav aria-label="القائمة الرئيسية" className="flex flex-col gap-1">
      {items.map((item) => {
        const active = pathname.startsWith(item.to);
        const Icon = item.icon;
        return (
          <Link
            key={item.to}
            to={item.to}
            onClick={onNavigate}
            aria-current={active ? "page" : undefined}
            className={cn(
              "group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors",
              "focus-visible:outline-2 focus-visible:outline-sidebar-ring",
              active
                ? "bg-sidebar-accent text-sidebar-accent-foreground"
                : "text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
            )}
          >
            <Icon
              className={cn(
                "h-[18px] w-[18px] shrink-0",
                active ? "text-sidebar-primary" : "text-sidebar-muted group-hover:text-sidebar-foreground",
              )}
              aria-hidden="true"
            />
            <span>{item.label}</span>
            {active && <span className="ms-auto h-1.5 w-1.5 rounded-full bg-sidebar-primary" aria-hidden="true" />}
          </Link>
        );
      })}
    </nav>
  );
}

function SidebarBody({ onNavigate }: { onNavigate?: (() => void) | undefined }) {
  const { memberships, current, selectCompany, email, effectiveRole, signOut } = useSession();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  async function handleSignOut() {
    await queryClient.cancelQueries();
    queryClient.clear();
    await signOut();
    navigate({ to: "/auth", replace: true });
  }

  return (
    <div className="flex min-h-full flex-col gap-6 px-4 py-6">
      <div className="px-2">
        <Brand />
      </div>

      {memberships.length > 1 && current && (
        <div className="px-1">
          <label className="mb-1.5 flex items-center gap-1.5 px-1 text-[11px] font-medium text-sidebar-muted">
            <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
            الشركة
          </label>
          <Select value={current.company_id} onValueChange={selectCompany}>
            <SelectTrigger className="w-full border-sidebar-border bg-sidebar-accent/50 text-sidebar-accent-foreground">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {memberships.map((m) => (
                <SelectItem key={m.company_id} value={m.company_id}>
                  {m.company_name}
                  {m.is_demo ? " (تجريبية)" : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <SidebarNav onNavigate={onNavigate} />

      <div className="mt-auto space-y-3">
        <div className="rounded-xl border border-sidebar-border bg-sidebar-accent/40 p-3.5 text-xs leading-relaxed">
          <div className="truncate font-semibold text-sidebar-accent-foreground" dir="ltr" title={email ?? undefined}>
            {email}
          </div>
          <div className="mt-1 text-sidebar-muted">
            الدور: <span className="font-semibold text-sidebar-primary">{effectiveRole ? ROLE_LABELS[effectiveRole] : "—"}</span>
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={handleSignOut}
          className="w-full justify-start text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          تسجيل الخروج
        </Button>
      </div>
    </div>
  );
}

function PreviewBanner() {
  const { current, isRealOwner, refresh } = useSession();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  if (!current?.preview_role || !isRealOwner) return null;

  async function exitPreview() {
    if (!current) return;
    setBusy(true);
    try {
      await setRolePreview(current.company_id, null);
      await refresh();
      queryClient.clear();
      toast.success("عدت إلى صلاحيات المالك الكاملة");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "تعذّر إنهاء التجربة");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="status" className="banner-warm border-t border-brass/25">
      <div className="flex flex-wrap items-center gap-2 px-4 py-2 text-xs font-medium text-foreground/85 sm:px-6 lg:px-10">
        <Eye className="h-4 w-4 shrink-0 text-brass" aria-hidden="true" />
        وضع تجربة الصلاحيات — ترى التطبيق الآن بدور «{ROLE_LABELS[current.preview_role]}»
        <Button size="sm" variant="outline" className="h-7 px-2.5 text-xs" onClick={exitPreview} disabled={busy}>
          إنهاء التجربة
        </Button>
      </div>
    </div>
  );
}

export function AppShell({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const { current, effectiveRole, verificationStatus, accessDenied, refresh, signOut } = useSession();
  const perms = permissions(effectiveRole);

  return (
    <div className="flex min-h-screen w-full bg-background">
      {/* Desktop sidebar (first in DOM → right side in RTL) */}
      <aside className="print:hidden sticky top-0 hidden h-screen w-64 shrink-0 bg-sidebar lg:block">
        <SidebarBody />
      </aside>

      {/* Mobile sidebar */}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="right"
          className="w-72 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground [&>button]:text-sidebar-accent-foreground [&>button]:opacity-90"
        >
          <SheetTitle className="sr-only">القائمة</SheetTitle>
          <div className="h-full overflow-y-auto overscroll-contain">
            <SidebarBody onNavigate={() => setOpen(false)} />
          </div>
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="print:hidden sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur">
          <div className="flex h-14 items-center gap-3 px-4 sm:px-6 lg:px-10">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              onClick={() => setOpen(true)}
              aria-label="فتح القائمة"
            >
              <Menu className="h-5 w-5" />
            </Button>
            <span className="text-base font-bold lg:hidden">{current?.company_name ?? "ورشة"}</span>
            <span className="ms-auto inline-flex items-center gap-2">
              <NotificationGate />
              {current?.is_demo && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-brass/30 bg-brass-soft px-3 py-1 text-xs font-semibold text-brass">
                  <span className="h-1.5 w-1.5 rounded-full bg-brass" aria-hidden="true" />
                  شركة تجريبية
                </span>
              )}
              {effectiveRole && (
                <span className="hidden rounded-full border border-border bg-muted px-3 py-1 text-xs font-semibold text-muted-foreground sm:inline-flex">
                  {ROLE_LABELS[effectiveRole]}
                </span>
              )}
            </span>
          </div>
          <PreviewBanner />
          {accessDenied && <div role="alert" className="flex flex-wrap items-center gap-3 border-t border-border px-4 py-2 text-sm sm:px-6"><span>لا يزال الخادم يرفض عرض بيانات مالية لهذا الحساب بعد إعادة التحقق؛ أُخفيت القيم والتصدير.</span><button type="button" className="min-h-10 underline" onClick={() => void refresh()}>إعادة التحقق</button><button type="button" className="min-h-10 underline" onClick={() => { signOut().catch(() => {}); }}>تسجيل الخروج ثم الدخول</button></div>}
          {verificationStatus === "retrying" && <p role="status" className="border-t border-border px-4 py-2 text-sm text-muted-foreground sm:px-6">تعذّر التحقق من العضوية الآن؛ سنعيد المحاولة أثناء فتح الموقع. بياناتك غير المحفوظة باقية، وحالة الاتصال غير مؤكدة.</p>}
        </header>

        <main className="flex-1 px-4 py-8 sm:px-6 lg:px-10">
          <div className="mx-auto w-full max-w-6xl">
            <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h1 className="text-2xl font-extrabold tracking-tight sm:text-[28px]">{title}</h1>
                {description && <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">{description}</p>}
              </div>
              {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
            </div>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}

export { permissions };
