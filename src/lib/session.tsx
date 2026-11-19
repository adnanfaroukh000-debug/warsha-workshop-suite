/**
 * Session context for ورشة: external-backend auth session + company membership
 * bootstrap. Business pages read the current company and effective role from
 * here; the database re-checks every permission server-side.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { User } from "@supabase/supabase-js";

import { externalSupabase } from "@/integrations/external/client";
import { bootstrapSession } from "@/lib/warsha-api";
import type { AppRole, Membership } from "@/lib/warsha-types";
import { heartbeat } from "@/lib/team-activity";

/** Registered protected query namespaces: [namespace, company, (user, role)?...]. */
const PROTECTED_NAMESPACES = new Set(["projects", "supplier-account", "price-list-prices", "piece-costing", "price-notifications", "owner-team", "piece-cost-report", "pdf-piece-catalog",
  // Older company-scoped business pages (finance and quantities).
  "audit", "material-finance", "materials", "movement-costs", "movements", "product-finance", "products", "recipe-items", "sales", "work-order-costs", "work-orders"]);
const USER_SCOPED = new Set(["price-notifications", "owner-team"]);
export function isProtectedKey(key: readonly unknown[], company: string, user: string): boolean {
  if (!PROTECTED_NAMESPACES.has(String(key[0])) || key[1] !== company) return false;
  return !(USER_SCOPED.has(String(key[0])) && key.length > 2 && key[2] !== user);
}

export type SessionStatus = "loading" | "signed_out" | "needs_verification" | "no_membership" | "error" | "ready";

type SessionState = {
  status: SessionStatus;
  verificationStatus?: "checking" | "verified" | "retrying";
  user: User | null;
  email: string | null;
  memberships: Membership[];
  current: Membership | null;
  effectiveRole: AppRole | null;
  isRealOwner: boolean;
  selectCompany: (companyId: string) => void;
  refresh: () => Promise<void>;
  /** Current identity still denied a protected read after its one automatic re-check. */
  accessDenied?: boolean;
  refreshCompanyName: () => Promise<void>;
  signOut: () => Promise<void>;
};

const SessionContext = createContext<SessionState | null>(null);

const COMPANY_KEY = "warsha-current-company";

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<SessionStatus>("loading");
  const [verificationStatus, setVerificationStatus] = useState<"checking" | "verified" | "retrying">("checking");
  const [email, setEmail] = useState<string | null>(null);
  const [memberships, setMemberships] = useState<Membership[]>([]);
  const [companyId, setCompanyId] = useState<string | null>(null);
  const client = useQueryClient();
  const generation = useRef(0);
  const [epoch, setEpoch] = useState(0);
  const clear = useCallback(() => {
    generation.current += 1;
    void client.cancelQueries(); client.clear();
    setVerificationStatus("checking");
    setEpoch((n) => n + 1);
  }, [client]);

  const load = useCallback(async (u: User | null) => {
    clear();
    const ticket = generation.current;
    setMemberships([]); setStatus("loading");
    if (!u) {
      setUser(null);
      setEmail(null);
      setMemberships([]);
      setCompanyId(null);
      try { localStorage.removeItem(COMPANY_KEY); } catch { /* private mode */ }
      setStatus("signed_out");
      return;
    }
    setUser(u);
    try {
      const boot = await bootstrapSession();
      if (generation.current !== ticket) return;
      setEmail(boot.email ?? u.email ?? null);
      if (!boot.email_verified) {
        setMemberships([]);
        setStatus("needs_verification");
        return;
      }
      setMemberships(boot.memberships);
      setStatus(boot.memberships.length === 0 ? "no_membership" : "ready");
    } catch {
      if (generation.current !== ticket) return;
      setMemberships([]);
      setStatus("error");
    }
  }, [clear]);

  useEffect(() => {
    let cancelled = false;
    try { setCompanyId(localStorage.getItem(COMPANY_KEY)); } catch { /* private mode */ }
    const initialTicket = generation.current;
    externalSupabase.auth.getSession().then(({ data }) => {
      if (!cancelled && generation.current === initialTicket) void load(data.session?.user ?? null);
    }).catch(() => {
      if (!cancelled && generation.current === initialTicket) { clear(); setStatus("error"); }
    });
    const {
      data: { subscription },
    } = externalSupabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT" || event === "USER_UPDATED") {
        clear();
        setMemberships([]); setStatus("loading");
        // Leave the auth callback before calling another auth-backed API.
        const eventTicket = generation.current;
        setTimeout(() => { if (!cancelled && generation.current === eventTicket) void load(session?.user ?? null); }, 0);
      }
    });
    return () => {
      cancelled = true; generation.current += 1;
      subscription.unsubscribe();
    };
  }, [load, clear]);

  const current = useMemo(() => {
    if (memberships.length === 0) return null;
    const saved = memberships.find((m) => m.company_id === companyId);
    return saved ?? memberships.find((m) => !m.is_demo) ?? memberships[0] ?? null;
  }, [memberships, companyId]);

  const selectCompany = useCallback((id: string) => {
    if (!memberships.some((m) => m.company_id === id)) return;
    clear(); setCompanyId(id);
    try {
      localStorage.setItem(COMPANY_KEY, id);
    } catch {
      /* private mode */
    }
  }, [clear, memberships]);

  const refresh = useCallback(async () => {
    clear(); setMemberships([]); setStatus("loading");
    const ticket = generation.current;
    try {
      const { data } = await externalSupabase.auth.getSession();
      if (generation.current !== ticket) return;
      await load(data.session?.user ?? null);
    } catch {
      if (generation.current === ticket) setStatus("error");
    }
  }, [load, clear]);

  const signOut = useCallback(async () => {
    clear(); setMemberships([]); setUser(null); setStatus("signed_out");
    const { error } = await externalSupabase.auth.signOut();
    if (error) throw new Error("تعذّر تسجيل الخروج؛ حاول مجددًا");
  }, [clear]);

  const refreshCompanyName = useCallback(async () => {
    if (!current || !user) return;
    const ticket = generation.current, company = current.company_id;
    const { data, error } = await externalSupabase.from("companies").select("name").eq("id", company).single();
    if (generation.current !== ticket) return;
    if (error || !data || typeof data.name !== "string") throw new Error("تعذّر تحديث اسم الشركة");
    setMemberships(rows => rows.map(row => row.company_id === company ? { ...row, company_name: data.name } : row));
  }, [current, user]);

  useEffect(() => {
    if (status !== "ready" || !current || !user) return;
    const ticket = generation.current, company = current.company_id, uid = user.id;
    let stopped = false, inFlight = false, lastStarted = -Infinity;
    let revision = current.membership_revision;
    async function check() {
      if (document.visibilityState !== "visible" || stopped || inFlight || Date.now() - lastStarted < 45_000) return;
      lastStarted = Date.now(); inFlight = true;
      try {
        const result = await heartbeat(company);
        if (stopped || generation.current !== ticket) return;
        if (result.user_id !== uid || result.company_id !== company) throw Object.assign(new Error("Identity mismatch"), { code: "IDENTITY_MISMATCH" });
        if (result.role !== current?.role || result.effective_role !== current?.effective_role || (revision !== undefined && result.membership_revision !== revision)) {
          await refresh(); // Only a real permission/revision transition clears drafts.
        } else { revision = result.membership_revision; setVerificationStatus("verified"); }
      } catch (error) {
        if (!stopped && generation.current === ticket) {
          const code = error && typeof error === "object" && "code" in error ? error.code : null;
          if (["FORBIDDEN", "NOT_AUTHENTICATED", "IDENTITY_MISMATCH"].includes(String(code))) {
            clear(); setMemberships([]); setStatus("error");
          } else setVerificationStatus("retrying"); // Preserve drafts; next visible 45s check retries.
        }
      } finally { inFlight = false; }
    }
    const timer = window.setInterval(() => void check(), 45_000);
    const foreground = () => void check();
    document.addEventListener("visibilitychange", foreground);
    window.addEventListener("focus", foreground);
    void check();
    return () => { stopped = true; window.clearInterval(timer); document.removeEventListener("visibilitychange", foreground); window.removeEventListener("focus", foreground); };
  }, [status, current, user, refresh, clear]);

  // A protected read (registered financial/team namespace, CURRENT company and user) that the server denies with a
  // structured authorization/identity error re-verifies once immediately instead of waiting for the 45s heartbeat.
  // Budget: one automatic re-check per stable identity (user|company|effective role|membership revision) across
  // loading/ready cycles. If bootstrap returns the same membership and the read is still denied, the protected
  // screens stay hidden and `accessDenied` offers an explicit retry — no automatic clear/remount loop.
  // Only errors from fetches STARTED in the current ready identity count; late errors from old tenants/generations,
  // unregistered queries and transient failures are ignored and never clear drafts.
  const recheckUsed = useRef(new Set<string>());
  const [deniedIdentity, setDeniedIdentity] = useState<string | null>(null);
  const identity = status === "ready" && current && user ? `${user.id}|${current.company_id}|${current.effective_role}|${current.membership_revision ?? ""}` : null;
  useEffect(() => {
    if (!identity || !current || !user) return;
    const company = current.company_id, uid = user.id;
    const started = new WeakSet<object>(); let active = true;
    const unsubscribe = client.getQueryCache().subscribe((e) => {
      if (!active || e.type !== "updated") return;
      const key = e.query.queryKey;
      if (!isProtectedKey(key, company, uid)) return;
      if (e.action.type === "fetch") { started.add(e.query); return; }
      if (e.action.type !== "error" || !started.has(e.query)) return;
      started.delete(e.query);
      const code = (e.action.error as { code?: string } | null)?.code;
      if (code !== "FORBIDDEN" && code !== "NOT_AUTHENTICATED") return;
      if (recheckUsed.current.has(identity)) { setDeniedIdentity(identity); return; }
      recheckUsed.current.add(identity); active = false; void refresh();
    });
    return () => { active = false; unsubscribe(); };
  }, [identity, current, user, client, refresh]);

  /** Explicit user retry: resets the automatic budget for the current identity, then re-verifies. */
  const explicitRefresh = useCallback(async () => {
    recheckUsed.current.clear(); setDeniedIdentity(null);
    await refresh();
  }, [refresh]);

  const value: SessionState = {
    status,
    verificationStatus,
    user,
    email,
    memberships,
    current,
    effectiveRole: current?.effective_role ?? null,
    isRealOwner: current?.role === "owner",
    selectCompany,
    refresh: explicitRefresh,
    accessDenied: identity !== null && deniedIdentity === identity,
    refreshCompanyName,
    signOut,
  };

  return <SessionContext.Provider value={value}><SessionDraftBoundary key={epoch}>{children}</SessionDraftBoundary></SessionContext.Provider>;
}

function SessionDraftBoundary({ children }: { children: ReactNode }) { return children; }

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
