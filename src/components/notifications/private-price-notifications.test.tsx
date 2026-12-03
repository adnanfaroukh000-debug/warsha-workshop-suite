import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PrivatePriceNotifications } from "./private-price-notifications";
import {
  listNotifications,
  markNotificationsRead,
  type NotificationFeed,
} from "@/lib/price-notifications";
vi.mock("@/lib/price-notifications", async (original) => ({
  ...(await original<object>()),
  listNotifications: vi.fn(),
  markNotificationsRead: vi.fn(),
}));
vi.mock("./notification-panel", () => ({
  NotificationPanel: ({
    feed,
    message,
    error,
    pending,
    mark,
    retry,
  }: {
    feed?: NotificationFeed;
    message?: string;
    error?: boolean;
    pending?: boolean;
    mark: (id: number) => void;
    retry: () => void;
  }) => (
    <div>
      <p>
        {error
          ? "read error"
          : feed
            ? `unread ${feed.unread_count}`
            : "loading"}
      </p>
      <p>{message}</p>
      <button
        disabled={pending || error}
        onClick={() => mark(feed?.latest_observed_id ?? 0)}
      >
        mark
      </button>
      <button onClick={retry}>retry</button>
    </div>
  ),
}));
const feed: NotificationFeed = {
  company_id: "c",
  user_id: "u",
  cursor: 0,
  latest_observed_id: 2,
  unread_count: 2,
  items: [],
};
function view(user = "u") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return {
    client,
    ...render(
      <QueryClientProvider client={client}>
        <PrivatePriceNotifications company="c" user={user} role="owner" />
      </QueryClientProvider>,
    ),
  };
}
beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(listNotifications).mockResolvedValue(feed);
  vi.mocked(markNotificationsRead).mockResolvedValue(2);
});
afterEach(cleanup);
describe("read acknowledgement", () => {
  it("failed write stays unread and does not claim saved", async () => {
    vi.mocked(markNotificationsRead).mockRejectedValue(new Error("secret"));
    view();
    await screen.findByText("unread 2");
    fireEvent.click(screen.getByText("mark"));
    await screen.findByText(/تعذّر حفظ حالة القراءة/);
    expect(screen.getByText("unread 2")).toBeInTheDocument();
    expect(screen.queryByText("secret")).not.toBeInTheDocument();
  });
  it("committed write plus failed readback reports saved distinctly", async () => {
    view();
    await screen.findByText("unread 2");
    vi.mocked(listNotifications).mockRejectedValue(new Error("offline"));
    fireEvent.click(screen.getByText("mark"));
    await screen.findByText(/تم حفظ القراءة، لكن تعذّر تحديث/);
    expect(markNotificationsRead).toHaveBeenCalledTimes(1);
    expect(screen.getByText("mark")).toBeDisabled();
  });
  it("captures exact observed ID and keeps late event unread on refreshed snapshot", async () => {
    view();
    await screen.findByText("unread 2");
    vi.mocked(listNotifications).mockResolvedValue({
      ...feed,
      cursor: 2,
      latest_observed_id: 3,
      unread_count: 1,
    });
    fireEvent.click(screen.getByText("mark"));
    await screen.findByText("unread 1");
    expect(markNotificationsRead).toHaveBeenCalledWith("c", "u", 2);
  });
  it("unmount blocks late acknowledgement from populating another user cache", async () => {
    let resolve: ((n: number) => void) | undefined;
    vi.mocked(markNotificationsRead).mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const first = view();
    await screen.findByText("unread 2");
    fireEvent.click(screen.getByText("mark"));
    await waitFor(() => expect(markNotificationsRead).toHaveBeenCalled());
    first.unmount();
    view("a");
    await screen.findByText("unread 2");
    resolve?.(2);
    await waitFor(() =>
      expect(screen.queryByText(/تم تحديد/)).not.toBeInTheDocument(),
    );
    expect(
      first.client.getQueryData(["price-notifications", "c", "a", "owner"]),
    ).toBeUndefined();
  });
  it("retry genuinely loads failed feed", async () => {
    vi.mocked(listNotifications).mockRejectedValueOnce(new Error("offline"));
    view();
    await screen.findByText("read error");
    fireEvent.click(screen.getByText("retry"));
    await screen.findByText("unread 2");
  });
});
