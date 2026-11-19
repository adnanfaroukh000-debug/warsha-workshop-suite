import { useCallback, useEffect, useRef } from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import { permissions, useSession } from "@/lib/session";

/** Identity tokens that received a structured authorization/identity denial. Async results for them never apply/download. */
const blocked = new Set<string>();
export function blockIdentity(token: string | null) { if (token) blocked.add(token); }
export function isIdentityBlocked(token: string | null) { return token !== null && blocked.has(token); }
export const isAuthDenial = (e: unknown) => { const c = (e as { code?: string } | null)?.code; return c === "FORBIDDEN" || c === "NOT_AUTHENTICATED"; };

/** Finance identity token: async report/export results are dropped unless the same ready, non-denied company/user/effective role is still current. */
export function useFinanceIdentity() {
  const { status, user, current, effectiveRole } = useSession();
  const token = status === "ready" && user && current && permissions(effectiveRole).seeFinance ? `${current.company_id}:${user.id}:${effectiveRole}` : null;
  const ref = useRef(token); ref.current = token;
  const isCurrent = useCallback((t: string | null) => t !== null && ref.current === t && !blocked.has(t), []);
  return { token, isCurrent };
}

/**
 * Financial read gate: a structured denial hides cached data immediately, blocks the identity for pending exports and
 * starts session re-verification; any other failure keeps the last good read visibly dated with fresh export disabled.
 */
export function useFinanceRead<T>(q: UseQueryResult<T, Error>) {
  const { token } = useFinanceIdentity(); const session = useSession();
  const denied = q.isError && isAuthDenial(q.error);
  const refreshRef = useRef(session.refresh); refreshRef.current = session.refresh;
  useEffect(() => { if (denied) { blockIdentity(token); void refreshRef.current(); } }, [denied, token]);
  const data = denied || isIdentityBlocked(token) ? undefined : q.data;
  return { denied, data, stale: !denied && q.isError && q.data !== undefined, updatedAt: q.dataUpdatedAt };
}
