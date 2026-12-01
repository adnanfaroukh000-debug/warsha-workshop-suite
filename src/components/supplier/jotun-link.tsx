import { Link, useRouter } from "@tanstack/react-router";
import { translate as tr, useLanguage } from "@/lib/language";

/** Finance-only link to the internal Jotun account; renders nothing outside a router (unit tests). */
export function JotunAccountLink({
  label = tr("حساب جوتن"),
}: {
  label?: string;
}) {
  useLanguage();
  const router = useRouter({ warn: false });
  if (!router) return null;
  return (
    <Link
      to="/projects/jotun-account"
      className="text-xs font-medium text-brass underline-offset-2 hover:underline"
    >
      {tr(label)}
    </Link>
  );
}
export function JotunBadge() {
  useLanguage();
  return (
    <span className="ms-2 inline-flex items-center rounded border border-brass/40 px-1.5 text-[11px] font-medium text-brass">
      {tr("جوتن")}
    </span>
  );
}
