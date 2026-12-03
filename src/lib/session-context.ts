import { createContext, useContext } from "react";
import type { User } from "@supabase/supabase-js";
import type { AppRole, Membership } from "./warsha-types";
import { translate as tr } from "./language";

export type SessionStatus =
  | "loading"
  | "signed_out"
  | "needs_verification"
  | "no_membership"
  | "error"
  | "ready";

export type SessionState = {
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

export const SessionContext = createContext<SessionState | null>(null);

export function useSession(): SessionState {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside SessionProvider");
  return ctx;
}

/** Current company + effective role for business pages. Throws if the gate let us through without one. */
export function useCompany() {
  const { current, effectiveRole } = useSession();
  if (!current || !effectiveRole) throw new Error(tr("لا توجد شركة محددة"));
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
    seeProjects: is("owner", "accountant", "manager"),
    seeSales: is("owner", "accountant"),
    sell: is("owner", "accountant"),
    manageProducts: is("owner", "accountant"),
    receiveMaterials: is("owner", "accountant"),
    manageMaterialDefs: is("owner", "accountant", "warehouse"),
    issueMaterials: is("owner", "warehouse"),
    seeMovements: is("owner", "accountant", "warehouse"),
    manageWorkOrders: is("owner", "factory"),
    manageTeam: is("owner"),
    viewTeam: is("owner", "admin"),
    seeAudit: is("owner", "auditor"),
  };
}
