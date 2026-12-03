import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { Building2, Eye, LogOut, Menu } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Brand } from "./brand";
import { LanguageSwitch } from "./language-switch";
import { navForRole } from "./nav-items";
import { ListSearch } from "./list-search";
import { matchesSearch } from "@/lib/projects/workspace";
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
import { translate as tr, useLanguage } from "@/lib/language";

function SidebarNav({ onNavigate }: { onNavigate?: (() => void) | undefined }) {
  useLanguage();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const { effectiveRole } = useSession();
  const [query, setQuery] = useState("");
  const items = navForRole(effectiveRole).filter((item) =>
    matchesSearch(query, item.label, tr(item.label)),
  );
  return (
    <nav aria-label={tr("القائمة الرئيسية")} className="flex flex-col gap-1">
      <ListSearch label="بحث في الأقسام" value={query} onChange={setQuery} />
      {query && !items.length && (
        <p role="status">{tr("لا توجد نتائج مطابقة.")}</p>
      )}
      {items.map((item) => {
        const active =
          pathname === item.to ||
          (item.to === "/suppliers" &&
            pathname === "/projects/jotun-account") ||
          (item.to === "/administration" &&
            ["/overview", "/price-changes", "/audit"].includes(pathname));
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
                active
                  ? "text-sidebar-primary"
                  : "text-sidebar-muted group-hover:text-sidebar-foreground",
              )}
              aria-hidden="true"
            />
            <span>{tr(item.label)}</span>
            {active && (
              <span
                className="ms-auto h-1.5 w-1.5 rounded-full bg-sidebar-primary"
                aria-hidden="true"
              />
            )}
          </Link>
        );
      })}
    </nav>
  );
}

function SidebarBody({
  onNavigate,
}: {
  onNavigate?: (() => void) | undefined;
}) {
  useLanguage();
  const { memberships, current, selectCompany, email, effectiveRole, signOut } =
    useSession();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  async function handleSignOut() {
    toast.dismiss();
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
            {tr("الشركة")}
          </label>
          <Select value={current.company_id} onValueChange={selectCompany}>
            <SelectTrigger className="w-full border-sidebar-border bg-sidebar-accent/50 text-sidebar-accent-foreground">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {memberships.map((m) => (
                <SelectItem key={m.company_id} value={m.company_id}>
                  {m.company_name}
                  {m.is_demo ? tr(" (تجريبية)") : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}

      <SidebarNav onNavigate={onNavigate} />

      <div className="mt-auto space-y-3">
        <div className="rounded-xl border border-sidebar-border bg-sidebar-accent/40 p-3.5 text-xs leading-relaxed">
          <div
            className="truncate font-semibold text-sidebar-accent-foreground"
            dir="ltr"
            title={email ?? undefined}
          >
            {email}
          </div>
          <div className="mt-1 text-sidebar-muted">
            {tr("الدور: ")}
            <span className="font-semibold text-sidebar-primary">
              {effectiveRole ? tr(ROLE_LABELS[effectiveRole]) : "—"}
            </span>
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={handleSignOut}
          className="w-full justify-start text-sidebar-muted hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground"
        >
          <LogOut className="h-4 w-4" aria-hidden="true" />
          {tr("تسجيل الخروج")}
        </Button>
      </div>
    </div>
  );
}

function PreviewBanner() {
  useLanguage();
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
      toast.success(tr("عدت إلى صلاحيات المالك الكاملة"));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : tr("تعذّر إنهاء التجربة"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div role="status" className="banner-warm border-t border-brass/25">
      <div className="flex flex-wrap items-center gap-2 px-4 py-2 text-xs font-medium text-foreground/85 sm:px-6 lg:px-10">
        <Eye className="h-4 w-4 shrink-0 text-brass" aria-hidden="true" />
        {tr("وضع تجربة الصلاحيات — ترى التطبيق الآن بدور «")}
        {tr(ROLE_LABELS[current.preview_role])}»
        <Button
          size="sm"
          variant="outline"
          className="h-7 px-2.5 text-xs"
          onClick={exitPreview}
          disabled={busy}
        >
          {tr("إنهاء التجربة")}
        </Button>
      </div>
    </div>
  );
}

function ScrollToRecord() {
  const hash = useRouterState({ select: (state) => state.location.hash });
  useEffect(() => {
    if (!hash) return;
    function scroll() {
      const target = document.getElementById(hash);
      if (target) target.scrollIntoView({ block: "center" });
      return !!target;
    }
    if (scroll()) return;
    const observer = new MutationObserver(() => {
      if (scroll()) observer.disconnect();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [hash]);
  return null;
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
  const language = useLanguage();
  const [open, setOpen] = useState(false);
  const {
    current,
    effectiveRole,
    verificationStatus,
    accessDenied,
    refresh,
    signOut,
  } = useSession();
  const perms = permissions(effectiveRole);
  const path = useRouterState({ select: (s) => s.location.pathname });
  const sharedSections: Record<string, string> = {
    "/owner-dashboard": "dashboard",
    "/suppliers": "suppliers",
    "/customers": "customers",
    "/projects": "projects",
    "/cost-materials": "materials",
    "/purchases": "purchases",
    "/selling": "selling",
    "/treasury": "treasury",
  };

  return (
    <div className="flex min-h-screen w-full bg-background">
      {/* Desktop sidebar (first in DOM → right side in RTL) */}
      <aside className="print:hidden sticky top-0 hidden h-screen w-64 shrink-0 overflow-y-auto bg-sidebar lg:block">
        <SidebarBody />
      </aside>

      {/* Mobile sidebar */}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side={language === "ar" ? "right" : "left"}
          className="w-72 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground [&>button]:text-sidebar-accent-foreground [&>button]:opacity-90"
        >
          <SheetTitle className="sr-only">{tr("القائمة")}</SheetTitle>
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
              aria-label={tr("فتح القائمة")}
            >
              <Menu className="h-5 w-5" />
            </Button>
            <span className="text-base font-bold lg:hidden">
              {current?.company_name ?? tr("مكتبي")}
            </span>
            <span className="ms-auto inline-flex items-center gap-2">
              <LanguageSwitch />
              <NotificationGate />
              {current?.is_demo && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-brass/30 bg-brass-soft px-3 py-1 text-xs font-semibold text-brass">
                  <span
                    className="h-1.5 w-1.5 rounded-full bg-brass"
                    aria-hidden="true"
                  />
                  {tr("شركة تجريبية")}
                </span>
              )}
              {effectiveRole && (
                <span className="hidden rounded-full border border-border bg-muted px-3 py-1 text-xs font-semibold text-muted-foreground sm:inline-flex">
                  {tr(ROLE_LABELS[effectiveRole])}
                </span>
              )}
            </span>
          </div>
          <PreviewBanner />
          {import.meta.env.MODE === "warsha-isolated" && <ScrollToRecord />}
          {accessDenied && (
            <div
              role="alert"
              className="flex flex-wrap items-center gap-3 border-t border-border px-4 py-2 text-sm sm:px-6"
            >
              <span>
                {tr(
                  "لا يزال الخادم يرفض عرض بيانات مالية لهذا الحساب بعد إعادة التحقق؛ أُخفيت القيم والتصدير.",
                )}
              </span>
              <button
                type="button"
                className="min-h-10 underline"
                onClick={() => void refresh()}
              >
                {tr("إعادة التحقق")}
              </button>
              <button
                type="button"
                className="min-h-10 underline"
                onClick={() => {
                  signOut().catch(() => {});
                }}
              >
                {tr("تسجيل الخروج ثم الدخول")}
              </button>
            </div>
          )}
          {verificationStatus === "retrying" && (
            <p
              role="status"
              className="border-t border-border px-4 py-2 text-sm text-muted-foreground sm:px-6"
            >
              {tr(
                "تعذّر التحقق من العضوية الآن؛ سنعيد المحاولة أثناء فتح الموقع. بياناتك غير المحفوظة باقية، وحالة الاتصال غير مؤكدة.",
              )}
            </p>
          )}
        </header>

        <main className="flex-1 px-4 py-8 sm:px-6 lg:px-10">
          <div className="mx-auto w-full max-w-6xl">
            <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h1 className="text-2xl font-extrabold tracking-tight sm:text-[28px]">
                  {tr(title)}
                </h1>
                {description && (
                  <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
                    {tr(description)}
                  </p>
                )}
              </div>
              {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
            </div>
            {import.meta.env.MODE === "warsha-isolated" &&
              perms.seeFinance &&
              sharedSections[path] && (
                <a
                  className="mb-4 inline-block rounded border px-3 py-2 text-primary underline print:hidden"
                  href={
                    "/practice/?section=" +
                    sharedSections[path] +
                    (language === "en" ? "&lang=en" : "")
                  }
                >
                  {tr("فتح القسم في المعاينة المشتركة")}
                </a>
              )}
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
