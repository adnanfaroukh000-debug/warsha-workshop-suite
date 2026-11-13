import { useState, type ReactNode } from "react";
import { Link, useRouterState } from "@tanstack/react-router";
import { DatabaseZap, Menu } from "lucide-react";

import { Brand } from "./brand";
import { NAV_ITEMS } from "./nav-items";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

function SidebarNav({ onNavigate }: { onNavigate?: (() => void) | undefined }) {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  return (
    <nav aria-label="القائمة الرئيسية" className="flex flex-col gap-1">
      {NAV_ITEMS.map((item) => {
        const active = item.to === "/" ? pathname === "/" : pathname.startsWith(item.to);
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
  return (
    <div className="flex h-full flex-col gap-8 px-4 py-6">
      <div className="px-2">
        <Brand />
      </div>
      <SidebarNav onNavigate={onNavigate} />
      <div className="mt-auto rounded-xl border border-sidebar-border bg-sidebar-accent/40 p-4 text-xs leading-relaxed text-sidebar-muted">
        <div className="mb-1 font-semibold text-sidebar-foreground">نسخة تجريبية خاصة</div>
        تسجيل الدخول والصلاحيات قيد التوصيل في الخطوة التالية.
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

  return (
    <div className="flex min-h-screen w-full bg-background">
      {/* Desktop sidebar (first in DOM → right side in RTL) */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 bg-sidebar lg:block">
        <SidebarBody />
      </aside>

      {/* Mobile sidebar */}
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="right" className="w-72 border-sidebar-border bg-sidebar p-0 text-sidebar-foreground [&>button]:text-sidebar-accent-foreground [&>button]:opacity-90">
          <SheetTitle className="sr-only">القائمة</SheetTitle>
          <SidebarBody onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur">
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
            <span className="text-base font-bold lg:hidden">ورشة</span>
            <span className="ms-auto inline-flex items-center gap-1.5 rounded-full border border-terracotta/30 bg-terracotta-soft px-3 py-1 text-xs font-semibold text-terracotta">
              <span className="h-1.5 w-1.5 rounded-full bg-terracotta" aria-hidden="true" />
              نسخة تجريبية
            </span>
          </div>
          <div role="status" className="banner-warm border-t border-terracotta/20">
            <div className="flex items-center gap-2 px-4 py-2 text-xs font-medium text-foreground/80 sm:px-6 lg:px-10">
              <DatabaseZap className="h-4 w-4 shrink-0 text-terracotta" aria-hidden="true" />
              جارٍ توصيل قاعدة البيانات — لا توجد سجلات فعلية بعد
            </div>
          </div>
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
