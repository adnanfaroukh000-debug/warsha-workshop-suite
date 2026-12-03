import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

function endpoint(value, { local, label }) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${label} must be a valid URL.`);
  }
  const loopback = url.protocol === "http:" && url.hostname === "127.0.0.1";
  if (
    (local ? !loopback : url.protocol !== "https:") ||
    url.username ||
    url.password ||
    url.hash
  ) {
    throw new Error(
      `${label} must use ${local ? "local loopback HTTP" : "HTTPS"} without credentials or fragments.`,
    );
  }
  return url;
}

async function sendAlert(webhook, text, request = fetch) {
  if (!webhook) return "unconfigured";
  try {
    const response = await request(webhook, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text }),
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    await response.body?.cancel();
    return response.ok ? "sent" : "failed";
  } catch {
    return "failed";
  }
}

export async function checkHealth({
  healthUrl,
  webhookUrl,
  local = false,
  retryDelayMs = 1000,
}) {
  const target = endpoint(healthUrl, { local, label: "Health endpoint" });
  const webhook = webhookUrl
    ? endpoint(webhookUrl, { local, label: "Alert webhook" })
    : null;
  if (target.pathname !== "/healthz" || target.search)
    throw new Error("Expected a /healthz endpoint.");
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetch(target, {
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      if (
        response.ok &&
        response.headers.get("content-type")?.includes("application/json")
      ) {
        const payload = await response.json();
        if (payload?.status === "ok") return { state: "healthy" };
      } else {
        await response.body?.cancel();
      }
    } catch {
      // Request details and URLs stay out of the alert and the workflow log.
    }
    if (attempt === 0) await delay(retryDelayMs);
  }

  const alert = await sendAlert(
    webhook,
    "Maktabi health check failed twice. Open the Maktabi monitoring workflow for the run status.",
  );
  return { state: "unhealthy", alert };
}

const operationLabels = {
  login: "Auth token",
  price: "Price save",
  project: "Project save",
};
const slowMs = 2000;
const operationQuery = `
with log_attributes['request.path'] as path,
  toFloat64OrNull(log_attributes['response.origin_time']) as duration_ms
select multiIf(path = '/auth/v1/token', 'login', path = '/rest/v1/rpc/set_price_list_price', 'price', 'project') as operation,
  count() as requests,
  countIf(toInt32OrZero(log_attributes['response.status_code']) between 500 and 599) as failures,
  countIf(duration_ms >= 0) as timed,
  countIf(duration_ms >= ${slowMs}) as slow,
  ceil(maxIf(ifNull(duration_ms, 0), duration_ms >= 0)) as max_ms
from logs
where source = 'edge_logs'
  and log_attributes['request.method'] = 'POST'
  and path in ('/auth/v1/token', '/rest/v1/rpc/set_price_list_price', '/rest/v1/rpc/save_project_revision', '/rest/v1/rpc/create_subproject_revision')
group by operation`;

function failureCount(value) {
  if (typeof value === "string" && /^\d+$/.test(value)) value = Number(value);
  if (!Number.isSafeInteger(value) || value < 0)
    throw new Error("Invalid aggregate count.");
  return value;
}

export async function checkOperationErrors(
  { projectRef, readToken, webhookUrl, threshold = 3 },
  request = fetch,
) {
  if (!/^[a-z0-9]{20}$/.test(projectRef ?? "") || !readToken)
    throw new Error(
      "Set the Supabase project reference and a log-read token together.",
    );
  if (!Number.isSafeInteger(threshold) || threshold < 1)
    throw new Error("The failure threshold must be a positive integer.");
  const webhook = webhookUrl
    ? endpoint(webhookUrl, { local: false, label: "Alert webhook" })
    : null;
  const url = new URL(
    `https://api.supabase.com/v1/projects/${projectRef}/analytics/endpoints/logs`,
  );
  const end = Math.floor(Date.now() / 60000) * 60000 - 2 * 60000;
  url.search = new URLSearchParams({
    sql: operationQuery,
    iso_timestamp_start: new Date(end - 15 * 60000).toISOString(),
    iso_timestamp_end: new Date(end).toISOString(),
  }).toString();

  const incidents = [];
  try {
    const response = await request(url, {
      headers: { authorization: `Bearer ${readToken}` },
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error("Log request failed.");
    }
    const payload = await response.json();
    if (
      payload?.error ||
      !Array.isArray(payload?.result) ||
      payload.result.length > 3
    )
      throw new Error("Invalid log response.");
    const seen = new Set();
    for (const row of payload.result) {
      if (
        !Object.hasOwn(operationLabels, row.operation) ||
        seen.has(row.operation)
      )
        throw new Error("Unexpected operation.");
      seen.add(row.operation);
      const requests = failureCount(row.requests),
        failures = failureCount(row.failures);
      const timed = failureCount(row.timed),
        slow = failureCount(row.slow),
        max = failureCount(row.max_ms);
      if (!requests || failures > requests || timed > requests || slow > timed)
        throw new Error("Invalid totals.");
      if (
        failures >= threshold ||
        slow >= threshold ||
        (requests >= threshold && !timed)
      ) {
        incidents.push(
          `${operationLabels[row.operation]}: ${requests} requests, ${failures} HTTP 5xx, ${slow} at or above ${slowMs} ms, ${timed} timed, max ${timed ? max + " ms" : "unavailable"}.`,
        );
      }
    }
  } catch {
    const alert = await sendAlert(
      webhook,
      "Maktabi could not read aggregate operation metrics.",
      request,
    );
    return { state: "unavailable", alert };
  }
  if (!incidents.length) return { state: "healthy" };
  const alert = await sendAlert(
    webhook,
    "Maktabi operations over 15 minutes. " + incidents.join(" "),
    request,
  );
  return { state: "unhealthy", alert };
}

if (
  process.argv[1] &&
  pathToFileURL(process.argv[1]).href === import.meta.url
) {
  try {
    const healthUrl = process.env.WARSHA_MONITOR_URL;
    const webhookUrl = process.env.WARSHA_ALERT_WEBHOOK;
    const projectRef = process.env.WARSHA_LOG_PROJECT_REF;
    const readToken = process.env.WARSHA_LOG_READ_TOKEN;
    const local = process.argv.includes("--local");
    if (process.env.WARSHA_TEST_ALERT === "true") {
      if (!webhookUrl && process.env.WARSHA_OWNER_SMTP_HOST) {
        console.log("Owner email delivery test selected.");
      } else {
        const target = endpoint(webhookUrl, { local, label: "Alert webhook" });
        const status = await sendAlert(
          target,
          "Maktabi monitoring delivery test.",
        );
        console.log("Test alert delivery: " + status);
        if (status !== "sent") process.exitCode = 1;
      }
    } else {
      const checks = [];
      if (healthUrl)
        checks.push([
          "Availability",
          () => checkHealth({ healthUrl, webhookUrl, local }),
        ]);
      if (!local && (projectRef || readToken))
        checks.push([
          "Operation metrics",
          () => checkOperationErrors({ projectRef, readToken, webhookUrl }),
        ]);
      if (!checks.length)
        throw new Error("No monitoring checks are configured.");
      for (const [label, run] of checks) {
        const result = await run();
        console.log(
          result.state === "healthy"
            ? `${label}: healthy.`
            : `${label}: ${result.state}. Alert: ${result.alert}.`,
        );
        if (result.state !== "healthy") process.exitCode = 1;
      }
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
