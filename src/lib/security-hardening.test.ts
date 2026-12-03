import { describe, expect, it } from "vitest";
import { csvCell } from "./csv";
import { safeError } from "./safe-errors";
import { secureResponse } from "./security-headers";
describe("security hardening", () => {
  it.each(["  =cmd", "\t+cmd", "\r@cmd", "\u0000-cmd", "\u200f=cmd"])(
    "neutralizes %s",
    (s) => {
      expect(csvCell(s).startsWith("\"'")).toBe(true);
    },
  );
  it("redacts server internals but preserves known conflict codes", () => {
    expect(
      safeError({
        message: "password=secret relation private_table",
        hint: "unknown",
      }).message,
    ).not.toContain("secret");
    expect(safeError({ hint: "CONFLICT" }).code).toBe("CONFLICT");
  });
  it("preserves body/status with report-only framing compatible headers", async () => {
    const response = secureResponse(new Response("ok", { status: 201 }));
    expect(response.status).toBe(201);
    expect(await response.text()).toBe("ok");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(response.headers.get("Content-Security-Policy")).toBeNull();
    expect(
      response.headers.get("Content-Security-Policy-Report-Only"),
    ).toContain("https://lovable.dev");
    expect(response.headers.get("X-Frame-Options")).toBeNull();
  });
});
