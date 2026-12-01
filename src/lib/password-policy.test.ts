import { describe, expect, it } from "vitest";
import { NEW_PASSWORD_MIN_LENGTH, newPasswordError } from "./password-policy";
describe("new password UX policy", () => {
  it("requires the user-verified twelve-character minimum", () => {
    expect(NEW_PASSWORD_MIN_LENGTH).toBe(12);
    expect(newPasswordError("x".repeat(11), "x".repeat(11))).not.toBeNull();
    expect(newPasswordError("x".repeat(12), "x".repeat(12))).toBeNull();
  });
  it("rejects a short confirmation", () =>
    expect(newPasswordError("x".repeat(12), "x".repeat(11))).not.toBeNull());
  it("rejects differing confirmations and does not trim passwords", () => {
    expect(newPasswordError("x".repeat(12), "y".repeat(12))).not.toBeNull();
    expect(newPasswordError(" xxxxxxxxxxx", "xxxxxxxxxxx ")).not.toBeNull();
  });
});
