import assert from "node:assert/strict";
import { test } from "node:test";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createServer } from "node:http";
import { openWorkshop } from "./store.mjs";
import { checkLocalSite } from "./monitor.mjs";

test("shared accounts fulfil, invoice, collect and count, preserving records across restart", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "warsha-check-")),
    file = path.join(dir, "fixture.sqlite");
  let w = openWorkshop(file);
  try {
    const send = (role, action, f, request = randomUUID()) =>
      w.command(role, role, request, action, f);
    const read = () => w.read("owner");
    send("owner", "customer", { name: "Client" });
    send("accountant", "supplier", { name: "Vendor" });
    send("owner", "project", {
      name: "Project",
      customer: read().customers[0].id,
    });
    const project = read().projects[0].id;
    assert.equal(read().projects[0].hasCost, 0);
    send("accountant", "material", { name: "Oak", unit: "board" });
    send("accountant", "offer", {
      vendor: read().vendors[0].id,
      material: read().materials[0].id,
      amount: "10.25",
      lead: "2",
    });
    send("accountant", "purchase", {
      ref: "P1",
      qty: "10",
      offer: read().offers[0].id,
      project,
    });
    const purchase = read().orders[0].id;
    assert.equal(read().orders[0].qty, 10);
    const req = randomUUID(),
      receipt = { purchase, qty: "8", ref: "R1" };
    send("warehouse", "receive", receipt, req);
    send("warehouse", "receive", receipt, req);
    assert.equal(read().orders[0].received, 8);
    assert.throws(
      () => send("warehouse", "receive", { ...receipt, qty: "2" }, req),
      /تعارض/,
    );
    assert.throws(
      () => send("warehouse", "receive", { ...receipt, qty: "3", ref: "R2" }),
      /الكمية/,
    );
    send("warehouse", "issue", { purchase, qty: "5", ref: "ISS" });
    assert.throws(
      () => send("factory", "issue", { purchase, qty: "1", ref: "X" }),
      /صلاحية/,
    );
    send("owner", "work", { project, qty: "2", ref: "WO", item: "Desk" });
    const job = read().jobs[0].id;
    send("factory", "finish", { job, qty: "1", ref: "DONE" });
    assert.throws(
      () => send("factory", "finish", { job, qty: "2", ref: "OVER" }),
      /الكمية/,
    );
    for (const role of ["warehouse", "factory"]) {
      const response = w.read(role);
      assert.equal(response.cash, undefined);
      assert.equal(response.projects, undefined);
      assert.equal(response.alerts, undefined);
      assert.doesNotMatch(
        JSON.stringify(response),
        /price|amount|actual|balance/i,
      );
    }
    send("accountant", "cost", {
      project,
      ref: "L1",
      amount: "20",
      note: "Labour",
    });
    send("accountant", "quote", { project, ref: "Q1", amount: "200.50" });
    const quote = read().quotes[0].id;
    send("accountant", "bill", { ref: "I1", quote });
    assert.throws(
      () => send("accountant", "bill", { ref: "I2", quote }),
      /مسجل/,
    );
    const bill = read().bills[0].id;
    send("accountant", "collect", { bill, ref: "PAY", amount: "120.25" });
    assert.throws(
      () => send("accountant", "collect", { bill, ref: "OVER", amount: "100" }),
      /يتجاوز/,
    );
    assert.equal(read().projects[0].actual, 7125);
    assert.equal(read().projects[0].sales, 20050);
    assert.equal(read().projects[0].paid, 12025);
    assert.throws(
      () =>
        send("accountant", "close", {
          expected: "0",
          counted: "120",
          note: "test",
        }),
      /تغيّر/,
    );
    assert.throws(
      () =>
        send("accountant", "close", {
          expected: "120.25",
          counted: "120",
          note: "",
        }),
      /سبب/,
    );
    send("accountant", "close", {
      expected: "120.25",
      counted: "120",
      note: "فرق عد",
    });
    assert.throws(
      () => send("accountant", "collect", { bill, ref: "AFTER", amount: "1" }),
      /مقفلة/,
    );
    assert.equal(read().balance, 12025);
    assert.equal(read().closings[0].counted, 12000);
    assert.ok(read().alerts.some((a) => a.message.includes("فرق")));
    w.close();
    w = openWorkshop(file);
    assert.equal(read().balance, 12025);
    assert.equal(read().jobs[0].done, 1);
  } finally {
    w.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
test("owner mail selects the configured sender and passes only a notification count", async () => {
  const { ownerMailCommand } = await import("./monitor.mjs");
  assert.equal(ownerMailCommand(2, {}, false), null);
  const [shell, flags] = ownerMailCommand(2, {}, true);
  assert.equal(shell, "pwsh.exe");
  assert.deepEqual(flags.slice(-3), ["-SendPending", "-Count", "2"]);
  const [python, args] = ownerMailCommand(
    3,
    { WARSHA_OWNER_SMTP_HOST: "localhost", WARSHA_MAIL_PYTHON: "python3" },
    true,
  );
  assert.equal(python, "python3");
  assert.deepEqual(args.slice(-2), ["alert", "3"]);
});

test("mail retries undelivered owner notifications and includes alerts added during delivery", async () => {
  const { deliverPending } = await import("./monitor.mjs");
  const db = openWorkshop(":memory:");
  try {
    db.alert("test alert");
    await assert.rejects(
      deliverPending(db, async () => {
        throw new Error("offline");
      }),
    );
    await deliverPending(db, async (total) => {
      assert.equal(total, 1);
      db.alert("second");
    });
    await deliverPending(db, async (total) => assert.equal(total, 1));
    await deliverPending(db, () => assert.fail("duplicate"));
    assert.equal(db.read("owner").alerts.length, 2);
  } finally {
    db.close();
  }
});

test("external local probe sends owner outage and recovery alerts once", async () => {
  const w = openWorkshop(":memory:");
  let down = true;
  const site = createServer((_req, res) => {
    res
      .writeHead(down ? 503 : 200, { "content-type": "application/json" })
      .end(JSON.stringify({ status: "ok" }));
  });
  await new Promise((r) => site.listen(0, "127.0.0.1", r));
  try {
    const endpoint = "http://127.0.0.1:" + site.address().port + "/healthz";
    await checkLocalSite(w, endpoint, "موقع الاختبار", 0);
    await checkLocalSite(w, endpoint, "موقع الاختبار", 0);
    assert.equal(w.read("owner").alerts.length, 1);
    assert.equal(w.read("accountant").alerts, undefined);
    down = false;
    await checkLocalSite(w, endpoint, "موقع الاختبار", 0);
    assert.equal(w.read("owner").alerts.length, 2);
  } finally {
    await new Promise((r) => site.close(r));
    w.close();
  }
});
