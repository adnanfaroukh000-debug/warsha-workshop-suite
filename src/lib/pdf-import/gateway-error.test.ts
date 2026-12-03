import { it, expect } from "vitest";
import { gatewayFailure } from "./gateway-error";
it("preserves gateway denial and safe reason, not raw request body", () => {
  const v = gatewayFailure(403, {
    error: { type: "permission_error", message: "Provider denied" },
    request: "private PDF",
  });
  expect(v).toEqual({
    status: 403,
    message: "Provider denied",
    pause: true,
    reason: "denial:permission_error",
  });
});
it("workspace credit pauses; transient failures are not replayed", () => {
  expect(gatewayFailure(402, { message: "Top up credits" }).pause).toBe(true);
  expect(gatewayFailure(429, { message: "Wait" }).pause).toBe(false);
  expect(gatewayFailure(503, {}).pause).toBe(false);
});
