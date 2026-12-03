import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Bell, ArrowUp, ArrowDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { PRICE_LIST, formatListPrice } from "@/lib/price-list";
import { formatDateTime } from "@/lib/format";
import type { NotificationFeed } from "@/lib/price-notifications";
import { translate as tr, useLanguage, currentLanguage } from "@/lib/language";

export function NotificationPanel({
  feed,
  loading,
  error,
  message,
  pending,
  refreshing,
  retry,
  mark,
  demo = false,
}: {
  feed?: NotificationFeed | undefined;
  loading?: boolean;
  error?: boolean;
  message?: string;
  pending?: boolean;
  refreshing?: boolean;
  retry?: () => void;
  mark?: (latest: number) => void;
  demo?: boolean;
}) {
  useLanguage();
  const [open, setOpen] = useState(false);
  const count = error ? null : feed?.unread_count;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative shrink-0"
          aria-label={tr(
            "إشعارات تغيّر الأسعار{0}",
            tr(count ? tr("، {0} غير مقروء", tr(count)) : ""),
          )}
          title={tr("إشعارات تغيّر الأسعار")}
        >
          <Bell className="h-5 w-5" aria-hidden="true" />
          {!!count && (
            <span
              aria-hidden="true"
              className="absolute -end-1 -top-1 min-w-5 rounded-full bg-primary px-1 text-[10px] text-primary-foreground"
            >
              {count > 99 ? "99+" : count}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        dir={currentLanguage() === "ar" ? "rtl" : "ltr"}
        align="end"
        className="w-[min(24rem,calc(100vw-2rem))] p-0"
        aria-label={tr("إشعارات تغيّر الأسعار")}
      >
        <div className="border-b border-border p-4">
          <h2 className="font-bold">{tr("تغيّر الأسعار")}</h2>
          {demo && (
            <p className="mt-1 text-xs text-brass">
              {tr("DEMO · إشعارات خيالية للمعاينة فقط، لم تُرسل.")}
            </p>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="mt-2 h-auto whitespace-normal text-start"
            disabled={
              demo ||
              pending ||
              refreshing ||
              loading ||
              error ||
              !feed?.unread_count
            }
            onClick={() => {
              if (feed) mark?.(feed.latest_observed_id);
            }}
          >
            {pending ? tr("جارٍ تحديد القراءة…") : tr("تحديد الكل كمقروء")}
          </Button>
        </div>
        {refreshing && !loading && !pending && (
          <p role="status" className="px-4 pt-3 text-xs text-muted-foreground">
            {tr("جارٍ تحديث الإشعارات…")}
          </p>
        )}
        {message && (
          <p role="status" className="px-4 pt-3 text-xs">
            {tr(message)}
          </p>
        )}
        {loading ? (
          <p role="status" className="p-4 text-sm">
            {tr("جارٍ تحميل الإشعارات…")}
          </p>
        ) : error ? (
          <div role="alert" className="p-4 text-sm">
            {tr("تعذّر تحميل الإشعارات؛ حالة القراءة غير مؤكدة.")}
            <Button
              variant="outline"
              size="sm"
              onClick={retry}
              disabled={pending}
              className="mt-3"
            >
              {tr("إعادة المحاولة")}
            </Button>
          </div>
        ) : (
          <ul className="max-h-[55dvh] overflow-y-auto divide-y divide-border">
            {feed?.items.map((e) => (
              <li
                key={e.id}
                className={`p-4 ${e.id > (feed?.cursor ?? 0) ? "bg-muted/50" : ""}`}
              >
                <p className="break-words text-sm font-semibold">
                  <bdi>
                    {e.kind !== "material"
                      ? (PRICE_LIST[Number(e.entity_key) - 1]?.name ??
                        e.piece_name ??
                        "قطعة غير متاحة")
                      : (e.material_name ?? "خامة محذوفة")}
                  </bdi>
                </p>
                <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                  {e.direction === "increase" ? (
                    <ArrowUp className="h-3 w-3" />
                  ) : (
                    <ArrowDown className="h-3 w-3" />
                  )}
                  {e.direction === "increase" ? tr("زيادة") : tr("انخفاض")}{" "}
                  {e.kind === "selling"
                    ? tr("سعر البيع")
                    : e.kind === "reported_cost"
                      ? tr("التكلفة المستوردة من PDF")
                      : tr("سعر الخامة")}
                  {e.id > (feed?.cursor ?? 0) && (
                    <span className="ms-auto text-primary">
                      {tr("غير مقروء")}
                    </span>
                  )}
                </p>
                <dl className="mt-2 grid grid-cols-2 gap-1 text-xs">
                  <dt>{tr("السابق")}</dt>
                  <dd>
                    <bdi>{formatListPrice(e.previous_piastres)}</bdi>
                  </dd>
                  <dt>{tr("الجديد")}</dt>
                  <dd>
                    <bdi>{formatListPrice(e.new_piastres)}</bdi>
                  </dd>
                  <dt>{tr("الفرق")}</dt>
                  <dd>
                    <bdi>
                      {e.direction === "increase" ? "+" : "−"}
                      {formatListPrice(
                        Math.abs(e.new_piastres - e.previous_piastres),
                      )}
                    </bdi>
                  </dd>
                </dl>
                <time
                  dateTime={e.created_at}
                  className="mt-2 block text-[11px] text-muted-foreground"
                >
                  {formatDateTime(e.created_at)}
                  {tr(" · القاهرة")}
                </time>
              </li>
            ))}
            {!feed?.items.length && (
              <li
                role="status"
                className="p-6 text-center text-sm text-muted-foreground"
              >
                {tr("لا توجد تغيّرات أسعار بعد")}
              </li>
            )}
          </ul>
        )}
        {!demo && (
          <Link
            to="/price-changes"
            onClick={() => setOpen(false)}
            className="block border-t border-border p-4 text-sm font-semibold text-primary"
          >
            {tr("سجل تغيّر الأسعار")}
          </Link>
        )}
      </PopoverContent>
    </Popover>
  );
}
