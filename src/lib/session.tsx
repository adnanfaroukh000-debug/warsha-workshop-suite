/**
 * Session context for ورشة: external-backend auth session + company membership
 * bootstrap. Business pages read the current company and effective role from
 * here; the database re-checks every permission server-side.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { User } from "@supabase/supabase-js";

import { externalSupabase } from "@/integrations/external/client";
import { bootstrapSession } from "@/lib/warsha-api";
import type { AppRole, Membership } from "@/lib/warsha-types";

export type SessionStatus = "loading" | "signed_out" | "needs_verification" | "no_membership" | "ready";

type SessionState = {
  status: SessionStatus;
  user: User | null;
  email: string | null;
  memberships: Membership[];
  current: Membership | null;
  effectiveRole: AppRole | null;
  isRealOwner: boolean;
  selectCompany: (companyId: string) => void;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
};

const SessionContext = createContext<SessionState | null>(null);

const COMPANY_KEY = "warsha-current-company";

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<SessionStatus>("loading");
  const [email, setEmail] = useState<string | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [companyId, setCompanyId] = useState<string | null>(() => {
    try {
      return localStorage.getItem(COMPANY_KEY);
    } catch {
      return null;
    }
  });

  const load = useCallback(async (u: User | null) => {
    if (!u) {
      setUser(null);
      setEmail(null);
      setMemberships([]);
      setStatus("signed_out");
      return;
    }
    setUser(u);
    try {
      const boot = await bootstrapSession();
      setEmail(boot.email ?? u.email ?? null);
      if (!boot.email_verified) {
        setMemberships([]);
        setStatus("needs_verification");
        return;
      }
      setMemberships(boot.memberships);
      setStatus(boot.memberships.length === 0 ? "no_membership" : "ready");
    } catch (err) {
      console.error("bootstrap_session failed", err);
      setMemberships([]);
      setStatus("no_membership");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    externalSupabase.auth.getSession().then(({ data }) => {
      if (!cancelled) void load(data.session?.user ?? null);
    });
    const {
      data: { subscription },
    } = externalSupabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") {
        void load(session?.user ?? null);
      }
    });
    return () => {
      cancelled = true;
      subscription.unsubscribe();
    };
  }, [load]);

  const current = useMemo(() => {
    if (memberships.length === 0) return null;
    const saved = memberships.find((m) => m.company_id === companyId);
    return saved ?? memberships.find((m) => !m.is_demo) ?? memberships[0] ?? null;
  }, [memberships, companyId]);

  const selectCompany = useCallback((id: string) => {
    setCompanyId(id);
    try {
      localStorage.setItem(COMPANY_KEY, id);
    } catch {
      /* private mode */
    }
  }, []);

  const refresh = useCallback(async () => {
    const { data } = await externalSupabase.auth.getSession();
    await load(data.session?.user ?? null);
  }, [load]);

  const signOut = useCallback(async () => {
    await externalSupabase.auth.signOut();
  }, []);

  const value: SessionState = {
    status,
    user,
    email,
    memberships,
    current,
    effectiveRole: current?.effective_role ?? null,
    isRealOwner: current?.role === "owner",
    selectCompany,
    refresh,
    signOut,
  };

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionState {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside SessionProvider");
  return ctx;
}

/** Current company + effective role for business pages. Throws if the gate let us through without one. */
export function useCompany() {
  const { current, effectiveRole } = useSession();
  if (!current || !effectiveRole) throw new Error("لا توجد شركة محددة");
  return {
    companyId: current.company_id,
    role: effectiveRole,
    isDemo: current.is_demo,
    companyName: current.company_name,
    membership: current,
  };
}

/** Client-side UI gating only — the database enforces every rule again. */
export function permissions(role: AppRole | null) {
  const is = (...roles: AppRole[]) => role !== null && roles.includes(role);
  return {
    seeFinance: is("owner", "accountant"),
    seeSales: is("owner", "accountant"),
    sell: is("owner", "accountant"),
    manageProducts: is("owner", "accountant"),
    receiveMaterials: is("owner", "accountant"),
    manageMaterialDefs: is("owner", "accountant", "warehouse"),
    issueMaterials: is("owner", "warehouse"),
    seeMovements: is("owner", "accountant", "warehouse"),
    manageWorkOrders: is("owner", "factory"),
    manageTeam: is("owner"),
    seeAudit: is("owner"),
  };
}
