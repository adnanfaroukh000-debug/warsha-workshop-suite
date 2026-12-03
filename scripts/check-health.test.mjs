import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { checkHealth, checkOperationErrors } from "./check-health.mjs";

async function fixture(checks, run) {
  const alerts = [];
  let reads = 0;
  const server = createServer(async (req, res) => {
    if (req.url === "/healthz") {
      const status = checks[Math.min(reads++, checks.length - 1)];
      res.writeHead(status, { "content-type": "application/json" });
      res.end(
        JSON.stringify(
          status === 200
            ? { status: "ok" }
            : { private: "fixture private response" },
        ),
      );
    } else {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      alerts.push(JSON.parse(Buffer.concat(chunks).toString()));
      res.writeHead(204).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  try {
    const result = await checkHealth({
      healthUrl: `${origin}/healthz`,
      webhookUrl: `${origin}/alert`,
      local: true,
      retryDelayMs: 0,
    });
    run({ result, reads, alerts });
  } finally {
    server.close();
    await once(server, "close");
  }
}

test("healthy and transient outages do not alert", async () => {
  await fixture([200], ({ result, reads, alerts }) => {
    assert.deepEqual(result, { state: "healthy" });
    assert.equal(reads, 1);
    assert.deepEqual(alerts, []);
  });
  await fixture([503, 200], ({ result, reads, alerts }) => {
    assert.deepEqual(result, { state: "healthy" });
    assert.equal(reads, 2);
    assert.deepEqual(alerts, []);
  });
});

test("repeated outages send one alert with no response content or URL", async () => {
  await fixture([503], ({ result, reads, alerts }) => {
    assert.deepEqual(result, { state: "unhealthy", alert: "sent" });
    assert.equal(reads, 2);
    assert.equal(alerts.length, 1);
    assert.match(alerts[0].text, /^Maktabi health check failed twice/);
    assert.doesNotMatch(JSON.stringify(alerts), /private|https?:/i);
  });
});

test("the local rehearsal rejects external URLs before any fetch", async () => {
  await assert.rejects(
    checkHealth({ healthUrl: "https://example.invalid/healthz", local: true }),
    /loopback/,
  );
  await assert.rejects(
    checkHealth({ healthUrl: "http://127.0.0.1/healthz" }),
    /HTTPS/,
  );
});

test("operation alerts contain only bounded aggregate errors", async () => {
  const alerts = [];
  let logsQuery;
  const fakeRequest = async (url, options) => {
    if (url.hostname === "api.supabase.com") {
      logsQuery = url;
      assert.equal(options.headers.authorization, "Bearer fixture-token");
      return Response.json({
        result: [
          {
            operation: "price",
            requests: "9",
            failures: 3,
            slow: 0,
            timed: 8,
            max_ms: 80,
            ignored: "private@example.invalid",
          },
        ],
      });
    }
    assert.equal(options.headers.authorization, undefined);
    alerts.push(JSON.parse(options.body).text);
    return new Response(null, { status: 204 });
  };
  const settings = {
    projectRef: "fixtureproject000001",
    readToken: "fixture-token",
    webhookUrl: "https://alert.example.invalid/hook",
  };
  assert.deepEqual(await checkOperationErrors(settings, fakeRequest), {
    state: "unhealthy",
    alert: "sent",
  });
  assert.match(logsQuery.pathname, /\/analytics\/endpoints\/logs$/);
  const sql = logsQuery.searchParams.get("sql");
  assert.match(sql, /between 500 and 599/);
  assert.match(sql, /set_price_list_price/);
  assert.match(sql, /save_project_revision/);
  assert.match(sql, /create_subproject_revision/);
  assert.match(sql, /response.origin_time/);
  assert.equal(
    new Date(logsQuery.searchParams.get("iso_timestamp_end")) -
      new Date(logsQuery.searchParams.get("iso_timestamp_start")),
    900000,
  );
  assert.deepEqual(alerts, [
    "Maktabi operations over 15 minutes. Price save: 9 requests, 3 HTTP 5xx, 0 at or above 2000 ms, 8 timed, max 80 ms.",
  ]);
  assert.deepEqual(
    await checkOperationErrors({ ...settings, threshold: 4 }, fakeRequest),
    { state: "healthy" },
  );
  assert.equal(alerts.length, 1);
});

test("project failures and slow successful requests each alert, empty windows stay quiet", async () => {
  const settings = {
    projectRef: "fixtureproject000001",
    readToken: "fixture-token",
    webhookUrl: "https://alert.invalid/hook",
  };
  for (const [operation, failures, slow] of [
    ["project", 3, 0],
    ["project", 0, 3],
    ["login", 0, 3],
    ["price", 0, 3],
  ]) {
    let alert;
    const result = await checkOperationErrors(
      settings,
      async (url, options) => {
        if (url.hostname === "alert.invalid") {
          alert = JSON.parse(options.body).text;
          return new Response(null, { status: 204 });
        }
        return Response.json({
          result: [
            {
              operation,
              requests: 5,
              timed: 5,
              failures,
              slow,
              max_ms: slow ? 2500 : 17,
            },
          ],
        });
      },
    );
    assert.deepEqual(result, { state: "unhealthy", alert: "sent" });
    assert.ok(
      alert.includes(`${failures} HTTP 5xx, ${slow} at or above 2000 ms`),
    );
  }
  assert.deepEqual(
    await checkOperationErrors(settings, async () =>
      Response.json({ result: [] }),
    ),
    { state: "healthy" },
  );
});

test("missing durations and invalid log aggregates cannot masquerade as normal traffic", async () => {
  const settings = {
    projectRef: "fixtureproject000001",
    readToken: "fixture-token",
  };
  const sample = {
    operation: "login",
    requests: 4,
    timed: 0,
    failures: 0,
    slow: 0,
    max_ms: 0,
  };
  for (const [row, state] of [
    [sample, "unhealthy"],
    [{ ...sample, requests: -1 }, "unavailable"],
  ]) {
    assert.deepEqual(
      await checkOperationErrors(settings, async () =>
        Response.json({ result: [row] }),
      ),
      { state, alert: "unconfigured" },
    );
  }
});

test("manual delivery test sends only its fixed message to the configured local recipient", async () => {
  const messages = [];
  const receiver = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    messages.push(JSON.parse(body));
    res.writeHead(204).end();
  });
  receiver.listen(0, "127.0.0.1");
  await once(receiver, "listening");
  try {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [fileURLToPath(new URL("check-health.mjs", import.meta.url)), "--local"],
      {
        env: {
          SystemRoot: process.env.SystemRoot,
          WARSHA_TEST_ALERT: "true",
          WARSHA_ALERT_WEBHOOK: `http://127.0.0.1:${receiver.address().port}/alert`,
        },
      },
    );
    assert.match(stdout, /Test alert delivery: sent/);
    assert.deepEqual(messages, [{ text: "Maktabi monitoring delivery test." }]);
  } finally {
    receiver.close();
    await once(receiver, "close");
  }
});
