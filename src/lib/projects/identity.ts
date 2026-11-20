import { useCallback, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { permissions, useSession } from "@/lib/session";
import { financeAccess, isAuthDenial, type FinanceToken } from "./finance-access";
export { isAuthDenial } from "./finance-access";

/** Identity tokens that received a structured authorization/identity denial. Async results for them never apply/download. */
export function blockIdentity(token: FinanceToken | null) { if (token?.access.isCurrent(token)) token.access.invalidate(); }

/** Finance identity token: async report/export results are dropped unless the same ready, non-denied company/user/effective role is still current. */
export function useFinanceIdentity() {
  const { status, user, current, effectiveRole } = useSession();
  const access = financeAccess(useQueryClient());
  // Isolated component tests can supply a session without a provider; production identity is provider-owned.
  if (!access.managed) access.setIdentity(status === "ready" && user && current && effectiveRole ? { company: current.company_id, user: user.id, role: effectiveRole, revision: current.membership_revision ?? "" } : null);
  useLayoutEffect(() => access.attach(), [access]);
  useSyncExternalStore(access.subscribe, access.snapshot, access.snapshot);
  const ready = status === "ready" && permissions(effectiveRole).seeFinance;
  const token = ready ? access.token() : null;
  const alive = useRef(false); useLayoutEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const isCurrent = useCallback((t: FinanceToken | null) => alive.current && access.isCurrent(t), [access]);
  return { token, isCurrent, access };
}

/**
 * Financial read gate: a structured denial hides cached data immediately, blocks the identity for pending exports and
 * triggers (bounded) session re-verification via SessionProvider; any other failure keeps the last good read visibly dated with fresh export disabled.
 */
export function useFinanceRead<T>(q: UseQueryResult<T, Error>, key: readonly unknown[]) {
  const { token, access } = useFinanceIdentity();
  const authorized = token !== null && access.allows(key);
  const denied = (q.isError && isAuthDenial(q.error)) || (q.data !== undefined && !authorized);
  const data = denied || !authorized ? undefined : q.data;
  return { denied, data, stale: !denied && q.isError && q.data !== undefined, updatedAt: q.dataUpdatedAt };
}
