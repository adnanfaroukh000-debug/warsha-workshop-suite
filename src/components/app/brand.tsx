import { translate as tr, useLanguage } from "@/lib/language";
export function BrandMark({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <rect
        x="1"
        y="1"
        width="38"
        height="38"
        rx="10"
        className="fill-primary"
      />
      <path d="M11 11h18v6H17v12h-6z" className="fill-primary-foreground" />
      <rect
        x="20"
        y="20"
        width="9"
        height="9"
        rx="1.5"
        className="fill-sidebar-primary"
      />
    </svg>
  );
}

export function BrandMarkLight({
  className = "h-9 w-9",
}: {
  className?: string;
}) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      <rect
        x="1"
        y="1"
        width="38"
        height="38"
        rx="10"
        className="fill-sidebar"
      />
      <path d="M11 11h18v6H17v12h-6z" className="fill-primary-foreground" />
      <rect
        x="20"
        y="20"
        width="9"
        height="9"
        rx="1.5"
        className="fill-sidebar-primary"
      />
    </svg>
  );
}

export function Brand() {
  useLanguage();
  return (
    <div className="flex items-center gap-3">
      <BrandMark />
      <div className="leading-tight">
        <div className="text-xl font-extrabold tracking-tight text-sidebar-accent-foreground">
          {tr("مكتبي")}
        </div>
        <div className="text-[11px] font-medium text-sidebar-muted">
          {tr("كل قطعة، حسابها واضح")}
        </div>
      </div>
    </div>
  );
}
