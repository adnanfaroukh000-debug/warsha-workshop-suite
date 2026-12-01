import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { translate as tr, useLanguage } from "@/lib/language";

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "primary",
}: {
  label: string;
  value: string;
  hint?: string;
  icon: LucideIcon;
  tone?: "primary" | "brass" | "ink" | "gain";
}) {
  useLanguage();
  return (
    <div className="surface p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="text-sm font-medium text-muted-foreground">
          {tr(label)}
        </div>
        <span
          className={cn(
            "grid h-9 w-9 place-items-center rounded-lg",
            tone === "primary" && "bg-primary-soft text-primary",
            tone === "brass" && "bg-brass-soft text-brass",
            tone === "gain" && "bg-gain-soft text-gain",
            tone === "ink" && "bg-secondary text-secondary-foreground",
          )}
        >
          <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
        </span>
      </div>
      <div className="num mt-3 text-[26px] font-bold leading-none">{value}</div>
      {hint && (
        <div className="mt-2 text-xs text-muted-foreground">{tr(hint)}</div>
      )}
    </div>
  );
}

export function Panel({
  title,
  description,
  action,
  children,
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  useLanguage();
  return (
    <section className={cn("surface", className)}>
      <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
        <div>
          <h2 className="text-base font-bold">{tr(title)}</h2>
          {description && (
            <p className="mt-0.5 text-xs text-muted-foreground">
              {tr(description)}
            </p>
          )}
        </div>
        {action}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  useLanguage();
  return (
    <div className="flex flex-col items-center justify-center px-4 py-10 text-center">
      <div className="relative mb-4">
        <div
          className="absolute inset-0 -m-2 rounded-2xl border border-dashed border-border"
          aria-hidden="true"
        />
        <div className="grid h-12 w-12 place-items-center rounded-xl bg-muted text-muted-foreground">
          <Icon className="h-6 w-6" aria-hidden="true" />
        </div>
      </div>
      <h3 className="text-sm font-bold">{tr(title)}</h3>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
        {tr(description)}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function LoadingBlock({
  label = tr("جارٍ تحميل البيانات…"),
}: {
  label?: string;
}) {
  useLanguage();
  return (
    <div
      className="flex items-center justify-center gap-3 px-4 py-12 text-sm text-muted-foreground"
      role="status"
    >
      <span
        className="h-4 w-4 animate-spin rounded-full border-2 border-border border-t-primary"
        aria-hidden="true"
      />
      {tr(label)}
    </div>
  );
}

export function ErrorBlock({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  useLanguage();
  return (
    <div
      className="flex flex-col items-center justify-center px-4 py-10 text-center"
      role="alert"
    >
      <p className="text-sm font-semibold text-destructive">
        {tr("تعذّر تحميل البيانات")}
      </p>
      <p className="mt-1 max-w-sm text-xs text-muted-foreground">
        {tr(message)}
      </p>
      {onRetry && (
        <button
          onClick={onRetry}
          className="mt-4 rounded-md border border-input bg-background px-3 py-1.5 text-xs font-medium transition-colors hover:bg-accent"
        >
          {tr("إعادة المحاولة")}
        </button>
      )}
    </div>
  );
}
