import { expect, it, vi } from "vitest";
import { verifyRecoverySession } from "./recovery";
import { externalSupabase } from "@/integrations/external/client";
vi.mock("@/integrations/external/client", () => ({
  externalSupabase: { auth: { getSession: vi.fn(), getUser: vi.fn() } },
}));
it("requires a verified matching recovery session user", async () => {
  vi.mocked(externalSupabase.auth.getSession).mockResolvedValue({
    data: { session: null },
    error: null,
  });
  expect(await verifyRecoverySession()).toBe(false);
  vi.mocked(externalSupabase.auth.getSession).mockResolvedValue({
    data: { session: { user: { id: "a" } } },
    error: null,
  } as never);
  vi.mocked(externalSupabase.auth.getUser).mockResolvedValue({
    data: { user: { id: "b" } },
    error: null,
  } as never);
  expect(await verifyRecoverySession()).toBe(false);
  vi.mocked(externalSupabase.auth.getUser).mockResolvedValue({
    data: { user: { id: "a" } },
    error: null,
  } as never);
  expect(await verifyRecoverySession()).toBe(true);
});
it("fails closed on rejected session initialization or verification", async () => {
  vi.mocked(externalSupabase.auth.getSession).mockRejectedValueOnce(
    new Error("network failure"),
  );
  expect(await verifyRecoverySession()).toBe(false);
  vi.mocked(externalSupabase.auth.getSession).mockResolvedValue({
    data: { session: { user: { id: "a" } } },
    error: null,
  } as never);
  vi.mocked(externalSupabase.auth.getUser).mockRejectedValueOnce(
    new Error("expired"),
  );
  expect(await verifyRecoverySession()).toBe(false);
});
