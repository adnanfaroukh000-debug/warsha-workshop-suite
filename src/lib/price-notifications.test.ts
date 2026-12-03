import { describe, expect, it, vi } from "vitest";
import {
  applyReadCursor,
  parseNotificationFeed,
  wireInteger,
  markNotificationsRead,
} from "./price-notifications";
import { notificationKey } from "./price-notification-key";
import { externalSupabase } from "@/integrations/external/client";
vi.mock("@/integrations/external/client", () => ({
  externalSupabase: { rpc: vi.fn() },
}));
export const fixture = {
  company_id: "c",
  user_id: "u",
  cursor: "0",
  latest_observed_id: "2",
  unread_count: "2",
  items: [
    {
      id: "2",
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
      id: "1",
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
describe("notification contract", () => {
  it("keeps directions, exact amounts and total count independent of twenty-row window", () => {
    const r = parseNotificationFeed(
      { ...fixture, unread_count: "100" },
      "c",
      "u",
    );
    expect(r.unread_count).toBe(100);
    expect(r.items[0]?.new_piastres).toBe(77450);
    expect(r.items[1]?.direction).toBe("decrease");
    expect(r.items[1]?.new_piastres).toBe(0);
  });
  it("acknowledges snapshot without consuming a later arrival", () => {
    const r = applyReadCursor(parseNotificationFeed(fixture, "c", "u"), 1);
    expect(r.cursor).toBe(1);
    expect(r.unread_count).toBe(1);
    expect(r.items.filter((e) => e.id > r.cursor).map((e) => e.id)).toEqual([
      2,
    ]);
    expect(applyReadCursor(r, 2).unread_count).toBe(0);
  });
  it("empty feed stays genuinely empty", () =>
    expect(
      parseNotificationFeed(
        { ...fixture, items: [], latest_observed_id: "0", unread_count: "0" },
        "c",
        "u",
      ).unread_count,
    ).toBe(0));
  it.each(["9007199254740992", -1, 1.5, "1e3"])(
    "rejects unsafe cursor %s",
    (v) => expect(() => wireInteger(v)).toThrow(),
  );
  it("supports exact max safe integer from text", () =>
    expect(wireInteger("9007199254740991")).toBe(Number.MAX_SAFE_INTEGER));
  it("rejects another identity, reversed direction and duplicate IDs", () => {
    expect(() => parseNotificationFeed(fixture, "other", "u")).toThrow();
    expect(() => parseNotificationFeed(fixture, "c", "other")).toThrow();
    expect(() =>
      parseNotificationFeed(
        { ...fixture, items: [{ ...fixture.items[0], direction: "decrease" }] },
        "c",
        "u",
      ),
    ).toThrow();
    expect(() =>
      parseNotificationFeed(
        { ...fixture, items: [fixture.items[0], fixture.items[0]] },
        "c",
        "u",
      ),
    ).toThrow();
  });
  it("query identities isolate company, user and preview role", () => {
    expect(notificationKey("c", "u", "owner")).not.toEqual(
      notificationKey("c", "a", "accountant"),
    );
    expect(notificationKey("c", "u", "owner")).not.toEqual(
      notificationKey("d", "u", "owner"),
    );
    expect(notificationKey("c", "u", "owner")).not.toEqual(
      notificationKey("c", "u", "accountant"),
    );
  });
  it("wire acknowledgement sends observed ID text, never supplied user ID", async () => {
    vi.mocked(externalSupabase.rpc).mockResolvedValue({
      data: { company_id: "c", user_id: "u", cursor: "2" },
      error: null,
    } as never);
    expect(await markNotificationsRead("c", "u", 2)).toBe(2);
    expect(externalSupabase.rpc).toHaveBeenCalledWith(
      "mark_price_notifications_read",
      { _company: "c", _latest_observed_id: "2" },
    );
  });
});
