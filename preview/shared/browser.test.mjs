import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { chromium } from "playwright-core";
import { workshopServer } from "./server.mjs";

test(
  "four authenticated clients share one order, work log, sale and closing",
  { timeout: 150000 },
  async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "warsha-browser-"));
    const srv = await workshopServer({ dir, port: 0 });
    const origin = "http://127.0.0.1:" + srv.address().port;
    const codes = JSON.parse(
      readFileSync(path.join(dir, "test-accounts.json"), "utf8"),
    );
    let browser;
    try {
      browser = await chromium.launch({
        executablePath: process.env.WARSHA_BROWSER_EXECUTABLE,
        args: ["--disable-background-networking", "--no-proxy-server"],
      });
      const clients = {};
      const outside = [];
      for (const role of ["owner", "accountant", "warehouse", "factory"]) {
        const context = await browser.newContext({
          viewport:
            role === "warehouse"
              ? { width: 390, height: 844 }
              : { width: 1220, height: 850 },
          serviceWorkers: "block",
        });
        await context.route("**/*", (r) => {
          if (new URL(r.request().url()).origin === origin) return r.continue();
          outside.push("external");
          return r.abort();
        });
        const page = await context.newPage();
        page.setDefaultTimeout(6000);
        await page.goto(origin + "/practice/");
        await page.getByLabel("رمز حساب الاختبار").fill(codes[role]);
        await page.getByRole("button", { name: "دخول", exact: true }).click();
        await page.getByRole("button", { name: "خروج" }).waitFor();
        clients[role] = page;
      }
      const { owner, accountant, warehouse, factory } = clients;
      for (let i = 0; i < 2; i++) {
        const result = await owner.request.post(
          origin + "/practice/site-event",
          {
            headers: { Origin: origin },
            form: { kind: "runtime" },
          },
        );
        assert.equal(result.status(), 204);
      }
      await owner.goto(origin + "/practice/?section=dashboard");
      assert.equal(
        await owner
          .getByText("حدث خطأ في واجهة المعاينة المحلية.", { exact: true })
          .count(),
        1,
      );
      const go = (p, s) => p.goto(origin + "/practice/?section=" + s);
      async function post(p, title, fields) {
        const form = p
          .locator("form")
          .filter({ has: p.getByRole("button", { name: title, exact: true }) });
        for (const [k, v] of Object.entries(fields)) {
          const input = form.locator('[name="' + k + '"]');
          if ((await input.evaluate((el) => el.tagName)) === "SELECT")
            await input.selectOption({ index: 1 });
          else await input.fill(v);
        }
        await Promise.all([
          p.waitForNavigation(),
          form.getByRole("button", { name: title, exact: true }).click(),
        ]);
        assert.equal(
          await p.getByRole("alert").count(),
          0,
          await p.locator("body").innerText(),
        );
      }
      await go(owner, "customers");
      await post(owner, "إضافة عميل", { name: "عميل التدريب" });
      await go(owner, "projects");
      await post(owner, "إضافة مشروع", { name: "مشروع التدريب", customer: 1 });
      await go(accountant, "suppliers");
      await post(accountant, "إضافة مورد", {
        name: "مورد التدريب",
        address: "القاهرة",
        goods: "ألواح",
        materials: "زان",
      });
      await go(accountant, "materials");
      await post(accountant, "إضافة خامة", {
        name: "زان التدريب",
        unit: "لوح",
      });
      await post(accountant, "تسجيل عرض مورد", {
        vendor: 1,
        material: 1,
        amount: "10.25",
        lead: "٢",
      });
      await go(owner, "suppliers");
      await owner.getByRole("cell", { name: "زان التدريب" }).waitFor();
      await go(accountant, "purchases");
      await post(accountant, "إنشاء أمر شراء", {
        ref: "PO-01",
        project: 1,
        offer: 1,
        qty: "10",
      });
      await go(warehouse, "warehouse");
      await post(warehouse, "تسجيل استلام", {
        purchase: 1,
        ref: "R-01",
        qty: "8",
      });
      await post(warehouse, "صرف خامة للمشروع", {
        purchase: 1,
        ref: "ISS-01",
        qty: "5",
      });
      await go(accountant, "purchases");
      assert.match(await accountant.locator("tbody").innerText(), /8\s+5\s+3/);
      await go(owner, "factory");
      await post(owner, "إصدار أمر تشغيل", {
        ref: "WO-01",
        project: 1,
        item: "مكتب",
        qty: "2",
      });
      await go(factory, "factory");
      await post(factory, "تسجيل إنتاج", { job: 1, ref: "FIN-01", qty: "2" });
      await go(factory, "treasury");
      assert.equal(
        await factory
          .getByRole("heading", { name: "الخزنة", exact: true })
          .count(),
        0,
      );
      await go(accountant, "projects");
      await post(accountant, "تسجيل تكلفة فعلية إضافية", {
        project: 1,
        ref: "LAB-01",
        note: "عمالة",
        amount: "20",
      });
      await go(accountant, "selling");
      await post(accountant, "حفظ عرض سعر", {
        ref: "Q-01",
        project: 1,
        amount: "200.50",
      });
      await post(accountant, "إصدار فاتورة بيع", { ref: "INV-01", quote: 1 });
      await post(accountant, "تحصيل فاتورة في الخزنة", {
        ref: "PAY-01",
        bill: 1,
        amount: "120.25",
      });
      await go(owner, "projects");
      for (const val of ["71.25", "129.25", "80.25"])
        await owner
          .getByRole("cell", { name: val + " ج.م", exact: true })
          .waitFor();
      await post(owner, "إضافة مشروع", {
        name: "مشروع آخر للتدريب",
        customer: 1,
      });
      await owner
        .getByRole("link", { name: "مشروع التدريب", exact: true })
        .click();
      const projectId = new URL(owner.url()).searchParams.get("project");
      assert.ok(projectId);
      await owner.getByRole("link", { name: "English", exact: true }).click();
      assert.equal(new URL(owner.url()).searchParams.get("project"), projectId);
      await owner.getByLabel("Search records").fill("التدريب");
      await owner.getByRole("button", { name: "Search", exact: true }).click();
      assert.equal(new URL(owner.url()).searchParams.get("project"), projectId);
      await owner.getByRole("link", { name: "العربية" }).click();
      assert.equal(new URL(owner.url()).searchParams.get("q"), "التدريب");
      const costForm = owner.locator("form").filter({
        has: owner.getByRole("button", { name: "تسجيل تكلفة فعلية إضافية" }),
      });
      assert.equal(
        await costForm.locator("[name=project]").inputValue(),
        projectId,
      );
      await costForm.locator("[name=ref]").fill("LAB-01");
      await costForm.locator("[name=note]").fill("بيان للتصحيح");
      await costForm.locator("[name=amount]").fill("20");
      await costForm.getByRole("button").click();
      await owner.getByRole("alert").waitFor();
      assert.equal(
        await owner
          .getByRole("link", { name: "مشروع آخر للتدريب", exact: true })
          .count(),
        0,
      );
      assert.equal(
        await costForm.locator("[name=note]").inputValue(),
        "بيان للتصحيح",
      );
      await go(owner, "treasury");
      await post(owner, "إقفال اليوم", {
        counted: "120.00",
        note: "فرق عد تجريبي",
      });
      await owner
        .getByRole("cell", { name: "-0.25 ج.م", exact: true })
        .waitFor();
      await go(owner, "dashboard");
      await owner.getByRole("cell", { name: /فرق في إقفال/ }).waitFor();
      await go(warehouse, "dashboard");
      assert.equal(await warehouse.getByText("تنبيهات المالك").count(), 0);
      assert.deepEqual(outside, []);
    } finally {
      await browser?.close();
      await new Promise((r) => srv.close(r));
      rmSync(dir, { recursive: true, force: true });
    }
  },
);
