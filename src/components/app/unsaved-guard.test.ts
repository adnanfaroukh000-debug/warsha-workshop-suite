import { describe, expect, it } from "vitest";
import { shouldBlockLeave } from "@/lib/unsaved-changes";
const base = {
  ready: true,
  dirty: true,
  pending: false,
  allowSameRouteSearch: true,
};
describe("leave guard semantics", () => {
  it("same-route search/filter changes are not blocked when the caller keeps the edit visible", () => {
    expect(shouldBlockLeave(base, "/price-list", "/price-list")).toBe(false);
    expect(
      shouldBlockLeave(
        { ...base, allowSameRouteSearch: false },
        "/price-list",
        "/price-list",
      ),
    ).toBe(true);
  });
  it("leaving the page with a dirty draft is blocked", () =>
    expect(shouldBlockLeave(base, "/price-list", "/projects")).toBe(true));
  it("a pending write blocks every voluntary navigation, even same-route or clean", () => {
    expect(
      shouldBlockLeave(
        { ...base, dirty: false, pending: true },
        "/price-list",
        "/price-list",
      ),
    ).toBe(true);
  });
  it("forced identity transitions are never blocked", () => {
    expect(
      shouldBlockLeave(
        { ...base, ready: false, pending: true },
        "/price-list",
        "/auth",
      ),
    ).toBe(false);
  });
  it("clean drafts never block", () =>
    expect(shouldBlockLeave({ ...base, dirty: false }, "/a", "/b")).toBe(
      false,
    ));
});
