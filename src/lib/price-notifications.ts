import { externalSupabase } from "@/integrations/external/client";
import { safeError } from "./safe-errors";
import type { PriceEvent } from "./piece-cost-api";
export type NotificationEvent = PriceEvent & {
  material_name: string | null;
  piece_name?: string | null;
};
export type NotificationFeed = {
  company_id: string;
  user_id: string;
  cursor: number;
  latest_observed_id: number;
  unread_count: number;
  items: NotificationEvent[];
};
export function wireInteger(v: unknown, max = Number.MAX_SAFE_INTEGER): number {
  const n = typeof v === "string" && /^\d+$/.test(v) ? Number(v) : v;
  if (typeof n !== "number" || !Number.isSafeInteger(n) || n < 0 || n > max)
    throw new Error("تعذّر تأكيد بيانات الإشعارات");
  return n;
}
function record(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== "object" || Array.isArray(v))
    throw new Error("تعذّر تأكيد بيانات الإشعارات");
  return v as Record<string, unknown>;
}
export function parseNotificationFeed(
  v: unknown,
  company: string,
  user: string,
): NotificationFeed {
  const r = record(v);
  if (
    r["company_id"] !== company ||
    r["user_id"] !== user ||
    !Array.isArray(r["items"]) ||
    r["items"].length > 20
  )
    throw new Error("تعذّر تأكيد هوية الإشعارات");
  const cursor = wireInteger(r["cursor"]),
    latest = wireInteger(r["latest_observed_id"]),
    count = wireInteger(r["unread_count"]);
  const items = r["items"].map((v) => {
    const e = record(v),
      id = wireInteger(e["id"]),
      previous = wireInteger(e["previous_piastres"], 10_000_000_000),
      next = wireInteger(e["new_piastres"], 10_000_000_000);
    if (
      e["company_id"] !== company ||
      !id ||
      id > latest ||
      !["selling", "material", "reported_cost"].includes(String(e["kind"])) ||
      previous === next ||
      e["direction"] !== (next > previous ? "increase" : "decrease") ||
      typeof e["entity_key"] !== "string" ||
      typeof e["created_at"] !== "string" ||
      !Number.isFinite(Date.parse(e["created_at"])) ||
      (e["material_name"] !== null && typeof e["material_name"] !== "string")
    )
      throw new Error("تعذّر تأكيد إشعار السعر");
    if (
      e["kind"] !== "material" &&
      (!/^\d+$/.test(e["entity_key"]) ||
        Number(e["entity_key"]) < 1 ||
        Number(e["entity_key"]) > 2147483647)
    )
      throw new Error("رقم قطعة غير صالح");
    return {
      ...e,
      id,
      previous_piastres: previous,
      new_piastres: next,
    } as NotificationEvent;
  });
  if (
    cursor > latest ||
    items.some((e, i) => i > 0 && e["id"] >= (items[i - 1]?.id ?? 0)) ||
    count < items.filter((e) => e["id"] > cursor).length ||
    (latest <= cursor && count !== 0)
  )
    throw new Error("تعذّر تأكيد ترتيب الإشعارات");
  return {
    company_id: company,
    user_id: user,
    cursor,
    latest_observed_id: latest,
    unread_count: count,
    items,
  };
}
export async function listNotifications(
  company: string,
  user: string,
  signal?: AbortSignal,
) {
  let q = externalSupabase.rpc("list_price_notifications", {
    _company: company,
  });
  if (signal) q = q.abortSignal(signal);
  const { data, error } = await q;
  if (error) throw safeError(error);
  return parseNotificationFeed(data, company, user);
}
export async function markNotificationsRead(
  company: string,
  user: string,
  latest: number,
) {
  wireInteger(latest);
  const { data, error } = await externalSupabase.rpc(
    "mark_price_notifications_read",
    { _company: company, _latest_observed_id: String(latest) },
  );
  if (error) throw safeError(error);
  const r = record(data),
    cursor = wireInteger(r["cursor"]);
  if (r["company_id"] !== company || r["user_id"] !== user || cursor < latest)
    throw new Error("تعذّر تأكيد حالة القراءة");
  return cursor;
}
export function applyReadCursor(
  feed: NotificationFeed,
  cursor: number,
): NotificationFeed {
  // Counts can include older items outside the latest twenty. Only adjust when the
  // displayed snapshot was entirely acknowledged; retain later arrivals otherwise.
  if (cursor >= feed.latest_observed_id)
    return { ...feed, cursor: feed.latest_observed_id, unread_count: 0 };
  const next = Math.max(feed.cursor, cursor);
  const oldest = feed.items.at(-1)?.id;
  return {
    ...feed,
    cursor: next,
    unread_count:
      oldest !== undefined && next >= oldest
        ? feed.items.filter((e) => e.id > next).length
        : feed.unread_count,
  };
}
