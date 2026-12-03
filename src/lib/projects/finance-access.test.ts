import { QueryClient } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { financeAccess } from "./finance-access";
const identity = { company: "c", user: "u", role: "owner", revision: "v1" };
it("synchronous query denial invalidates an export before any React effect or render", async () => {
  const q = new QueryClient();
  const access = financeAccess(q);
  const off = access.attach();
  access.setIdentity(identity);
  const old = access.token();
  await q
    .fetchQuery({
      queryKey: ["piece-cost-report", "c", 1],
      retry: false,
      queryFn: async () => {
        throw Object.assign(new Error("denied"), { code: "FORBIDDEN" });
      },
    })
    .catch(() => {});
  expect(access.isCurrent(old)).toBe(false);
  q.setQueryData(["piece-cost-report", "c", 1], { money: 42 });
  expect(access.allows(["piece-cost-report", "c", 1])).toBe(false);
  await q.fetchQuery({
    queryKey: ["piece-cost-report", "c", 1],
    staleTime: 0,
    queryFn: async () => ({ money: 7 }),
  });
  expect(access.allows(["piece-cost-report", "c", 1])).toBe(true);
  expect(access.isCurrent(old)).toBe(false);
  expect(access.isCurrent(access.token())).toBe(true);
  off();
});
it("late old-tenant successes, wrong role and unregistered denials cannot authorize or invalidate current work", async () => {
  const q = new QueryClient();
  const access = financeAccess(q);
  const off = access.attach();
  access.setIdentity(identity);
  let finish: (() => void) | undefined;
  const oldRead = q.fetchQuery({
    queryKey: ["piece-cost-report", "c", 1],
    queryFn: () =>
      new Promise<number>((r) => {
        finish = () => r(42);
      }),
  });
  access.setIdentity({ ...identity, company: "d" });
  const current = access.token();
  finish?.();
  await oldRead;
  expect(access.allows(["piece-cost-report", "c", 1])).toBe(false);
  for (const key of [
    ["unrelated", "d"],
    ["owner-team", "d", "u", "accountant"],
    ["projects", "c", "list"],
  ]) {
    await q
      .fetchQuery({
        queryKey: key,
        retry: false,
        queryFn: async () => {
          throw Object.assign(new Error("denied"), { code: "FORBIDDEN" });
        },
      })
      .catch(() => {});
  }
  expect(access.isCurrent(current)).toBe(true);
  access.setIdentity(null);
  expect(access.isCurrent(current)).toBe(false);
  off();
});
it("same-identity recheck discards late reads and recovery authorizes only the freshly fetched data", async () => {
  const q = new QueryClient();
  const access = financeAccess(q);
  const off = access.attach();
  access.setIdentity(identity);
  await q.fetchQuery({
    queryKey: ["piece-cost-report", "c", 2],
    queryFn: async () => 12550,
  });
  let finish: (() => void) | undefined;
  const pending = q.fetchQuery({
    queryKey: ["piece-cost-report", "c", 1],
    queryFn: () =>
      new Promise<number>((r) => {
        finish = () => r(21001);
      }),
  });
  const old = access.token();
  access.invalidate();
  access.setIdentity(null);
  access.setIdentity(identity);
  finish?.();
  await pending;
  expect(access.allows(["piece-cost-report", "c", 1])).toBe(false);
  expect(access.allows(["piece-cost-report", "c", 2])).toBe(false);
  await q.fetchQuery({
    queryKey: ["piece-cost-report", "c", 1],
    staleTime: 0,
    queryFn: async () => 21001,
  });
  expect(access.allows(["piece-cost-report", "c", 1])).toBe(true);
  expect(access.allows(["piece-cost-report", "c", 2])).toBe(false);
  expect(access.isCurrent(old)).toBe(false);
  off();
  expect(access.isCurrent(access.token())).toBe(false);
  const other = financeAccess(new QueryClient());
  expect(other.isCurrent(access.token())).toBe(false);
});
