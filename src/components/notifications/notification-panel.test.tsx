import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NotificationPanel } from "./notification-panel";
import type { NotificationFeed } from "@/lib/price-notifications";
import type { ReactNode } from "react";
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));
const feed: NotificationFeed = {
  company_id: "c",
  user_id: "u",
  cursor: 0,
  latest_observed_id: 2,
  unread_count: 2,
  items: [
    {
      id: 2,
      company_id: "c",
      kind: "selling",
      entity_key: "1",
      material_name: null,
      previous_piastres: 76200,
      new_piastres: 77450,
      direction: "increase",
      created_at: "2026-11-15T12:00:00Z",
    },
    {
      id: 1,
      company_id: "c",
      kind: "material",
      entity_key: "m",
      material_name: "خشب",
      previous_piastres: 10000,
      new_piastres: 0,
      direction: "decrease",
      created_at: "2026-11-15T11:00:00Z",
    },
  ],
};
afterEach(cleanup);
function open() {
  fireEvent.click(
    screen.getByRole("button", { name: /إشعارات تغيّر الأسعار/ }),
  );
}
describe("accessible notification interaction", () => {
  it("retains immutable events with deleted-material name fallback", () => {
    render(
      <NotificationPanel
        feed={{
          ...feed,
          items: feed.items.map((e) => ({ ...e, material_name: null })),
        }}
      />,
    );
    open();
    expect(screen.getByText("خامة محذوفة")).toBeInTheDocument();
    expect(screen.getByText("Concertina Wall")).toBeInTheDocument();
  });
  it("acknowledges the displayed snapshot ID only on explicit action", () => {
    const mark = vi.fn();
    render(<NotificationPanel feed={feed} mark={mark} />);
    open();
    expect(mark).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "تحديد الكل كمقروء" }));
    expect(mark).toHaveBeenCalledWith(2);
    expect(screen.getByText("Concertina Wall")).toBeInTheDocument();
    expect(screen.getByText("خشب")).toBeInTheDocument();
  });
  it("no automatic read in fictitious demo", () => {
    const mark = vi.fn();
    render(<NotificationPanel feed={feed} mark={mark} demo />);
    open();
    expect(
      screen.getByRole("button", { name: "تحديد الكل كمقروء" }),
    ).toBeDisabled();
    expect(mark).not.toHaveBeenCalled();
  });
  it("disables read action while background refresh is in progress", () => {
    render(<NotificationPanel feed={feed} refreshing />);
    open();
    expect(
      screen.getByRole("button", { name: "تحديد الكل كمقروء" }),
    ).toBeDisabled();
    expect(screen.queryByText("جارٍ تحديد القراءة…")).not.toBeInTheDocument();
  });
});
