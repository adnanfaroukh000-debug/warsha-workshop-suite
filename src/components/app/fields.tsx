import { useId, type ReactNode } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import { translate as tr, useLanguage } from "@/lib/language";

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
}: {
  label: string;
  hint?: string | undefined;
  error?: boolean | undefined;
  children: ReactNode;
  htmlFor?: string | undefined;
}) {
  useLanguage();
  const autoId = useId();
  const id = htmlFor ?? autoId;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-xs font-semibold">
        {tr(label)}
      </Label>
      {children}
      {hint && (
        <p
          className={cn(
            "text-[11px]",
            error ? "font-medium text-destructive" : "text-muted-foreground",
          )}
        >
          {tr(hint)}
        </p>
      )}
    </div>
  );
}

export function MoneyInput({
  id,
  value,
  onChange,
  error,
  placeholder = "0.00",
  autoFocus,
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  error?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  useLanguage();
  const autoId = useId();
  return (
    <div className="relative" dir="ltr">
      <Input
        id={id ?? autoId}
        inputMode="decimal"
        dir="ltr"
        placeholder={placeholder}
        value={value}
        autoFocus={autoFocus}
        onChange={(e) => onChange(e.target.value)}
        aria-invalid={error || undefined}
        className={cn(
          "num pr-12 text-left",
          error && "border-destructive focus-visible:ring-destructive",
        )}
      />
      <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-xs text-muted-foreground">
        {tr("ج.م")}
      </span>
    </div>
  );
}

export function QtyInput({
  id,
  value,
  onChange,
  error,
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  error?: boolean;
}) {
  const autoId = useId();
  return (
    <Input
      id={id ?? autoId}
      inputMode="numeric"
      dir="ltr"
      placeholder="0"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-invalid={error || undefined}
      className={cn(
        "num text-left",
        error && "border-destructive focus-visible:ring-destructive",
      )}
    />
  );
}
