import { lazy, Suspense } from "react";
import { useSession } from "@/lib/session";
const PrivateBell = lazy(() =>
  import("./private-price-notifications").then((m) => ({
    default: m.PrivatePriceNotifications,
  })),
);
export function NotificationGate() {
  const { status, current, user, effectiveRole } = useSession();
  if (
    status !== "ready" ||
    !current ||
    !user ||
    !["owner", "accountant"].includes(effectiveRole ?? "")
  )
    return null;
  return (
    <Suspense fallback={null}>
      <PrivateBell
        key={`${current.company_id}:${user.id}:${effectiveRole}`}
        company={current.company_id}
        user={user.id}
        role={effectiveRole ?? ""}
      />
    </Suspense>
  );
}
