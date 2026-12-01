import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotificationGate } from "./notification-gate";
import { useSession } from "@/lib/session";
vi.mock("@/lib/session", () => ({ useSession: vi.fn() }));
const mount = vi.fn();
vi.mock("./private-price-notifications", () => ({
  PrivatePriceNotifications: (props: unknown) => {
    mount(props);
    return <p>private bell</p>;
  },
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
function session(status: string, role: string) {
  vi.mocked(useSession).mockReturnValue({
    status,
    user: { id: "u" },
    current: { company_id: "c", role: "owner" },
    effectiveRole: role,
  } as ReturnType<typeof useSession>);
}
describe("notification finance gate", () => {
  it.each(["warehouse", "factory"])(
    "never mounts private query for %s owner preview",
    (role) => {
      session("ready", role);
      render(<NotificationGate />);
      expect(mount).not.toHaveBeenCalled();
    },
  );
  it.each([
    "signed_out",
    "needs_verification",
    "loading",
    "error",
    "no_membership",
  ])("never mounts for %s", (status) => {
    session(status, "owner");
    render(<NotificationGate />);
    expect(mount).not.toHaveBeenCalled();
  });
  it.each(["owner", "accountant"])("mounts for verified %s", async (role) => {
    session("ready", role);
    render(<NotificationGate />);
    await screen.findByText("private bell");
    expect(mount).toHaveBeenCalledWith({ company: "c", user: "u", role });
  });
});
