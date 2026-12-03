import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { SessionProvider, useSession } from "./session";
import { bootstrapSession } from "./warsha-api";
import type { BootstrapResult } from "./warsha-types";
import { heartbeat, teamKey } from "./team-activity";
import { projectsKey } from "./projects/api";
import { supplierKey } from "./supplier/api";
import { priceListKey } from "./price-list-prices";
import { notificationKey } from "./price-notification-key";
import type { QueryClient as QC } from "@tanstack/react-query";
const deny = (q: QC, key: readonly unknown[]) =>
  q
    .fetchQuery({
      queryKey: key,
      queryFn: async () => {
        throw Object.assign(new Error("x"), { code: "FORBIDDEN" });
      },
      retry: false,
    })
    .catch(() => {});
function Denied() {
  const s = useSession();
  return (
    <>
      <span>denied:{s.accessDenied ? "yes" : "no"}</span>
      <button onClick={() => void s.refresh()}>retry</button>
    </>
  );
}
const auth = vi.hoisted(() => ({
  callback: undefined as
    undefined | ((event: string, session: unknown) => void),
}));
vi.mock("@/integrations/external/client", () => ({
  externalSupabase: {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: { user: { id: "u" } } },
      })),
      onAuthStateChange: vi.fn((cb) => {
        auth.callback = cb;
        return { data: { subscription: { unsubscribe: vi.fn() } } };
      }),
      signOut: vi.fn(async () => ({ error: null })),
    },
  },
}));
vi.mock("./warsha-api", () => ({ bootstrapSession: vi.fn() }));
vi.mock("./team-activity", () => ({
  heartbeat: vi.fn(),
  teamKey: (c: string, u: string, r: string) => ["owner-team", c, u, r],
}));
function Probe() {
  const s = useSession();
  return (
    <div>
      {s.status}:{s.memberships.length}
    </div>
  );
}
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
it("discards stale bootstrap after logout and clears sensitive cache", async () => {
  let resolve: ((v: BootstrapResult) => void) | undefined;
  vi.mocked(bootstrapSession).mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const q = new QueryClient();
  q.setQueryData(["finance", "a"], { secret: 1 });
  render(
    <QueryClientProvider client={q}>
      <SessionProvider>
        <Probe />
      </SessionProvider>
    </QueryClientProvider>,
  );
  await waitFor(() => expect(bootstrapSession).toHaveBeenCalled());
  act(() => auth.callback?.("SIGNED_OUT", null));
  await screen.findByText("signed_out:0");
  await act(async () => {
    resolve?.({
      email_verified: true,
      email: null,
      memberships: [
        {
          company_id: "a",
          company_name: "A",
          is_demo: false,
          role: "owner",
          preview_role: null,
          effective_role: "owner",
        },
      ],
    });
  });
  expect(screen.getByText("signed_out:0")).toBeInTheDocument();
  expect(q.getQueryData(["finance", "a"])).toBeUndefined();
});
it("does not mislabel failed membership lookup as an uninvited account", async () => {
  vi.mocked(bootstrapSession).mockRejectedValueOnce(
    new Error("private backend detail"),
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SessionProvider>
        <Probe />
      </SessionProvider>
    </QueryClientProvider>,
  );
  expect(await screen.findByText("error:0")).toBeInTheDocument();
  expect(screen.queryByText("no_membership:0")).not.toBeInTheDocument();
});
const boot: BootstrapResult = {
  email_verified: true,
  email: "synthetic@fixture.invalid",
  memberships: [
    {
      company_id: "c",
      company_name: "C",
      is_demo: false,
      role: "owner",
      preview_role: null,
      effective_role: "owner",
      membership_revision: "v1",
    },
  ],
};
function Draft() {
  const s = useSession();
  return (
    <div>
      {s.status}:{s.effectiveRole}
      <input aria-label="draft" defaultValue="" />
    </div>
  );
}
function setupHeartbeat() {
  vi.mocked(heartbeat).mockClear();
  vi.mocked(bootstrapSession).mockResolvedValue(boot);
  vi.mocked(heartbeat).mockResolvedValue({
    company_id: "c",
    user_id: "u",
    role: "owner",
    effective_role: "owner",
    membership_revision: "v1",
    server_time: "2026-11-15T18:00:00Z",
  });
  vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  return new QueryClient();
}
it("unchanged successful foreground heartbeat retains drafts and cache without bootstrap refresh", async () => {
  const q = setupHeartbeat();
  const before = vi.mocked(bootstrapSession).mock.calls.length;
  render(
    <QueryClientProvider client={q}>
      <SessionProvider>
        <Draft />
      </SessionProvider>
    </QueryClientProvider>,
  );
  await screen.findByText("ready:owner");
  await waitFor(() => expect(heartbeat).toHaveBeenCalled());
  const input = screen.getByLabelText("draft") as HTMLInputElement;
  input.value = "keep me";
  q.setQueryData(["private"], 42);
  const later = Date.now() + 45_001;
  vi.spyOn(Date, "now").mockReturnValue(later);
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  expect(heartbeat).toHaveBeenCalledTimes(2);
  expect(input.value).toBe("keep me");
  expect(q.getQueryData(["private"])).toBe(42);
  expect(vi.mocked(bootstrapSession).mock.calls.length - before).toBe(1);
});
it("real role transition refreshes membership and clears old finance/drafts", async () => {
  const q = setupHeartbeat();
  render(
    <QueryClientProvider client={q}>
      <SessionProvider>
        <Draft />
      </SessionProvider>
    </QueryClientProvider>,
  );
  await screen.findByText("ready:owner");
  await waitFor(() => expect(heartbeat).toHaveBeenCalled());
  (screen.getByLabelText("draft") as HTMLInputElement).value = "private draft";
  q.setQueryData(["finance"], 42);
  vi.mocked(heartbeat).mockResolvedValue({
    company_id: "c",
    user_id: "u",
    role: "factory",
    effective_role: "factory",
    membership_revision: "v2",
    server_time: "",
  });
  vi.mocked(bootstrapSession).mockResolvedValue({
    ...boot,
    memberships: [
      {
        company_id: "c",
        company_name: "C",
        is_demo: false,
        preview_role: null,
        role: "factory",
        effective_role: "factory",
        membership_revision: "v2",
      },
    ],
  });
  const later = Date.now() + 45_001;
  vi.spyOn(Date, "now").mockReturnValue(later);
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  expect(screen.getByText("ready:factory")).toBeInTheDocument();
  expect(q.getQueryData(["finance"])).toBeUndefined();
  expect(screen.getByLabelText("draft")).toHaveValue("");
});
it("hidden tab does not heartbeat and foreground failure closes private state", async () => {
  const q = setupHeartbeat();
  vi.mocked(heartbeat).mockClear();
  const visibility = vi
    .spyOn(document, "visibilityState", "get")
    .mockReturnValue("hidden");
  render(
    <QueryClientProvider client={q}>
      <SessionProvider>
        <Draft />
      </SessionProvider>
    </QueryClientProvider>,
  );
  await screen.findByText("ready:owner");
  expect(heartbeat).not.toHaveBeenCalled();
  q.setQueryData(["finance"], 42);
  vi.mocked(heartbeat).mockRejectedValue(
    Object.assign(new Error("Forbidden"), { code: "FORBIDDEN" }),
  );
  visibility.mockReturnValue("visible");
  await act(async () => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(screen.getByText("error:")).toBeInTheDocument();
  expect(q.getQueryData(["finance"])).toBeUndefined();
});
it("late heartbeat after sign-out cannot restore identity", async () => {
  const q = setupHeartbeat();
  let resolve:
    ((value: Awaited<ReturnType<typeof heartbeat>>) => void) | undefined;
  vi.mocked(heartbeat).mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  render(
    <QueryClientProvider client={q}>
      <SessionProvider>
        <Draft />
      </SessionProvider>
    </QueryClientProvider>,
  );
  await screen.findByText("ready:owner");
  act(() => auth.callback?.("SIGNED_OUT", null));
  await screen.findByText("signed_out:");
  await act(async () => {
    resolve?.({
      company_id: "c",
      user_id: "u",
      role: "owner",
      effective_role: "owner",
      membership_revision: "v2",
      server_time: "",
    });
  });
  expect(screen.getByText("signed_out:")).toBeInTheDocument();
});
function VerificationDraft() {
  const s = useSession();
  return (
    <>
      <Draft />
      <span>{s.verificationStatus}</span>
    </>
  );
}
it("transient failure preserves drafts/cache and retries visibly without bootstrap on unchanged recovery", async () => {
  const q = setupHeartbeat();
  vi.mocked(heartbeat).mockRejectedValueOnce(new Error("network unavailable"));
  const before = vi.mocked(bootstrapSession).mock.calls.length;
  render(
    <QueryClientProvider client={q}>
      <SessionProvider>
        <VerificationDraft />
      </SessionProvider>
    </QueryClientProvider>,
  );
  await screen.findByText("retrying");
  const input = screen.getByLabelText("draft") as HTMLInputElement;
  input.value = "unsaved";
  q.setQueryData(["finance"], 42);
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  expect(heartbeat).toHaveBeenCalledTimes(1);
  vi.spyOn(Date, "now").mockReturnValue(Date.now() + 45_001);
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
  });
  expect(screen.getByText("verified")).toBeInTheDocument();
  expect(input.value).toBe("unsaved");
  expect(q.getQueryData(["finance"])).toBe(42);
  expect(vi.mocked(bootstrapSession).mock.calls.length - before).toBe(1);
});
it.each(["NOT_AUTHENTICATED", "IDENTITY_MISMATCH"])(
  "structured %s clears private state",
  async (code) => {
    const q = setupHeartbeat();
    vi.mocked(heartbeat).mockRejectedValue(
      Object.assign(new Error("denied"), { code }),
    );
    render(
      <QueryClientProvider client={q}>
        <SessionProvider>
          <Draft />
        </SessionProvider>
      </QueryClientProvider>,
    );
    await screen.findByText("error:");
    expect(screen.getByLabelText("draft")).toHaveValue("");
  },
);
it("a current-company protected FORBIDDEN read re-verifies once and clears cached finance data", async () => {
  const q = setupHeartbeat();
  render(
    <QueryClientProvider client={q}>
      <SessionProvider>
        <Draft />
      </SessionProvider>
    </QueryClientProvider>,
  );
  await screen.findByText("ready:owner");
  const before = vi.mocked(bootstrapSession).mock.calls.length;
  q.setQueryData(projectsKey("c", "report", "p1"), { total: 7 });
  await act(async () => {
    await deny(q, projectsKey("c", "view", "p1"));
  });
  await waitFor(() =>
    expect(vi.mocked(bootstrapSession).mock.calls.length).toBe(before + 1),
  );
  expect(q.getQueryData(projectsKey("c", "report", "p1"))).toBeUndefined();
});
it("a transient read failure does not re-verify the session", async () => {
  const q = setupHeartbeat();
  render(
    <QueryClientProvider client={q}>
      <SessionProvider>
        <Draft />
      </SessionProvider>
    </QueryClientProvider>,
  );
  await screen.findByText("ready:owner");
  const before = vi.mocked(bootstrapSession).mock.calls.length;
  await act(async () => {
    await q
      .fetchQuery({
        queryKey: ["net"],
        queryFn: async () => {
          throw new Error("offline");
        },
        retry: false,
      })
      .catch(() => {});
  });
  expect(vi.mocked(bootstrapSession).mock.calls.length).toBe(before);
});
it("persistent denial with unchanged bootstrap re-checks once, then shows explicit retry instead of looping", async () => {
  const q = setupHeartbeat();
  render(
    <QueryClientProvider client={q}>
      <SessionProvider>
        <Draft />
        <Denied />
      </SessionProvider>
    </QueryClientProvider>,
  );
  await screen.findByText("ready:owner");
  const before = vi.mocked(bootstrapSession).mock.calls.length;
  await act(async () => {
    await deny(q, supplierKey("c", "head"));
  });
  await waitFor(() =>
    expect(vi.mocked(bootstrapSession).mock.calls.length).toBe(before + 1),
  );
  await screen.findByText("ready:owner");
  for (let n = 0; n < 3; n++) {
    await act(async () => {
      await deny(q, supplierKey("c", "head"));
    });
    await screen.findByText("ready:owner");
  }
  expect(vi.mocked(bootstrapSession).mock.calls.length).toBe(before + 1);
  expect(screen.getByText("denied:yes")).toBeInTheDocument();
  // Explicit user retry resets the budget: exactly one more bootstrap.
  await act(async () => {
    screen.getByRole("button", { name: "retry" }).click();
  });
  await screen.findByText("ready:owner");
  expect(vi.mocked(bootstrapSession).mock.calls.length).toBe(before + 2);
  expect(screen.getByText("denied:no")).toBeInTheDocument();
});
it.each(["piece-cost-report", "pdf-piece-catalog"])(
  "%s denial is registered even on the first ready render",
  async (namespace) => {
    const q = setupHeartbeat();
    render(
      <QueryClientProvider client={q}>
        <SessionProvider>
          <Draft />
        </SessionProvider>
      </QueryClientProvider>,
    );
    await screen.findByText("ready:owner");
    const before = vi.mocked(bootstrapSession).mock.calls.length;
    await act(async () => {
      await deny(q, [namespace, "c", 3]);
    });
    await waitFor(() =>
      expect(vi.mocked(bootstrapSession).mock.calls.length).toBe(before + 1),
    );
  },
);
it("clears the retry banner only after fresh successful reads of all persistently denied queries", async () => {
  const q = setupHeartbeat();
  const report = ["piece-cost-report", "c", 3];
  const ledger = supplierKey("c", "head");
  render(
    <QueryClientProvider client={q}>
      <SessionProvider>
        <Draft />
        <Denied />
      </SessionProvider>
    </QueryClientProvider>,
  );
  await screen.findByText("ready:owner");
  const before = vi.mocked(bootstrapSession).mock.calls.length;
  await act(async () => {
    await deny(q, report);
  });
  await screen.findByText("ready:owner");
  await act(async () => {
    await deny(q, report);
    await deny(q, ledger);
  });
  expect(screen.getByText("denied:yes")).toBeInTheDocument();

  await act(async () => {
    q.setQueryData(report, 12550);
    await q.fetchQuery({
      queryKey: ["piece-cost-report", "c", 4],
      queryFn: async () => 999,
    });
  });
  expect(screen.getByText("denied:yes")).toBeInTheDocument();
  await act(async () => {
    await q.fetchQuery({
      queryKey: report,
      queryFn: async () => 21001,
      staleTime: 0,
    });
  });
  expect(screen.getByText("denied:yes")).toBeInTheDocument();
  await act(async () => {
    await q.fetchQuery({ queryKey: ledger, queryFn: async () => 42 });
  });
  expect(screen.getByText("denied:no")).toBeInTheDocument();
  expect(vi.mocked(bootstrapSession)).toHaveBeenCalledTimes(before + 1);
});
it("unregistered, other-company and other-user denials are ignored and keep drafts", async () => {
  const q = setupHeartbeat();
  render(
    <QueryClientProvider client={q}>
      <SessionProvider>
        <Draft />
      </SessionProvider>
    </QueryClientProvider>,
  );
  await screen.findByText("ready:owner");
  const before = vi.mocked(bootstrapSession).mock.calls.length;
  fireEvent.change(screen.getByLabelText("draft"), {
    target: { value: "keep" },
  });
  await act(async () => {
    await deny(q, ["unrelated", "c"]);
    await deny(q, projectsKey("old-company", "list"));
    await deny(q, notificationKey("c", "other-user", "owner"));
    await deny(q, teamKey("c", "other-user", "owner"));
  });
  expect(vi.mocked(bootstrapSession).mock.calls.length).toBe(before);
  expect(screen.getByLabelText("draft")).toHaveValue("keep");
});
it("a late denial from a fetch started before the current identity is ignored", async () => {
  const q = setupHeartbeat();
  let reject!: (e: unknown) => void;
  render(
    <QueryClientProvider client={q}>
      <SessionProvider>
        <Draft />
      </SessionProvider>
    </QueryClientProvider>,
  );
  const pending = q
    .fetchQuery({
      queryKey: projectsKey("c", "list"),
      queryFn: () =>
        new Promise((_, r) => {
          reject = r;
        }),
      retry: false,
    })
    .catch(() => {});
  await screen.findByText("ready:owner");
  const before = vi.mocked(bootstrapSession).mock.calls.length;
  await act(async () => {
    reject(Object.assign(new Error("x"), { code: "FORBIDDEN" }));
    await pending;
  });
  expect(vi.mocked(bootstrapSession).mock.calls.length).toBe(before);
});
it("a genuine membership revision change gives a fresh automatic re-check", async () => {
  const q = setupHeartbeat();
  render(
    <QueryClientProvider client={q}>
      <SessionProvider>
        <Draft />
      </SessionProvider>
    </QueryClientProvider>,
  );
  await screen.findByText("ready:owner");
  const before = vi.mocked(bootstrapSession).mock.calls.length;
  vi.mocked(bootstrapSession).mockResolvedValue({
    ...boot,
    memberships: [{ ...boot.memberships[0]!, membership_revision: "v2" }],
  });
  vi.mocked(heartbeat).mockResolvedValue({
    company_id: "c",
    user_id: "u",
    role: "owner",
    effective_role: "owner",
    membership_revision: "v2",
    server_time: "2026-11-15T18:00:00Z",
  });
  await act(async () => {
    await deny(q, priceListKey("c"));
  });
  await waitFor(() =>
    expect(vi.mocked(bootstrapSession).mock.calls.length).toBe(before + 1),
  );
  await screen.findByText("ready:owner");
  await act(async () => {
    await deny(q, priceListKey("c"));
  });
  await waitFor(() =>
    expect(vi.mocked(bootstrapSession).mock.calls.length).toBe(before + 2),
  );
});
