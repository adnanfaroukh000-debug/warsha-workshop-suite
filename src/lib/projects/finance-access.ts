import type { Query, QueryClient } from "@tanstack/react-query";

const PROTECTED = new Set([
  "projects",
  "supplier-account",
  "price-list-prices",
  "piece-costing",
  "price-notifications",
  "owner-team",
  "piece-cost-report",
  "pdf-piece-catalog",
  "audit",
  "material-finance",
  "materials",
  "movement-costs",
  "movements",
  "product-finance",
  "products",
  "recipe-items",
  "sales",
  "work-order-costs",
  "work-orders",
]);
const USER_SCOPED = new Set(["price-notifications", "owner-team"]);
export const isAuthDenial = (e: unknown) => {
  const code = (e as { code?: string } | null)?.code;
  return code === "FORBIDDEN" || code === "NOT_AUTHENTICATED";
};
export function isProtectedKey(
  key: readonly unknown[],
  company: string,
  user: string,
  role?: string,
) {
  if (!PROTECTED.has(String(key[0])) || key[1] !== company) return false;
  return (
    !USER_SCOPED.has(String(key[0])) ||
    (key[2] === user && (role === undefined || key[3] === role))
  );
}
export type FinanceIdentity = {
  company: string;
  user: string;
  role: string;
  revision: string;
};
export const identityKey = (i: FinanceIdentity) =>
  JSON.stringify([i.company, i.user, i.role, i.revision]);
export type FinanceToken = {
  access: FinanceAccess;
  identity: string;
  generation: number;
};

/** One store per QueryClient/provider: denial invalidates actions synchronously, never revives an old token. */
export class FinanceAccess {
  identity: FinanceIdentity | null = null;
  managed = false;
  private generation = 0;
  private listeners = new Set<() => void>();
  private starts = new WeakMap<Query, number>();
  private authorized = new WeakMap<Query, number>();
  private rejected = false;
  private users = 0;
  private detach: (() => void) | undefined;
  onDenial:
    ((identity: FinanceIdentity, queryHash: string) => void) | undefined;
  onReadSuccess:
    ((identity: FinanceIdentity, queryHash: string) => void) | undefined;
  constructor(private client: QueryClient) {}
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };
  snapshot = () => this.generation;
  private emit() {
    for (const fn of this.listeners) fn();
  }
  setIdentity(next: FinanceIdentity | null) {
    if (
      this.identity &&
      next &&
      identityKey(this.identity) === identityKey(next)
    )
      return;
    if (!this.identity && !next) return;
    this.identity = next;
    this.invalidate(false);
  }
  invalidate(denied = true) {
    this.generation++;
    this.rejected = denied;
    this.emit();
  }
  token(): FinanceToken | null {
    return this.identity
      ? {
          access: this,
          identity: identityKey(this.identity),
          generation: this.generation,
        }
      : null;
  }
  isCurrent(t: FinanceToken | null) {
    return (
      !!t &&
      t.access === this &&
      t.generation === this.generation &&
      !!this.identity &&
      t.identity === identityKey(this.identity) &&
      !this.rejected
    );
  }
  allows(key: readonly unknown[]) {
    const q = this.client.getQueryCache().find({ queryKey: key, exact: true });
    return !!q && this.authorized.get(q) === this.generation;
  }
  attach() {
    this.users++;
    if (!this.detach)
      this.detach = this.client.getQueryCache().subscribe((e) => {
        const i = this.identity;
        if (
          !i ||
          e.type !== "updated" ||
          !isProtectedKey(e.query.queryKey, i.company, i.user, i.role)
        )
          return;
        if (e.action.type === "fetch") {
          this.starts.set(e.query, this.generation);
          return;
        }
        if (this.starts.get(e.query) !== this.generation) return;
        if (e.action.type === "success" && !e.action.manual) {
          this.starts.delete(e.query);
          this.authorized.set(e.query, this.generation);
          this.rejected = false;
          this.emit();
          this.onReadSuccess?.(i, e.query.queryHash);
        } else if (e.action.type === "error") {
          this.starts.delete(e.query);
          if (isAuthDenial(e.action.error)) {
            this.invalidate();
            this.onDenial?.(i, e.query.queryHash);
          }
        }
      });
    return () => {
      if (--this.users === 0) {
        this.detach?.();
        this.detach = undefined;
        this.invalidate();
      }
    };
  }
}
const stores = new WeakMap<QueryClient, FinanceAccess>();
export function financeAccess(client: QueryClient) {
  let store = stores.get(client);
  if (!store) {
    store = new FinanceAccess(client);
    stores.set(client, store);
  }
  return store;
}
