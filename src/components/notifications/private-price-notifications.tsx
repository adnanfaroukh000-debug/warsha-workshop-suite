import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  listNotifications,
  markNotificationsRead,
  applyReadCursor,
  type NotificationFeed,
} from "@/lib/price-notifications";
import { notificationKey } from "@/lib/price-notification-key";
import { NotificationPanel } from "./notification-panel";
import { translate as tr, useLanguage } from "@/lib/language";

export function PrivatePriceNotifications({
  company,
  user,
  role,
}: {
  company: string;
  user: string;
  role: string;
}) {
  useLanguage();
  const key = notificationKey(company, user, role),
    client = useQueryClient();
  const q = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => listNotifications(company, user, signal),
    retry: false,
    refetchInterval: 30_000,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: "always",
  });
  const [pending, setPending] = useState(false),
    [message, setMessage] = useState("");
  const mounted = useRef(true),
    busy = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  async function mark(latest: number) {
    if (busy.current || q.isError || q.isFetching) return;
    busy.current = true;
    setPending(true);
    setMessage("");
    try {
      const cursor = await markNotificationsRead(company, user, latest);
      if (!mounted.current) return;
      // Cancel an in-flight pre-write read before updating the confirmed cursor.
      await client.cancelQueries({ queryKey: key });
      if (!mounted.current) return;
      client.setQueryData<NotificationFeed>(key, (old) =>
        old ? applyReadCursor(old, cursor) : old,
      );
      const result = await q.refetch();
      if (mounted.current)
        setMessage(
          result.isError
            ? tr(
                "تم حفظ القراءة، لكن تعذّر تحديث الإشعارات؛ أعد المحاولة دون تكرار الحفظ.",
              )
            : tr("تم تحديد الإشعارات المعروضة كمقروءة"),
        );
    } catch {
      if (mounted.current)
        setMessage(
          tr("تعذّر حفظ حالة القراءة؛ لم نؤكد أنها مقروءة. حاول مجددًا."),
        );
    } finally {
      busy.current = false;
      if (mounted.current) setPending(false);
    }
  }
  return (
    <NotificationPanel
      feed={q.data}
      loading={q.isPending}
      error={q.isError}
      message={message}
      pending={pending}
      refreshing={q.isFetching}
      retry={() => void q.refetch()}
      mark={(id) => void mark(id)}
    />
  );
}
