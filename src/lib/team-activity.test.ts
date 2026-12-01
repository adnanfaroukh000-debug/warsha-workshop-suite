import { describe, expect, it, vi } from "vitest";
import { approximatelyOnline, heartbeat, teamKey } from "./team-activity";
import { externalSupabase } from "@/integrations/external/client";
vi.mock("@/integrations/external/client", () => ({
  externalSupabase: { rpc: vi.fn(), auth: { getUser: vi.fn() }, from: vi.fn() },
}));
describe("presence bounds and tenant identities", () => {
  it("online includes exactly two minutes but not stale/future/absent values", () => {
    const observed = "2026-11-15T18:00:00Z";
    expect(approximatelyOnline("2026-11-15T17:58:00Z", observed)).toBe(true);
    expect(approximatelyOnline("2026-11-15T17:57:59Z", observed)).toBe(false);
    expect(approximatelyOnline("2026-11-15T18:00:01Z", observed)).toBe(false);
    expect(approximatelyOnline(null, observed)).toBe(false);
  });
  it("separates company, user and effective role", () => {
    expect(teamKey("c", "u", "owner")).not.toEqual(
      teamKey("other", "u", "owner"),
    );
    expect(teamKey("c", "u", "owner")).not.toEqual(
      teamKey("c", "other", "owner"),
    );
    expect(teamKey("c", "u", "owner")).not.toEqual(
      teamKey("c", "u", "warehouse"),
    );
  });
});
it("missing pending heartbeat uses verified self read only and ignores employee preview claims", async () => {
  vi.mocked(externalSupabase.rpc).mockResolvedValue({
    data: null,
    error: { code: "PGRST202" },
  } as never);
  vi.mocked(externalSupabase.auth.getUser).mockResolvedValue({
    data: { user: { id: "u" } },
    error: null,
  } as never);
  const maybeSingle = vi.fn().mockResolvedValue({
    data: {
      company_id: "c",
      user_id: "u",
      role: "factory",
      preview_role: "owner",
      active: true,
      updated_at: "revision",
    },
    error: null,
  });
  const eq = vi.fn();
  eq.mockReturnValue({ eq, maybeSingle });
  vi.mocked(externalSupabase.from).mockReturnValue({
    select: () => ({ eq }),
  } as never);
  expect(await heartbeat("c")).toEqual({
    company_id: "c",
    user_id: "u",
    role: "factory",
    effective_role: "factory",
    membership_revision: "revision",
    server_time: "",
  });
  expect(externalSupabase.rpc).toHaveBeenCalledTimes(1);
  expect(eq).toHaveBeenCalledWith("company_id", "c");
  expect(eq).toHaveBeenCalledWith("user_id", "u");
});
it("missing RPC fallback does not classify transient identity lookup as revocation", async () => {
  vi.mocked(externalSupabase.rpc).mockResolvedValue({
    data: null,
    error: { code: "PGRST202" },
  } as never);
  vi.mocked(externalSupabase.auth.getUser).mockResolvedValue({
    data: { user: null },
    error: { status: 503, message: "unavailable" },
  } as never);
  await expect(heartbeat("c")).rejects.not.toHaveProperty("code", "FORBIDDEN");
});
