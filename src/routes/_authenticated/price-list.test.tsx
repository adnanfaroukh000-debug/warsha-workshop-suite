import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Route } from "./price-list";
import { useSession } from "@/lib/session";
import type { ReactNode } from "react";
vi.mock("@/lib/session", async (original) => ({
  ...(await original<typeof import("@/lib/session")>()),
  useSession: vi.fn(),
}));
vi.mock("@/components/app/app-shell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/components/price-list/price-list-table", () => ({
  PriceListTable: ({ companyId }: { companyId: string }) => (
    <div data-testid="private-prices">{companyId}</div>
  ),
}));
vi.spyOn(Route, "useSearch").mockReturnValue({} as never);
vi.spyOn(Route, "useNavigate").mockReturnValue((() =>
  Promise.resolve()) as never);
afterEach(cleanup);
describe("price-list effective role gate", () => {
  it.each(["owner", "accountant"] as const)(
    "allows active %s",
    async (role) => {
      vi.mocked(useSession).mockReturnValue({
        status: "ready",
        current: { company_id: "a", role, effective_role: role },
        effectiveRole: role,
      } as ReturnType<typeof useSession>);
      const Component = Route.options.component;
      if (!Component) throw new Error("Missing page");
      render(<Component />);
      expect(await screen.findByTestId("private-prices")).toHaveTextContent(
        "a",
      );
    },
  );
  it.each(["warehouse", "factory", null] as const)(
    "denies effective %s including owner preview",
    (role) => {
      vi.mocked(useSession).mockReturnValue({
        status: "ready",
        current: { company_id: "a", role: "owner", preview_role: role },
        effectiveRole: role,
      } as ReturnType<typeof useSession>);
      const Component = Route.options.component;
      if (!Component) throw new Error("Missing page");
      render(<Component />);
      expect(screen.queryByTestId("private-prices")).not.toBeInTheDocument();
      expect(screen.getByRole("alert")).toBeInTheDocument();
    },
  );
});
