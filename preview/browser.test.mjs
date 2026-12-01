import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { chromium } from "playwright-core";
import { PDFDocument } from "pdf-lib";

const origin = "http://127.0.0.1:4176";

test("isolated Warsha browser journeys", { timeout: 600000 }, async (tests) => {
  const executablePath = process.env.WARSHA_BROWSER_EXECUTABLE;
  const browser = await chromium.launch({
    executablePath,
    args: ["--no-proxy-server", "--disable-background-networking"],
  });
  tests.after(() => browser.close());

  async function visit(viewport, run) {
    const context = await browser.newContext({
      viewport,
      hasTouch: viewport.width < 600,
      serviceWorkers: "block",
    });
    const outside = [];
    const errors = [];
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin === origin) return route.continue();
      outside.push(url.origin);
      return route.abort();
    });
    const page = await context.newPage();
    page.setDefaultTimeout(25000);
    page.on("pageerror", (error) => errors.push(error.message));
    const go = async (path) => {
      const response = await page.goto(origin + path, {
        waitUntil: "domcontentloaded",
      });
      assert.equal(response.status(), 200);
      assert.match(
        response.headers()["content-security-policy"],
        /connect-src 'self'/,
      );
    };
    try {
      await run(page, go);
      assert.deepEqual(outside, []);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
    }
  }

  await tests.test(
    "sales invoice, partial receipt and daily cash closure",
    async () => {
      await visit({ width: 1280, height: 850 }, async (page, go) => {
        const form = (name) =>
          page
            .locator("form")
            .filter({ has: page.getByRole("button", { name, exact: true }) });
        const save = (name) =>
          form(name).getByRole("button", { name, exact: true }).click();
        await go("/treasury?demoRole=owner");
        await page.getByLabel("الرصيد الافتتاحي بالجنيه").fill("0");
        await save("تهيئة الخزنة");
        await page.getByLabel("النقدية الفعلية").waitFor();
        await go("/selling");
        const quote = form("حفظ عرض سعر بيع");
        await quote
          .getByLabel("المشروع", { exact: true })
          .selectOption({ label: "تجهيز معرض الأثاث" });
        const project = await quote
          .getByLabel("المشروع", { exact: true })
          .inputValue();
        await quote
          .getByLabel("اسم العميل عند غيابه عن المشروع")
          .fill("عميل التدريب");
        await quote.getByLabel("رقم عرض السعر").fill("Q-101");
        await quote.getByLabel("المبلغ بالجنيه").fill("200.50");
        await save("حفظ عرض سعر بيع");
        const invoice = form("إصدار فاتورة بيع");
        await invoice
          .getByLabel("عرض السعر", { exact: true })
          .selectOption({ index: 1 });
        await invoice.getByLabel("رقم فاتورة البيع").fill("INV-101");
        await save("إصدار فاتورة بيع");
        async function collect(value, ref) {
          const receipt = form("تحصيل فاتورة بيع");
          await receipt
            .getByLabel("فاتورة البيع", { exact: true })
            .selectOption({ label: "INV-101" });
          await receipt.getByLabel("رقم سند التحصيل").fill(ref);
          await receipt.getByLabel("المبلغ بالجنيه").fill(value);
          await save("تحصيل فاتورة بيع");
        }
        await collect("120.25", "PAY-101");
        await go("/projects?project=" + encodeURIComponent(project));
        const costs = form("تسجيل تكلفة مشروع إضافية");
        await costs.getByLabel("رقم المرجع").fill("C-101");
        await costs.getByLabel("المبلغ بالجنيه").fill("71.25");
        await costs.getByLabel("سبب الحركة").fill("تشغيل");
        await save("تسجيل تكلفة مشروع إضافية");
        const numeric = (s) =>
          s
            .replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660))
            .replace(/٫/g, ".");
        const report = page
          .locator("dl")
          .filter({ hasText: "الربح حسب التكلفة المسجلة" });
        await page.waitForFunction(
          () => document.querySelector("input[name=ref]") !== null,
        );
        assert.match(numeric(await report.innerText()), /129\.25/);
        assert.match(numeric(await report.innerText()), /80\.25/);
        await go("/treasury");
        const cashDate = page.getByLabel("يوم الخزنة");
        const currentDay = await cashDate.inputValue();
        await cashDate.fill("2020-01-01");
        await page.getByText("لتسجيل سند جديد، اختر تاريخ اليوم.").waitFor();
        assert.equal(await form("حفظ سند خزنة").count(), 0);
        assert.equal(await form("إقفال الخزنة").count(), 0);
        await cashDate.fill(currentDay);
        await page.getByLabel("النقدية الفعلية").fill("120");
        await save("إقفال الخزنة");
        await page.getByText("اكتب سبب فرق الجرد.", { exact: true }).waitFor();
        await page.getByLabel("سبب فرق الجرد").fill("فرق عد تجريبي");
        await save("إقفال الخزنة");
        await page.reload();
        await page.getByText(/فرق عد تجريبي/).waitFor();
        assert.equal(await form("حفظ سند خزنة").count(), 0);
        await go("/selling");
        await collect("1", "PAY-102");
        await page
          .getByText("الخزنة مقفلة لهذا اليوم.", { exact: true })
          .waitFor();
      });
    },
  );

  await tests.test("supplier directory and terms survive refresh", async () => {
    await visit({ width: 390, height: 800 }, async (page, go) => {
      const btn = (name) => page.getByRole("button", { name, exact: true });
      await go("/suppliers?demoRole=owner");
      await page.getByLabel("اسم المورد").fill("ألواح المعاينة");
      await page.getByLabel("عنوان المورد").fill("العبور");
      await page.getByLabel("ما يبيعه المورد").fill("مستلزمات نجارة");
      await page.getByLabel("الخامات التي يورّدها").fill("خشب زان");
      await page.getByLabel("شروط السداد").fill("٣٠ يوم");
      await btn("إضافة مورد").click();
      await page.getByText("٣٠ يوم").waitFor();
      await page.reload();
      await page.getByLabel("بحث عن مورد").fill("الواح");
      await page.getByRole("heading", { name: "ألواح المعاينة" }).waitFor();
      for (const value of ["العبور", "مستلزمات نجارة", "خشب زان"]) {
        await page.getByLabel("بحث عن مورد").fill(value);
        await page.getByText(value, { exact: true }).waitFor();
      }
      await btn("تعديل المورد").click();
      assert.equal(
        await page.getByLabel("عنوان المورد").inputValue(),
        "العبور",
      );
      await page.getByLabel("عنوان المورد").fill("العاشر من رمضان");
      await page.getByLabel("ما يبيعه المورد").fill("ألواح وقشرة");
      await page.getByLabel("الخامات التي يورّدها").fill("زان وأرو");
      await btn("حفظ بيانات المورد").click();
      await page.reload();
      await page.getByLabel("بحث عن مورد").fill("أرو");
      for (const value of [
        "العاشر من رمضان",
        "ألواح وقشرة",
        "زان وأرو",
        "٣٠ يوم",
      ]) {
        await page.getByText(value, { exact: true }).waitFor();
      }
      assert.equal(
        await page.getByRole("link", { name: "حساب جوتن" }).count(),
        0,
      );
      await go("/purchases");
      await page.getByLabel("رقم أمر الشراء").fill("PO-1");
      await page
        .getByLabel("المورد", { exact: true })
        .selectOption({ label: "ألواح المعاينة" });
      await page
        .getByLabel("المشروع", { exact: true })
        .selectOption({ label: "تجهيز معرض الأثاث" });
      await page.getByLabel("الصنف المطلوب").fill("لوح");
      await page.getByLabel("الكمية المطلوبة").fill("20");
      await btn("إنشاء أمر شراء").click();
      await page.getByLabel("رقم إذن الاستلام").fill("R1");
      await page.getByLabel("الكمية المستلمة").fill("12");
      await btn("تسجيل استلام").click();
      await page.getByText("مطلوب 20، مستلم 12، متبقي 8").waitFor();
      await page.getByLabel("رقم إذن الاستلام").fill("R2");
      await page.getByLabel("الكمية المستلمة").fill("9");
      await btn("تسجيل استلام").click();
      await page.getByText("الكمية تتجاوز المتبقي للاستلام.").waitFor();
      await page.getByLabel("رقم الفاتورة").fill("INV-1");
      await page.getByLabel("قيمة الفاتورة بالجنيه").fill("800.50");
      await btn("ربط فاتورة").click();
      await page.reload();
      await page.getByText(/INV-1/).waitFor();
      const ordersSearch = page.getByRole("searchbox", {
        name: "بحث في أوامر الشراء والفواتير",
      });
      await ordersSearch.fill("missing-order");
      await page.getByText("لا توجد نتائج مطابقة.", { exact: true }).waitFor();
      await ordersSearch.fill("INV-1");
      await page.getByRole("heading", { name: /PO-1/ }).waitFor();
      await go("/treasury");
      await page.getByLabel("الرصيد الافتتاحي بالجنيه").fill("1200");
      await btn("تهيئة الخزنة").click();
      await page.getByLabel("الفاتورة المستحقة").selectOption({ index: 1 });
      await page.getByLabel("مرجع السداد").fill("PAY-1");
      await page.getByLabel("قيمة السداد بالجنيه").fill("300.25");
      await btn("سداد فاتورة مورد").click();
      await page.reload();
      await page.getByText(/رصيد آخر اليوم.*899.75/).waitFor();
      const cashSearch = page.getByRole("searchbox", {
        name: "بحث في حركات اليوم",
      });
      await cashSearch.fill("missing-entry");
      await page.getByText("لا توجد نتائج مطابقة.", { exact: true }).waitFor();
      await page.getByText(/رصيد آخر اليوم.*899.75/).waitFor();
      await cashSearch.fill("PAY-1");
      await page.locator("article").filter({ hasText: "PAY-1" }).waitFor();
      await go("/suppliers");
      const supplierCard = page
        .locator("article")
        .filter({ hasText: "ألواح المعاينة" });
      await supplierCard.getByText("كشف فواتير المورد").click();
      await supplierCard.getByText(/المتبقي من الفواتير.*500.25/).waitFor();
      await supplierCard.getByText(/PAY-1/).waitFor();
      await go("/customers");
      await page
        .locator("summary")
        .filter({ hasText: "التحصيل في الخزنة" })
        .first()
        .click();
      await page.getByLabel("مرجع التحصيل").fill("CASH-1");
      await page.getByLabel("المبلغ المحصّل بالجنيه").fill("100.10");
      await btn("تسجيل تحصيل").click();
      await page
        .getByText(/CASH-1.*100.10/)
        .first()
        .waitFor();
      await go("/treasury");
      await page.getByText(/رصيد آخر اليوم.*999.85/).waitFor();
      await go("/cost-materials");
      await btn("خامة جديدة").click();
      await page.getByLabel("اسم الخامة").fill("خشب تجريبي");
      await page.getByLabel("سعر الوحدة ج.م").fill("25");
      await btn("حفظ الخامة").click();
      await page.getByLabel("خامة العرض").selectOption({ index: 1 });
      await page
        .getByLabel("مورد العرض")
        .selectOption({ label: "ألواح المعاينة" });
      await page.getByLabel("مرجع العرض").fill("QUOTE-1");
      await page.getByLabel("مدة التوريد بالأيام").fill("3");
      await page.getByLabel("عدد العبوات").fill("2");
      await page.getByLabel("الكمية بوحدة الخامة في كل عبوة").fill("5");
      await page.getByLabel("إجمالي ثمن البضاعة بالجنيه").fill("190");
      await page.getByLabel("إجمالي النقل بالجنيه").fill("10");
      await btn("حفظ عرض مورد").click();
      await page.getByText(/سعر الوحدة بالنقل.*20/).waitFor();
      await btn("مراجعة اعتماد العرض").click();
      await page.getByText(/سعر الوحدة الحالي.*25/).waitFor();
      await btn("اعتماد سعر الوحدة").click();
      await page.getByText("تم اعتماد سعر الوحدة.").waitFor();
      await page.reload();
      await btn("مراجعة اعتماد العرض").click();
      await page.getByText(/سعر الوحدة الحالي.*20/).waitFor();
      await go("/price-list");
      await page.getByText("بطاقات مواصفات المنتجات", { exact: true }).click();
      await page.getByLabel("القطعة الأساسية").selectOption("1");
      await page.getByLabel("كود النسخة").fill("W-TEST");
      await page.getByLabel("المقاسات والوحدة").fill("120 cm");
      await page.getByLabel("التشطيب", { exact: true }).fill("مطفي");
      await btn("حفظ نسخة منتج").click();
      await page.getByText(/W-TEST · Concertina/).waitFor();
      await go("/projects");
      await btn("إضافة مشروع").click();
      await page
        .getByLabel("اسم المشروع", { exact: true })
        .fill("مشروع مواصفات");
      const today = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Africa/Cairo",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());
      await page.getByLabel("تاريخ التسليم").fill(today);
      await btn("إضافة قطعة").click();
      await page.locator("#piece-0").selectOption("1");
      await page
        .getByRole("combobox", { name: "نسخة المنتج" })
        .selectOption({ index: 1 });
      await page.locator("#src-0").selectOption("unknown");
      await btn("مراجعة التكلفة قبل الحفظ").click();
      await btn("حفظ الإصدار 1").click();
      await page.getByRole("heading", { name: "مشروع مواصفات" }).waitFor();
      await page.reload();
      await page.getByText("W-TEST · 120 cm · مطفي", { exact: true }).waitFor();
      await go("/administration");
      const search = page.getByLabel("بحث بالمشروع أو المرجع أو الموظف");
      await search.fill("PAY-1");
      const paymentLink = page.getByRole("link", { name: /PAY-1/ });
      await paymentLink.click();
      await page.waitForFunction(() => {
        const row = document.getElementById(location.hash.slice(1));
        if (!row) return false;
        const b = row.getBoundingClientRect();
        return (
          row.innerText.includes("PAY-1") && b.top < innerHeight && b.bottom > 0
        );
      });
      await go("/owner-dashboard");
      const section = page.locator("section").filter({
        has: page.getByRole("heading", { name: "متابعة اليوم", exact: true }),
      });
      await section.getByRole("link", { name: /INV-1.*500.25/ }).waitFor();
      await section.getByRole("link", { name: /مشروع مواصفات/ }).waitFor();
      await section.getByRole("link", { name: /PO-1.*8/ }).click();
      await page.getByRole("heading", { name: /PO-1/ }).waitFor();
    });
  });

  await tests.test(
    "owner sections fit mobile and English desktop",
    async () => {
      const routes = [
        "owner-dashboard",
        "team",
        "customers",
        "projects",
        "suppliers",
        "cost-materials",
        "price-list",
        "purchases",
        "treasury",
        "selling",
        "administration",
      ];
      for (const [width, language] of [
        [320, "ar"],
        [390, "ar"],
        [1280, "en"],
      ]) {
        await visit({ width, height: 800 }, async (page, go) => {
          await page.addInitScript(
            (lang) => localStorage.setItem("warsha-language", lang),
            language,
          );
          const failed = [];
          page.on("response", (r) => {
            if (r.status() >= 500) failed.push(r.url());
          });
          for (const route of routes) {
            await go("/" + route + "?demoRole=owner");
            await page.locator("main h1").waitFor();
            if (route === "selling") {
              await page
                .getByRole("heading", {
                  name: language === "ar" ? "البيع" : "Sales",
                  exact: true,
                  level: 1,
                })
                .waitFor();
            }
            await page.waitForFunction(
              () =>
                document.documentElement.lang ===
                localStorage.getItem("warsha-language"),
            );
            assert.ok(
              await page.evaluate(
                () => document.documentElement.scrollWidth <= innerWidth + 1,
              ),
              route + " overflows at " + width,
            );
          }
          assert.deepEqual(failed, []);
        });
      }
    },
  );

  await tests.test(
    "Jotun payment, duplicate refusal and reversal reconcile with cash",
    async () => {
      await visit({ width: 1280, height: 800 }, async (page, go) => {
        const button = (name) =>
          page.getByRole("button", { name, exact: true });
        await go("/treasury?demoRole=owner");
        await page.getByLabel("الرصيد الافتتاحي بالجنيه").fill("1000");
        await button("تهيئة الخزنة").click();
        await go("/projects/jotun-account");
        const day = await page.locator("#open-date").getAttribute("max");
        await page.locator("#open-date").fill(day);
        await page.locator("#open-amount").fill("0");
        await button("مراجعة الرصيد الافتتاحي").click();
        await button("تأكيد التسجيل").click();
        for (const [kind, reference, value] of [
          ["invoice", "INV-J1", "350"],
          ["payment", "PAY-J1", "100.25"],
        ]) {
          await page.locator("#entry-kind").selectOption(kind);
          await page.locator("#entry-ref").fill(reference);
          await page.locator("#entry-date").fill(day);
          await page.locator("#entry-amount").fill(value);
          if (kind === "payment") {
            await page.evaluate(async () => {
              const { externalSupabase } = await import("/preview/backend.ts");
              const rpc = externalSupabase.rpc.bind(externalSupabase);
              window.paymentAttempts = [];
              externalSupabase.rpc = (name, params) => {
                if (name !== "supplier_record") return rpc(name, params);
                window.paymentAttempts.push(structuredClone(params));
                return Promise.resolve(rpc(name, params)).then((result) => {
                  if (window.paymentAttempts.length === 1 && !result.error)
                    throw new Error("Lost payment response");
                  return result;
                });
              };
            });
          }
          await button("مراجعة الحركة").click();
          await button("تأكيد التسجيل").click();
          if (kind === "payment") {
            await button("إعادة محاولة الطلب نفسه").click();
            await page
              .getByText("سبق تسجيل هذه الحركة؛ لم تُكرَّر.", { exact: true })
              .waitFor({ timeout: 7000 });
            const attempts = await page.evaluate(() => window.paymentAttempts);
            assert.equal(attempts.length, 2);
            assert.deepEqual(attempts[0], attempts[1]);
          }
          const entry = page.getByRole("row").filter({ hasText: reference });
          await entry.waitFor();
          assert.equal(await entry.count(), 1);
        }
        const entrySearch = page.getByRole("searchbox", {
          name: "بحث في الحركات المعروضة",
        });
        await entrySearch.fill("PAY-J1");
        assert.equal(
          await page.getByRole("row").filter({ hasText: "INV-J1" }).count(),
          0,
        );
        await page.getByRole("row").filter({ hasText: "PAY-J1" }).waitFor();
        await entrySearch.fill("");
        await page.getByRole("row").filter({ hasText: "INV-J1" }).waitFor();
        await go("/treasury");
        await page.getByText(/رصيد آخر اليوم.*899.75/).waitFor();
        const form = page.getByRole("form", { name: "حفظ سند خزنة" });
        await form.getByLabel("نوع السند").selectOption("expense");
        await form.getByLabel("رقم السند").fill("PAY-J1");
        await form.getByLabel("المبلغ بالجنيه").fill("1");
        await form.getByLabel("سبب الحركة").fill("اختبار تكرار");
        await button("حفظ سند خزنة").click();
        await page.getByText("رقم السند مستخدم بالفعل.").waitFor();
        await form.getByLabel("رقم السند").fill("TOO-LARGE");
        await form.getByLabel("المبلغ بالجنيه").fill("900");
        await button("حفظ سند خزنة").click();
        await page.getByText("الرصيد المتاح لا يكفي أو يتجاوز الحد.").waitFor();
        await go("/projects/jotun-account");
        await page
          .getByRole("row")
          .filter({ hasText: "PAY-J1" })
          .getByRole("button")
          .click();
        await page.locator("#reverse-reason").fill("تصحيح دفعة تجريبية");
        await button("مراجعة العكس").click();
        await button("تأكيد التسجيل").click();
        await page.getByText("تم التسجيل.", { exact: true }).waitFor();
        await go("/treasury");
        await page.getByText(/رصيد آخر اليوم.*1[,٬]?000/).waitFor();
        await go("/suppliers");
        await page.getByText("كشف فواتير المورد", { exact: true }).click();
        await page.getByText(/سداد مورد.*PAY-J1.*خصم.*100.25/).waitFor();
        await page.getByText(/عكس حركة.*إيداع.*100.25/).waitFor();
        await page.getByText(/المتبقي من الفواتير.*350/).waitFor();
      });
    },
  );

  await tests.test(
    "product photos open by touch and keyboard and restore focus",
    async () => {
      for (const width of [320, 1280])
        await visit({ width, height: 800 }, async (page, go) => {
          await go("/price-list?demoRole=owner");
          const photo = page.getByRole("button", {
            name: "تكبير صورة Concertina Wall",
            exact: true,
          });
          const thumbnail = await photo.boundingBox();
          if (width === 320) await photo.tap();
          else {
            await photo.focus();
            await photo.press("Enter");
          }
          const dialog = page.getByRole("dialog", { name: "Concertina Wall" }),
            image = dialog.getByRole("img", { name: "Concertina Wall" });
          await image.waitFor();
          await page.waitForFunction(
            () =>
              document.querySelector('[role="dialog"] img')?.naturalWidth > 0,
          );
          const natural = await image.evaluate((el) => [
            el.naturalWidth,
            el.naturalHeight,
          ]);
          const size = () =>
            image.evaluate((el) => ({
              width: el.clientWidth,
              height: el.clientHeight,
            }));
          const box = await size();
          assert.ok(
            box.width <= natural[0] + 1 && box.height <= natural[1] + 1,
          );
          assert.ok(box.width > thumbnail.width);
          await dialog.getByRole("button", { name: "ملء مساحة العرض" }).click();
          const fitted = await size();
          assert.ok(fitted.width > box.width && fitted.height > box.height);
          await dialog
            .getByRole("button", { name: "العودة لحجم العرض الطبيعي" })
            .click();
          assert.equal((await size()).width, box.width);
          assert.ok(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
          );
          if (width === 320)
            await dialog.getByRole("button", { name: "إغلاق" }).click();
          else await page.keyboard.press("Escape");
          await dialog.waitFor({ state: "hidden" });
          assert.equal(
            await photo.evaluate((el) => el === document.activeElement),
            true,
          );
          if (width === 1280) {
            await page
              .getByText("بطاقات مواصفات المنتجات", { exact: true })
              .click();
            for (const [sourceWidth, displayedWidth] of [
              [1200, 1200],
              [2400, 1600],
            ]) {
              const code = "PHOTO-" + sourceWidth;
              const png = await page.evaluate((width) => {
                const canvas = document.createElement("canvas");
                canvas.width = width;
                canvas.height = width / 2;
                const ctx = canvas.getContext("2d");
                ctx.fillStyle = "#caa264";
                ctx.fillRect(0, 0, width, width / 2);
                return canvas.toDataURL("image/png").split(",")[1];
              }, sourceWidth);
              await page.getByLabel("القطعة الأساسية").selectOption("1");
              await page.getByLabel("كود النسخة").fill(code);
              await page.getByLabel("المقاسات والوحدة").fill("120 cm");
              await page.getByLabel("التشطيب", { exact: true }).fill("مطفي");
              const upload = page.getByLabel("صورة النسخة (اختياري)");
              await upload.setInputFiles({
                name: code + ".png",
                mimeType: "image/png",
                buffer: Buffer.from(png, "base64"),
              });
              await page.waitForFunction(
                () =>
                  !document.querySelector(
                    'input[type="file"][accept="image/png,image/jpeg"]',
                  ).disabled,
              );
              await page.getByRole("button", { name: "حفظ نسخة منتج" }).click();
              const name = "Concertina Wall · " + code;
              const trigger = page.getByRole("button", {
                name: "تكبير صورة " + name,
              });
              await trigger.waitFor();
              await page.reload();
              await page
                .getByText("بطاقات مواصفات المنتجات", { exact: true })
                .click();
              await trigger.click();
              const popup = page.getByRole("dialog", { name }),
                picture = popup.getByRole("img", { name });
              await page.waitForFunction(
                () =>
                  document.querySelector('[role="dialog"] img')?.naturalWidth >
                  0,
              );
              assert.deepEqual(
                await picture.evaluate((el) => [
                  el.naturalWidth,
                  el.naturalHeight,
                ]),
                [displayedWidth, displayedWidth / 2],
              );
              if (sourceWidth === 1200)
                assert.equal(
                  await picture.getAttribute("src"),
                  "data:image/png;base64," + png,
                );
              await popup.getByRole("button", { name: "إغلاق" }).click();
            }
          }
        });
    },
  );

  await tests.test(
    "health endpoint responds and paid API routes are blocked",
    async () => {
      const response = await fetch(`${origin}/healthz`);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { status: "ok" });
      assert.match(response.headers.get("cache-control"), /no-store/);
      assert.equal(
        (await fetch(`${origin}/api/pdf-analysis`, { method: "POST" })).status,
        404,
      );
      assert.equal(
        (await fetch(`${origin}/healthz`, { method: "POST" })).status,
        405,
      );
      const manifest = JSON.parse(
        await readFile(
          new URL(
            "../src/assets/price-list/product-01.png.asset.json",
            import.meta.url,
          ),
          "utf8",
        ),
      );
      const photo = await fetch(origin + manifest.url);
      assert.equal(photo.status, 200);
      assert.match(photo.headers.get("content-type"), /image\/jpeg/);
      assert.ok((await photo.arrayBuffer()).byteLength > 0);
    },
  );

  await tests.test(
    "admin invitation requires confirmation and preserves viewer access",
    async () => {
      await visit({ width: 1280, height: 790 }, async (page, go) => {
        const email = "invite-ci@fixture.invalid";
        const password = "Local-test-only-47!";
        const click = (name) =>
          page.getByRole("button", { name, exact: true }).click();
        const fill = (name, value) =>
          page.getByLabel(name, { exact: true }).fill(value);
        const selectSignup = () => click("حساب جديد");
        const login = async () => {
          await fill("البريد الإلكتروني", email);
          await fill("كلمة المرور", password);
          await click("تسجيل الدخول");
        };

        await go("/team?demoRole=admin");
        await page.getByRole("button", { name: "نسخ رابط التسجيل" }).waitFor();
        await fill("بريد الموظف", email);
        await page
          .getByLabel("دور الدعوة", { exact: true })
          .selectOption("viewer");
        await click("تسجيل الدعوة");
        await page.getByText(/سُجّلت الدعوة/).waitFor();
        await click("تسجيل الخروج");
        await selectSignup();
        await fill("البريد الإلكتروني", email);
        await fill("كلمة المرور", password);
        await fill("تأكيد كلمة المرور", password);
        await click("إنشاء الحساب");
        await page
          .getByRole("heading", { name: "تحقق من بريدك الإلكتروني" })
          .waitFor();
        await click("العودة");
        await click("دخول");
        await login();
        await page
          .getByRole("alert")
          .getByText("أكّد بريدك الإلكتروني أولاً")
          .waitFor();
        assert.equal(
          await page.evaluate(
            async (address) =>
              (await import("/preview/backend.ts")).confirmPreviewEmail(
                address,
              ),
            email,
          ),
          true,
        );
        await login();
        await page
          .getByRole("heading", { name: "حساب الموظف", exact: true })
          .waitFor();
        assert.deepEqual(
          await page
            .getByRole("navigation", { name: "القائمة الرئيسية" })
            .getByRole("link")
            .allTextContents(),
          ["نظرة عامة"],
        );
        for (const path of [
          "/price-list",
          "/projects",
          "/team",
          "/owner-dashboard",
          "/audit",
        ]) {
          await go(path);
          await page.getByRole("alert").waitFor();
        }
      });
    },
  );

  await tests.test(
    "owner can invite and revoke, other staff cannot issue invitations",
    async () => {
      await visit({ width: 1280, height: 790 }, async (page, go) => {
        await go("/team?demoRole=owner");
        await page
          .getByLabel("بريد الموظف")
          .fill("owner-invite-ci@fixture.invalid");
        await page.getByRole("button", { name: "تسجيل الدعوة" }).click();
        await page.getByText(/سُجّلت الدعوة/).waitFor();
        await page.reload();
        await page
          .getByText("owner-invite-ci@fixture.invalid", { exact: true })
          .waitFor();
        await page.getByRole("button", { name: "إلغاء الدعوة" }).click();
        await page.getByText("لا توجد دعوات معلّقة.").waitFor();
        for (const role of [
          "manager",
          "accountant",
          "auditor",
          "viewer",
          "warehouse",
          "factory",
          "guest",
        ]) {
          await go("/team?demoRole=" + role);
          if (role === "guest")
            await page.getByRole("heading", { name: "حسابك جاهز" }).waitFor();
          else await page.getByRole("alert").waitFor();
          assert.equal(
            await page.getByRole("button", { name: "تسجيل الدعوة" }).count(),
            0,
          );
          const denied = await page.evaluate(async () => {
            const { externalSupabase, previewCompanyId } =
              await import("/preview/backend.ts");
            const result = await externalSupabase.rpc("invite_member", {
              _company: previewCompanyId,
              _email: "restricted@fixture.invalid",
              _role: "viewer",
            });
            return Boolean(result.error);
          });
          assert.equal(denied, true, role);
        }
        const signup = await page.evaluate(async () => {
          const { externalSupabase } = await import("/preview/backend.ts");
          return externalSupabase.auth.signUp({
            email: "viewer@fixture.invalid",
            password: "Local-test-only-47!",
          });
        });
        assert.equal(signup.error?.code, "hook_rejected");
      });
    },
  );

  await tests.test(
    "employee demo records persist per employee and pay month",
    async () => {
      await visit({ width: 390, height: 800 }, async (page, go) => {
        const button = (name) =>
          page.getByRole("button", { name, exact: true });
        const employee = async () =>
          page
            .getByLabel("اختر الموظف")
            .selectOption(
              await page
                .getByRole("option", { name: /viewer@fixture.invalid/ })
                .getAttribute("value"),
            );
        await go("/team?demoRole=owner");
        await button("وظيفة الموظف").click();
        await employee();
        await page
          .getByLabel("اسم الموظف", { exact: true })
          .fill("موظف تجريبي");
        await page.getByLabel("كود الموظف").fill("E012");
        await page.getByLabel("المسمى الوظيفي").fill("مشرف تجريبي");
        await button("حفظ").click();
        await page.getByText("تم الحفظ.", { exact: true }).waitFor();
        await button("دليل الموظفين").click();
        await page.getByLabel("بحث بالاسم أو الكود أو الوظيفة").fill("E012");
        await button("موظف تجريبي").click();
        await button("حضور وانصراف").click();
        await button("تسجيل حضور").click();
        await button("تسجيل انصراف").click();
        await button("تسجيل حضور").waitFor();
        await button("تصحيح الوردية").click();
        const before = await page
          .getByLabel("وقت الحضور بالقاهرة")
          .inputValue();
        await page
          .getByLabel("وقت الحضور بالقاهرة")
          .fill(
            new Date(Date.parse(before + ":00Z") - 60000)
              .toISOString()
              .slice(0, 16),
          );
        await page.getByLabel("سبب التصحيح").fill("تصحيح تجريبي");
        await button("حفظ التصحيح").click();
        await page.getByText(/owner@fixture.invalid.*تصحيح تجريبي/).waitFor();
        await button("كشف الحضور اليومي").click();
        await page.getByText("لا يوجد حضور مسجّل", { exact: true }).waitFor();
        await button("موظف تجريبي").click();
        for (const [section, amount] of [
          ["المرتب", "6000.25"],
          ["البونص", "350.50"],
        ]) {
          await button(section).click();
          await page.getByLabel("شهر الاستحقاق").fill("2026-11");
          if (section === "البونص") {
            await page.getByLabel("تاريخ المكافأة").fill("2026-11-15");
            await page.getByLabel("سبب المكافأة").fill("اكتمال المشروع");
          }
          await page.getByLabel("المبلغ بالجنيه").fill(amount);
          await button("حفظ").click();
          await page
            .getByText(
              section === "البونص" ? /اكتمال المشروع/ : /المبلغ المحفوظ/,
            )
            .waitFor();
        }
        await button("كشف المرتبات الشهري").click();
        await page.getByLabel("شهر الاستحقاق").fill("2026-11");
        await page.getByText(/6,350.75/).waitFor();
        await go("/treasury");
        await page.getByLabel("الرصيد الافتتاحي بالجنيه").fill("10000");
        await button("تهيئة الخزنة").click();
        await page.getByText(/رصيد آخر اليوم/).waitFor();
        await go("/team");
        await button("كشف المرتبات الشهري").click();
        await page.getByLabel("شهر الاستحقاق").fill("2026-11");
        const payrollRow = page
          .locator("li")
          .filter({ has: button("موظف تجريبي") })
          .filter({ hasText: "السلف القائمة" });
        await payrollRow.locator("summary").click();
        const payrollKind = payrollRow.getByRole("combobox");
        for (const [kind, ref, v] of [
          ["advance", "ADV-1", "500"],
          ["recovery", "BACK-1", "100"],
          ["salary", "SAL-1", "400"],
          ["bonus", "BON-1", ""],
        ]) {
          await payrollKind.selectOption(kind);
          await payrollRow.getByLabel("رقم سند الموظف").fill(ref);
          if (kind === "advance" || kind === "recovery")
            await payrollRow.getByLabel("المبلغ بالجنيه").fill(v);
          if (kind === "salary")
            await payrollRow.getByLabel("خصم سلفة من الاستحقاق").fill(v);
          await payrollRow
            .getByRole("button", { name: "تأكيد حركة الموظف" })
            .click();
        }
        await go("/treasury");
        await page.getByText(/رصيد آخر اليوم.*3,649.25/).waitFor();
        await go("/team");
        await button("وظيفة الموظف").click();
        await employee();
        await button("رفع المستندات").click();
        await page.getByLabel("نوع المستند").selectOption("عقد");
        await page.getByLabel("تاريخ الانتهاء (اختياري)").fill("2027-01-31");
        const bytes = Buffer.from(
          "%PDF-1.4\n% synthetic attachment for download test\n%%EOF",
        );
        await page.locator("input[type=file]").setInputFiles({
          name: "sample.pdf",
          mimeType: "application/pdf",
          buffer: bytes,
        });
        const [download] = await Promise.all([
          page.waitForEvent("download"),
          button("sample.pdf").click(),
        ]);
        assert.deepEqual(await readFile(await download.path()), bytes);
        await page.getByText(/ينتهي في 2027-01-31/).waitFor();
        await button("تعديل التصنيف").click();
        const editDocument = page
          .locator("form")
          .filter({ has: button("حفظ التصنيف") });
        await editDocument.getByLabel("نوع المستند").selectOption("شهادة");
        await button("حفظ التصنيف").click();
        await button("حفظ التصنيف").waitFor({ state: "hidden" });
        await page.getByLabel("تصفية المستندات").selectOption("عقد");
        assert.equal(await button("sample.pdf").count(), 0);
        await page.getByLabel("تصفية المستندات").selectOption("شهادة");
        await button("sample.pdf").waitFor();
        await page.reload();
        await button("المرتب").click();
        await employee();
        await page.getByLabel("شهر الاستحقاق").fill("2026-11");
        await page.getByText(/المبلغ المحفوظ/).waitFor();
        assert.equal(
          await page.getByLabel("المبلغ بالجنيه").inputValue(),
          "6000.25",
        );
        await page.getByLabel("شهر الاستحقاق").fill("2026-12");
        await page.getByLabel("المبلغ بالجنيه").waitFor();
        assert.equal(await page.getByLabel("المبلغ بالجنيه").inputValue(), "");
        await button("وظيفة الموظف").click();
        assert.equal(
          await page.getByLabel("المسمى الوظيفي").inputValue(),
          "مشرف تجريبي",
        );
        await page
          .getByLabel("اختر الموظف")
          .selectOption({ label: "owner@fixture.invalid" });
        assert.equal(await page.getByLabel("المسمى الوظيفي").inputValue(), "");
        await page.getByLabel("كود الموظف").fill("e012");
        await button("حفظ").click();
        await page.getByText("كود الموظف مستخدم بالفعل.").waitFor();
        await go("/team?demoRole=admin");
        await button("إضافة موظف").waitFor();
        assert.equal(await button("المرتب").count(), 0);
        assert.equal(await button("البونص").count(), 0);
        assert.equal(await button("كشف المرتبات الشهري").count(), 0);
      });
    },
  );

  await tests.test(
    "owner can add, find and edit local customers and retrieve their files",
    async () => {
      await visit({ width: 320, height: 710 }, async (page, go) => {
        const button = (name) =>
          page.getByRole("button", { name, exact: true });
        const search = page.getByRole("main").getByRole("searchbox");
        const dialog = page.getByRole("dialog");
        await go("/customers?demoRole=owner");
        await page
          .getByRole("heading", { name: "جوتن", exact: true })
          .waitFor();
        await button("تعديل بيانات العميل").click();
        assert.equal(
          await dialog.getByLabel("اسم العميل").inputValue(),
          "جوتن",
        );
        assert.equal(await dialog.getByLabel("الحساب البنكي").inputValue(), "");
        await dialog.getByLabel("العنوان").fill("عنوان تجريبي لجوتن");
        await button("حفظ").click();
        await page.getByText("عنوان تجريبي لجوتن", { exact: true }).waitFor();
        await button("إضافة عميل").click();
        assert.equal(await button("حفظ").isDisabled(), true);
        await dialog.getByLabel("اسم العميل").fill("أثاث المعاينة");
        await dialog.getByLabel("العنوان").fill("عنوان تجريبي");
        await dialog.getByLabel("رقم التليفون").fill("0100 000 0000");
        await dialog.getByLabel("الحساب البنكي").fill("0000123");
        const bytes = Buffer.from("Warsha synthetic customer attachment");
        await dialog.getByLabel("رفع ملف").setInputFiles({
          name: "sample.txt",
          mimeType: "text/plain",
          buffer: bytes,
        });
        await button("حفظ").click();
        await page.getByText("تم حفظ بيانات العميل.").waitFor();
        await page.reload();
        await search.fill("اثاث");
        await page.getByRole("heading", { name: "أثاث المعاينة" }).waitFor();
        assert.equal(
          await page.getByRole("heading", { name: "جوتن" }).count(),
          0,
        );
        await search.fill("٠١٠٠٠٠٠٠٠٠٠");
        await page.getByText("0000123", { exact: true }).waitFor();
        const [download] = await Promise.all([
          page.waitForEvent("download"),
          button("sample.txt").click(),
        ]);
        assert.deepEqual(await readFile(await download.path()), bytes);
        await search.fill("missing");
        await page.getByText("لا يوجد عميل يطابق البحث.").waitFor();
        await search.fill("Jotun");
        await page.getByText("عنوان تجريبي لجوتن", { exact: true }).waitFor();
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          true,
        );
        await button("Switch to English").click();
        await page.getByRole("heading", { name: "Jotun" }).waitFor();
        await button("Add customer").waitFor();
        await go("/customers?demoRole=viewer");
        await page
          .getByText("The menu shows the sections your account can access.", {
            exact: true,
          })
          .waitFor();
        assert.equal(
          await page.getByRole("main").getByRole("searchbox").count(),
          0,
        );
      });
    },
  );

  await tests.test(
    "customer contacts, follow-ups, delivery sites, duplicates and project summary",
    async () => {
      await visit({ width: 390, height: 790 }, async (page, go) => {
        const button = (name) =>
          page.getByRole("button", { name, exact: true });
        const dialog = page.getByRole("dialog");
        const card = page.getByRole("listitem").filter({
          has: page.getByRole("heading", { name: "جوتن", exact: true }),
        });
        const today = new Intl.DateTimeFormat("en-CA", {
          timeZone: "Africa/Cairo",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date());
        await go("/customers?demoRole=owner");
        await card.getByRole("button", { name: "جهات الاتصال" }).click();
        await button("إضافة جهة اتصال").click();
        await dialog.getByLabel("اسم جهة الاتصال").fill("سلمى");
        await dialog.getByLabel("وظيفة جهة الاتصال").fill("الحسابات");
        await dialog.getByLabel("تليفون جهة الاتصال").fill("01000000000");
        await button("إضافة جهة اتصال").click();
        await dialog.getByLabel("اسم جهة الاتصال").nth(1).fill("حسن");
        await dialog.getByRole("button", { name: "سجل المتابعات" }).click();
        await button("إضافة متابعة").click();
        await dialog.getByLabel("ملخص الاتفاق").fill("مراجعة عينة");
        await dialog.getByLabel("مسؤول المتابعة").fill("سارة");
        await dialog.getByLabel("موعد المتابعة").fill(today);
        await dialog
          .getByRole("button", { name: "عناوين الفواتير والتسليم" })
          .click();
        await dialog.getByLabel("عنوان الفواتير").fill("مكتب تجريبي");
        for (const [i, site] of ["فرع أول", "فرع ثان"].entries()) {
          await button("إضافة موقع تسليم").click();
          await dialog.getByLabel("اسم موقع التسليم").nth(i).fill(site);
          await dialog
            .getByLabel("عنوان موقع التسليم")
            .nth(i)
            .fill("بوابة " + (i + 1));
        }
        await button("حفظ").click();
        await card.getByText("سلمى").waitFor();
        await page.reload();
        await page.getByLabel("متابعات اليوم").check();
        await card.getByText("سلمى").waitFor();
        await card.getByRole("button", { name: "سجل المتابعات" }).click();
        await dialog.getByLabel("تمت المتابعة").check();
        await button("حفظ").click();
        await page.getByText("لا يوجد عميل يطابق البحث.").waitFor();
        await page.getByLabel("متابعات اليوم").uncheck();
        await button("إضافة عميل").click();
        await dialog.getByLabel("اسم العميل").fill("الفرع الجديد");
        await dialog.getByLabel("رقم التليفون").fill("+20 1000000000");
        await dialog
          .getByText("يوجد عميل باسم مشابه أو بنفس التليفون")
          .waitFor();
        assert.equal(await button("حفظ").isEnabled(), false);
        await dialog.getByLabel("رقم التليفون").fill("");
        await dialog.getByLabel("اسم العميل").fill("جُوتن فرع المعاينة");
        await dialog.getByLabel("راجعت البيانات وأريد إضافة سجل مستقل").check();
        await button("حفظ").click();
        await page
          .getByRole("heading", { name: "جُوتن فرع المعاينة" })
          .waitFor();
        await card.getByRole("link", { name: "مشاريع العميل" }).click();
        await button("إضافة مشروع").click();
        await page
          .getByLabel("اسم المشروع", { exact: true })
          .fill("ستاند تسليم تجريبي");
        await page
          .getByLabel("موقع تسليم المشروع")
          .selectOption("فرع ثان · بوابة 2");
        await page.getByLabel("تاريخ التسليم").fill(today);
        await button("إضافة قطعة").click();
        await page.locator("#piece-0").selectOption("27");
        await page.getByLabel("مصدر التكلفة").selectOption("declared_pdf");
        await button("مراجعة التكلفة قبل الحفظ").click();
        await button("حفظ الإصدار 1").click();
        await page
          .getByRole("heading", { name: "ستاند تسليم تجريبي" })
          .waitFor();
        await page.getByText("فرع ثان · بوابة 2", { exact: true }).waitFor();
        await go("/customers");
        await card.getByRole("link", { name: /ستاند تسليم تجريبي/ }).waitFor();
        assert.match(await card.innerText(), /مشاريع مفتوحة\s*·\s*1/);
        await card.getByRole("link", { name: /ستاند تسليم تجريبي/ }).click();
        await button("تعديل كإصدار جديد").click();
        await page.getByLabel("حالة المشروع").selectOption("تم التسليم");
        await button("مراجعة التكلفة قبل الحفظ").click();
        await button("حفظ الإصدار 2").click();
        await page
          .getByRole("heading", { name: "ستاند تسليم تجريبي" })
          .waitFor();
        await go("/customers");
        await card.getByText(/لا يوجد موعد قادم/).waitFor();
        assert.match(await card.innerText(), /مشاريع مفتوحة\s*·\s*0/);
      });
    },
  );

  await tests.test(
    "project repricing requires review and a lost save response replays one committed revision",
    async () => {
      await visit({ width: 1280, height: 800 }, async (page, go) => {
        const button = (name) =>
          page.getByRole("button", { name, exact: true });
        const changePrice = async (price, version) => {
          const result = await page.evaluate(
            async ({ price, version }) => {
              const { externalSupabase, previewCompanyId } =
                await import("/preview/backend.ts");
              return await externalSupabase.rpc("set_price_list_price", {
                _company: previewCompanyId,
                _item_key: 27,
                _price: price,
                _expected_version: version,
              });
            },
            { price, version },
          );
          assert.equal(result.error, null);
        };
        await go("/projects?demoRole=owner");
        await button("إضافة مشروع").click();
        await page
          .getByLabel("اسم المشروع", { exact: true })
          .fill("مشروع اختبار استعادة الحفظ");
        await button("إضافة قطعة").click();
        await page.locator("#piece-0").selectOption("27");
        await page.getByLabel("الكمية", { exact: true }).fill("2");
        await page.getByLabel("مصدر التكلفة").selectOption("declared_pdf");
        await button("مراجعة التكلفة قبل الحفظ").click();
        const review = page.getByRole("region", { name: "مراجعة قبل الحفظ" });
        await review
          .getByText(/420[.,]02/)
          .first()
          .waitFor();
        await changePrice(23025, 1);
        await button("حفظ الإصدار 1").click();
        await page
          .getByRole("alert")
          .filter({ hasText: "لم يُحفظ شيء" })
          .waitFor();
        assert.equal(
          await page.evaluate(() =>
            sessionStorage.getItem("warsha-preview-project-revisions"),
          ),
          null,
        );
        await button("مراجعة التكلفة قبل الحفظ").click();
        await review
          .getByText(/460[.,]50/)
          .first()
          .waitFor();
        await page.evaluate(async () => {
          const { externalSupabase } = await import("/preview/backend.ts");
          const rpc = externalSupabase.rpc.bind(externalSupabase);
          window.projectSaveAttempts = [];
          externalSupabase.rpc = (name, params) => {
            if (name !== "save_project_revision") return rpc(name, params);
            window.projectSaveAttempts.push(structuredClone(params));
            return Promise.resolve(rpc(name, params)).then((result) => {
              if (window.projectSaveAttempts.length === 1 && !result.error)
                throw new Error("Simulated response loss after commit");
              return result;
            });
          };
        });
        await button("حفظ الإصدار 1").click();
        await button("إعادة محاولة الحفظ نفسه").waitFor();
        const receipts = () =>
          page.evaluate(() =>
            JSON.parse(
              sessionStorage.getItem("warsha-preview-project-revisions"),
            ),
          );
        const committed = await receipts();
        assert.equal(committed.length, 1);
        assert.equal(committed[0].revision.selling_total_piastres, 46050);
        await changePrice(25000, 2);
        await button("إعادة محاولة الحفظ نفسه").click();
        await page
          .getByRole("heading", {
            name: "مشروع اختبار استعادة الحفظ",
            exact: true,
          })
          .waitFor();
        const attempts = await page.evaluate(() => window.projectSaveAttempts);
        assert.equal(attempts.length, 2);
        assert.deepEqual(attempts[1], attempts[0]);
        assert.match(attempts[0]._request, /^[a-f0-9-]{36}$/i);
        assert.deepEqual(await receipts(), committed);
        await page.reload();
        await page.getByText(/إصدار 1 · حُفظ/).waitFor();
        await page
          .getByText(/460[.,]50/)
          .first()
          .waitFor();
      });
    },
  );

  await tests.test(
    "project PDF text and local scan OCR populate a reviewed project revision",
    async () => {
      await visit({ width: 390, height: 790 }, async (page, go) => {
        const button = (name) =>
          page.getByRole("button", { name, exact: true });
        await go("/projects?demoRole=owner");
        await button("إضافة مشروع").click();
        await page
          .locator("#project-customers option[value='جوتن']")
          .waitFor({ state: "attached" });
        const scan = await page.evaluate(() => {
          const canvas = document.createElement("canvas");
          canvas.width = 1050;
          canvas.height = 230;
          const ctx = canvas.getContext("2d");
          ctx.fillStyle = "white";
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.font = "40px Arial";
          ctx.fillStyle = "black";
          ctx.fillText("Project Type: Furniture", 40, 74);
          ctx.direction = "rtl";
          ctx.fillText("مشروع تجريبي", 680, 175);
          return canvas.toDataURL("image/png").split(",")[1];
        });
        const pdf = await PDFDocument.create();
        const digital = pdf.addPage();
        digital.drawText("Project Name: Studio Fixture", { x: 50, y: 550 });
        digital.drawText("Display unit x 3", { x: 50, y: 430 });
        digital.drawText("Client: Jotun", { x: 50, y: 490 });
        const image = await pdf.embedPng(Buffer.from(scan, "base64"));
        pdf
          .addPage([525, 115])
          .drawImage(image, { x: 0, y: 0, width: 525, height: 115 });
        const upload = page.getByLabel("رفع PDF المشروع");
        await upload.setInputFiles({
          name: "invalid.pdf",
          mimeType: "application/pdf",
          buffer: Buffer.from("not a pdf"),
        });
        await page
          .getByRole("alert")
          .filter({ hasText: "اختر ملف PDF سليمًا." })
          .waitFor();
        const original = Buffer.from(await pdf.save());
        await upload.setInputFiles({
          name: "project-fixture.pdf",
          mimeType: "application/pdf",
          buffer: original,
        });
        const extracted = page.getByLabel("النص المقروء للمراجعة");
        await extracted.waitFor({ timeout: 60000 });
        assert.match(await extracted.inputValue(), /Furniture/i);
        assert.match(await extracted.inputValue(), /مشروع/);
        assert.equal(
          await page.getByLabel("اسم المشروع", { exact: true }).inputValue(),
          "",
        );
        await button("استخدام الحقول المقروءة").click();
        assert.equal(
          await page.getByLabel("نوع المشروع").inputValue(),
          "Furniture",
        );
        assert.equal(await page.getByLabel("اسم العميل").inputValue(), "Jotun");
        await page.getByLabel("اسم العميل").fill("جوتن");
        await page.getByLabel("حالة المشروع").selectOption("قيد التصنيع");
        const today = new Intl.DateTimeFormat("en-CA", {
          timeZone: "Africa/Cairo",
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        }).format(new Date());
        await page.getByLabel("تاريخ التسليم").fill(today);
        await button("حفظ كمسودة").click();
        await button("استكمال المسودة").waitFor();
        await page.reload();
        const search = page.getByRole("main").getByRole("searchbox");
        await search.fill("ركن العرض");
        await page.getByRole("button", { name: /^ركن العرض/ }).waitFor();
        await search.fill("no-such-project");
        await page.getByText("لا توجد مشاريع مطابقة.").waitFor();
        await search.fill("جُوتن");
        await page.getByLabel("تسليم هذا الأسبوع").check();
        await page.getByLabel("حالة المشروع").selectOption("تحت التسعير");
        await page.getByText("لا توجد مشاريع مطابقة.").waitFor();
        await page.getByLabel("حالة المشروع").selectOption("قيد التصنيع");
        await button("استكمال المسودة").click();
        assert.equal(
          await page.getByLabel("تاريخ التسليم").inputValue(),
          today,
        );
        await page.getByText(/Display unit x 3/).waitFor();
        assert.equal(await page.locator("#piece-0").count(), 0);
        await page.getByLabel("مطابقة القطعة").selectOption("27");
        await button("إضافة البند المحدد").click();
        assert.equal(await page.locator("#qty-0").inputValue(), "3");
        await page.getByLabel("مصدر التكلفة").selectOption("declared_pdf");
        await button("مراجعة التكلفة قبل الحفظ").click();
        await button("حفظ الإصدار 1").click();
        await page.getByRole("heading", { name: "Studio Fixture" }).waitFor();
        await page.reload();
        for (const value of ["جوتن", "Furniture", "project-fixture.pdf"])
          await page.getByText(value, { exact: true }).first().waitFor();
        const [source] = await Promise.all([
          page.waitForEvent("download"),
          button("تنزيل PDF الأصلي").click(),
        ]);
        assert.deepEqual(await readFile(await source.path()), original);
        await button("تعديل كإصدار جديد").click();
        assert.equal(await page.getByLabel("اسم العميل").inputValue(), "جوتن");
        assert.equal(
          await page.getByLabel("نوع المشروع").inputValue(),
          "Furniture",
        );
        await page.locator("#qty-0").fill("5");
        await button("مراجعة التكلفة قبل الحفظ").click();
        await page.getByText("الكمية من 3 إلى 5", { exact: false }).waitFor();
        await button("حفظ الإصدار 2").click();
        await page.getByRole("heading", { name: "Studio Fixture" }).waitFor();
        await page.getByLabel("الإصدار المعروض").selectOption("1");
        await go("/customers?demoRole=owner");
        await page.getByRole("link", { name: "مشاريع العميل" }).click();
        await page
          .getByRole("button", { name: /Studio Fixture/ })
          .first()
          .waitFor();
        assert.equal(await button("استكمال المسودة").count(), 0);
      });
    },
  );

  await tests.test(
    "mobile drawer scrolls and navigation closes it",
    async () => {
      await visit({ width: 320, height: 400 }, async (page, go) => {
        await go("/owner-dashboard?demoRole=owner");
        await page.getByRole("heading", { name: "ملخص العمل" }).waitFor();
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          true,
        );
        await page.getByRole("button", { name: "فتح القائمة" }).click();
        const drawer = page.getByRole("dialog");
        await drawer.waitFor();
        const administration = drawer.getByRole("link", { name: "الإدارة" });
        const labels = await drawer.getByRole("link").allTextContents();
        const sectionSearch = drawer.getByRole("searchbox", {
          name: "بحث في الأقسام",
        });
        await sectionSearch.fill("الموردين");
        assert.deepEqual(await drawer.getByRole("link").allTextContents(), [
          "الموردين",
        ]);
        await sectionSearch.fill("");
        const salesIndex = labels.indexOf("البيع");
        assert.ok(salesIndex > 0);
        assert.deepEqual(labels.slice(salesIndex - 1, salesIndex + 2), [
          "الخزنة",
          "البيع",
          "الإدارة",
        ]);
        await drawer.getByRole("link", { name: "البيع", exact: true }).click();
        await page
          .getByRole("heading", { name: "البيع", exact: true })
          .waitFor();
        await drawer.waitFor({ state: "hidden" });
        await page.getByRole("button", { name: "فتح القائمة" }).click();
        await administration.scrollIntoViewIfNeeded();
        assert.ok(
          await drawer
            .locator(".overflow-y-auto")
            .evaluate((element) => element.scrollTop > 0),
        );
        await administration.click();
        await page.waitForURL(`${origin}/administration`);
        await drawer.waitFor({ state: "hidden" });
        await page.getByRole("link", { name: "سجل التدقيق" }).click();
        await page.waitForURL(`${origin}/audit`);
      });
    },
  );

  await tests.test(
    "authorization denial hides a saved price and a new Excel export works after recheck",
    async () => {
      await visit({ width: 1280, height: 790 }, async (page, go) => {
        let downloads = 0;
        page.on("download", () => {
          downloads += 1;
        });
        await go("/reports/piece/1?demoRole=owner");
        const price = page.getByText("1,255.50 ج.م", { exact: true });
        const exportButton = page.getByRole("button", {
          name: "تنزيل Excel",
          exact: true,
        });
        await price.waitFor();
        const allowRead = (allowed) =>
          page.evaluate(
            async (value) =>
              (await import("/preview/backend.ts")).setPreviewReadAllowed(
                value,
              ),
            allowed,
          );
        await allowRead(false);
        await exportButton.click();
        const recovery = page.getByRole("button", {
          name: "إعادة التحقق",
          exact: true,
        });
        await recovery.waitFor();
        assert.equal(await price.count(), 0);
        assert.equal(await exportButton.count(), 0);
        assert.equal(downloads, 0);
        await allowRead(true);
        await recovery.click();
        await price.waitFor();
        await recovery.waitFor({ state: "hidden" });
        const [download] = await Promise.all([
          page.waitForEvent("download"),
          exportButton.click(),
        ]);
        assert.match(download.suggestedFilename(), /\.xlsx$/);
        assert.equal(
          (await readFile(await download.path())).subarray(0, 2).toString(),
          "PK",
        );
        assert.equal(downloads, 1);
      });
    },
  );
});
