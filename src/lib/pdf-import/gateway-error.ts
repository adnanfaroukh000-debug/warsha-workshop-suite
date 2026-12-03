export type GatewayFailure = {
  status: number;
  message: string;
  pause: boolean;
  reason: string;
};
export function gatewayFailure(status: number, body: unknown): GatewayFailure {
  const r =
    body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const nested =
    r["error"] && typeof r["error"] === "object"
      ? (r["error"] as Record<string, unknown>)
      : {};
  const type = String(nested["type"] ?? r["type"] ?? "");
  const supplied = r["message"] ?? nested["message"];
  // Only the gateway's explicit safe error field; never request/response dumps, tokens, SDK stacks or HTML.
  const message =
    typeof supplied === "string"
      ? supplied.slice(0, 700)
      : "تعذّر تحليل الملف؛ لم تُحفظ أي أسعار.";
  return {
    status,
    message,
    pause: status === 402 || status === 403,
    reason:
      status === 403
        ? `denial:${type || "provider_or_policy"}`
        : "workspace_credit",
  };
}
