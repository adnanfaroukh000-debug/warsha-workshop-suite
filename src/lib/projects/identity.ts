import { useCallback, useRef } from "react";
import { permissions, useSession } from "@/lib/session";
/** Finance identity token: async report/export results are dropped unless the same ready company/user/effective role is still current. */
export function useFinanceIdentity() {
  const { status, user, current, effectiveRole } = useSession();
  const token = status === "ready" && user && current && permissions(effectiveRole).seeFinance ? `${current.company_id}:${user.id}:${effectiveRole}` : null;
  const ref = useRef(token); ref.current = token;
  const isCurrent = useCallback((t: string | null) => t !== null && ref.current === t, []);
  return { token, isCurrent };
}
