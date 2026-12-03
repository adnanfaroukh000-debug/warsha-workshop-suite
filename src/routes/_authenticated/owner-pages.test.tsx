import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Route as team } from "./team";
import { Route as audit } from "./audit";
import { useSession } from "@/lib/session";
import { listMembers, listInvitations, listAuditLogs } from "@/lib/warsha-api";
import type { ReactNode } from "react";
vi.mock("@/lib/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/session")>()),
  useSession: vi.fn(),
  useCompany: vi.fn(),
}));
vi.mock("@/lib/warsha-api", () => ({
  listMembers: vi.fn(),
  listInvitations: vi.fn(),
  listAuditLogs: vi.fn(),
}));
vi.mock("@/components/app/app-shell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
afterEach(cleanup);
describe("owner-only protected pages", () => {
  it.each(["accountant", "warehouse", "factory", "manager", "viewer"])(
    "denies %s including owner role preview before queries",
    (role) => {
      vi.mocked(useSession).mockReturnValue({
        status: "ready",
        effectiveRole: role,
        isRealOwner: true,
      } as ReturnType<typeof useSession>);
      for (const route of [team, audit]) {
        const Component = route.options.component;
        if (!Component) throw new Error("Missing page");
        const view = render(<Component />);
        expect(screen.getByRole("alert")).toBeInTheDocument();
        view.unmount();
      }
      expect(listMembers).not.toHaveBeenCalled();
      expect(listInvitations).not.toHaveBeenCalled();
      expect(listAuditLogs).not.toHaveBeenCalled();
    },
  );
  it.each([
    "loading",
    "needs_verification",
    "signed_out",
    "no_membership",
    "error",
  ])("denies %s before any owner query", (status) => {
    vi.mocked(useSession).mockReturnValue({
      status,
      effectiveRole: "owner",
      current: { company_id: "c" },
      user: { id: "u" },
    } as ReturnType<typeof useSession>);
    const Component = team.options.component;
    if (!Component) throw new Error("Missing page");
    render(<Component />);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(listMembers).not.toHaveBeenCalled();
  });
});
