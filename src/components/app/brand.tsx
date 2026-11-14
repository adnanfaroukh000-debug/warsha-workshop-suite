export function BrandMark({ className = "h-9 w-9" }: { className?: string }) {
  // Geometric mark: a cut brass piece resting inside a midnight frame — every piece accounted for.
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <rect x="1" y="1" width="38" height="38" rx="10" className="fill-sidebar-primary" />
      <path d="M11 11h18v6H17v12h-6z" className="fill-sidebar" />
      <rect x="20" y="20" width="9" height="9" rx="1.5" className="fill-sidebar" opacity="0.55" />
    </svg>
  );
}

export function BrandMarkLight({ className = "h-9 w-9" }: { className?: string }) {
  // Variant for light surfaces: midnight frame, brass piece.
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <rect x="1" y="1" width="38" height="38" rx="10" className="fill-primary" />
      <path d="M11 11h18v6H17v12h-6z" className="fill-brass" />
      <rect x="20" y="20" width="9" height="9" rx="1.5" className="fill-primary-foreground" opacity="0.85" />
    </svg>
  );
}

export function Brand() {
  return (
    <div className="flex items-center gap-3">
      <BrandMark />
      <div className="leading-tight">
        <div className="text-xl font-extrabold tracking-tight text-sidebar-accent-foreground">ورشة</div>
        <div className="text-[11px] font-medium text-sidebar-muted">كل قطعة، حسابها واضح</div>
      </div>
    </div>
  );
}
