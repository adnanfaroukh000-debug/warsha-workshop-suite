import { randomUUID } from "node:crypto";
import { piastresToDecimal } from "../../src/lib/money.ts";
export const esc = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const headings = {
  dashboard: ["لوحة المالك", "Owner dashboard"],
  suppliers: ["الموردين", "Suppliers"],
  customers: ["العملاء", "Customers"],
  projects: ["المشاريع", "Projects"],
  materials: ["الخامات", "Materials"],
  purchases: ["المشتريات", "Purchases"],
  warehouse: ["المخزن", "Warehouse"],
  factory: ["التشغيل", "Production"],
  selling: ["البيع", "Sales"],
  treasury: ["الخزنة", "Cashbook"],
};
const enabled = {
  owner: Object.keys(headings),
  accountant: [
    "suppliers",
    "projects",
    "materials",
    "purchases",
    "warehouse",
    "factory",
    "selling",
    "treasury",
  ],
  warehouse: ["warehouse"],
  factory: ["factory"],
};
const style = `*{box-sizing:border-box}body{margin:0;background:#f7f6f2;color:#172b3b;font:16px/1.6 system-ui, sans-serif}header{background:#192e40;color:white;padding:1rem max(5vw,1rem);display:flex;gap:1rem;align-items:center;flex-wrap:wrap}header strong{margin-inline-end:auto}header a{color:white}main{max-width:1150px;margin:auto;padding:1.25rem}nav{display:flex;gap:.4rem;flex-wrap:wrap;padding-block:.75rem}nav a{padding:.35rem .65rem;border:1px solid #aeb5b6;border-radius:5px;color:#203849;text-decoration:none}nav [aria-current]{background:#203849;color:white}article,details{background:white;border:1px solid #d6d1c7;border-radius:6px;padding:1rem;margin-block:1rem}h1,h2,h3,p{margin:.3rem 0}h2{font-size:1.15rem}form.fields{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(13rem,100%),1fr));align-items:end;gap:.8rem}label{display:grid;gap:.3rem}input,select,button{font:inherit;padding:.45rem;border:1px solid #aeb5b6;border-radius:4px;max-width:100%;min-width:0}button{background:#203849;color:white;cursor:pointer}.list{overflow:auto}table{border-collapse:collapse;width:100%;text-align:start}th,td{padding:.5rem;text-align:start;border-bottom:1px solid #ddd}th{background:#f4f1e9}p[role=alert]{padding:.75rem;border-inline-start:3px solid #ad553c}a{color:#174f66}.info{color:#526172}summary{cursor:pointer}header form{display:inline}button:focus,input:focus,select:focus,a:focus{outline:2px solid #ac6b38}dl{display:grid;grid-template-columns:auto 1fr;gap:.2rem 1rem}dd{margin:0}`;
export function documentPage(title, body, en = false) {
  return (
    '<!doctype html><html lang="' +
    (en ? "en" : "ar") +
    '" dir="' +
    (en ? "ltr" : "rtl") +
    '"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' +
    esc(title) +
    (en ? " | Maktabi" : " | مكتبي") +
    "</title><style>" +
    style +
    "</style><body>" +
    body +
    "</body></html>"
  );
}
export function login(en = false, msg = "") {
  const t = (a, b) => (en ? b : a);
  return documentPage(
    t("الدخول للتجربة المشتركة", "Shared workshop sign-in"),
    "<header><strong>" +
      t("مكتبي · المعاينة المشتركة", "Maktabi · Shared preview") +
      "</strong></header><main><article><h1>" +
      t("تسجيل الدخول", "Sign in") +
      "</h1><p>" +
      t(
        "أدخل رمز حساب الاختبار المخصص لدورك.",
        "Enter your assigned test account code.",
      ) +
      "</p>" +
      (msg ? '<p role="alert">' + esc(msg) + "</p>" : "") +
      '<form method="post" class="fields"><label>' +
      t("رمز حساب الاختبار", "Test account code") +
      '<input required name="code" type="password" autocomplete="off"></label><button>' +
      t("دخول", "Sign in") +
      "</button></form></article></main>",
    en,
  );
}
export function screen(
  data,
  section,
  en = false,
  message = "",
  search = "",
  projectKey = "",
  rejected = null,
) {
  const t = (a, b) => (en ? b : a),
    opts = enabled[data.role];
  if (!opts.includes(section)) section = opts[0];
  const currency = (n) => piastresToDecimal(n) + " " + t("ج.م", "EGP");
  const title = headings[section][en ? 1 : 0];
  const ref = ["ref", t("رقم المرجع", "Reference")],
    qty = ["qty", t("الكمية", "Quantity")],
    amount = ["amount", t("المبلغ بالجنيه", "Amount (EGP)")],
    name = ["name", t("الاسم", "Name")],
    note = ["note", t("البيان", "Description")];
  const project = [
    "project",
    t("المشروع", "Project"),
    data.projects?.map((p) => [p.id, p.name]) ?? [],
    false,
    section === "projects" ? projectKey : "",
  ];
  const table = (labels, rows) =>
    '<div class="list"><table><thead><tr>' +
    labels.map((s) => "<th>" + esc(s) + "</th>").join("") +
    "</tr></thead><tbody>" +
    rows
      .map(
        (row) =>
          "<tr>" + row.map((s) => "<td>" + esc(s) + "</td>").join("") + "</tr>",
      )
      .join("") +
    "</tbody></table></div>";
  const form = (key, label, fields) =>
    "<article><h2>" +
    esc(label) +
    '</h2><form class="fields" method="post"><input type="hidden" name="action" value="' +
    key +
    '"><input type="hidden" name="request" value="' +
    randomUUID() +
    '">' +
    fields
      .map(([n, l, options, optional, initial]) => {
        const value =
          rejected?.action === key && n !== "expected"
            ? (rejected.fields[n] ?? initial)
            : initial;
        return (
          "<label>" +
          esc(l) +
          (Array.isArray(options)
            ? '<select name="' +
              n +
              '" required><option value="">' +
              t("اختر", "Choose") +
              "</option>" +
              options
                .map(
                  ([id, name]) =>
                    "<option " +
                    (id === value ? "selected " : "") +
                    'value="' +
                    esc(id) +
                    '">' +
                    esc(name) +
                    "</option>",
                )
                .join("") +
              "</select>"
            : '<input maxlength="180" name="' +
              n +
              '" ' +
              (optional ? "" : "required") +
              ' value="' +
              esc(value) +
              '" ' +
              (n === "expected" ? "readonly" : "") +
              ">") +
          "</label>"
        );
      })
      .join("") +
    '<button type="submit">' +
    esc(label) +
    "</button></form></article>";
  const normalize = (v) =>
    String(v ?? "")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[\u064B-\u065F\u0640]/g, "")
      .replace(/[أإآٱ]/g, "ا")
      .trim();
  const match = (...v) => normalize(v.join(" ")).includes(normalize(search));
  const F = data.role === "accountant" || data.role === "owner";
  const cash = data.balance ?? 0,
    today = data.day;
  const fmtRef = (r) =>
    r.ref + " · " + r.projectName + " · " + (r.item ?? r.material);
  let body = "";
  if (section === "dashboard") {
    body +=
      "<article><h2>" +
      t("تنبيهات المالك", "Owner alerts") +
      "</h2>" +
      (!data.alerts.length
        ? t("لا توجد تنبيهات.", "No alerts.")
        : table(
            [t("الوقت", "Time"), t("التنبيه", "Alert")],
            data.alerts
              .filter((x) => match(x.message))
              .map((a) => [a.time, a.message]),
          )) +
      "</article>";
    body += form(
      "alertTest",
      t("اختبار وصول تنبيه للمالك", "Test owner alert"),
      [],
    );
  }
  if (section === "suppliers" || section === "customers") {
    const supplier = section === "suppliers",
      people = supplier ? data.vendors : data.customers;
    body += form(
      supplier ? "supplier" : "customer",
      supplier
        ? t("إضافة مورد", "Add supplier")
        : t("إضافة عميل", "Add customer"),
      [
        name,
        ["address", t("العنوان", "Address"), null, true],
        ...(supplier
          ? [
              ["goods", t("ما يبيعه المورد", "Products sold"), null, true],
              [
                "materials",
                t("الخامات التي يورّدها", "Materials supplied"),
                null,
                true,
              ],
            ]
          : []),
      ],
    );
    for (const p of people) {
      const offers = (data.offers ?? []).filter((o) => o.vendor === p.id);
      if (
        !match(
          p.name,
          p.address,
          p.goods,
          p.materials,
          ...offers.map((o) => o.materialName),
        )
      )
        continue;
      body +=
        "<article><h2>" +
        esc(p.name) +
        "</h2><p>" +
        [p.address, p.goods, p.materials].filter(Boolean).map(esc).join(" · ") +
        "</p>";
      if (offers.length)
        body += table(
          [
            t("الخامة", "Material"),
            t("الوحدة", "Unit"),
            t("عرض سعر الوحدة", "Unit price"),
            t("أيام التوريد", "Lead days"),
          ],
          offers.map((o) => [
            o.materialName,
            o.unit,
            currency(o.price),
            o.lead,
          ]),
        );
      body += "</article>";
    }
  }
  if (section === "materials") {
    body += form("material", t("إضافة خامة", "Add material"), [
      name,
      ["unit", t("وحدة القياس", "Unit")],
    ]);
    body += form("offer", t("تسجيل عرض مورد", "Record supplier offer"), [
      [
        "vendor",
        t("المورد", "Supplier"),
        data.vendors.map((v) => [v.id, v.name]),
      ],
      [
        "material",
        t("الخامة", "Material"),
        data.materials.map((v) => [v.id, v.name]),
      ],
      ["amount", t("سعر الوحدة بالجنيه", "Unit price (EGP)")],
      ["lead", t("أيام التوريد", "Lead days")],
    ]);
    for (const m of data.materials) {
      const offers = data.offers.filter((o) => o.material === m.id);
      if (!match(m.name, ...offers.map((o) => o.vendorName))) continue;
      body +=
        "<article><h2>" +
        esc(m.name) +
        " · " +
        esc(m.unit) +
        "</h2>" +
        table(
          [
            t("المورد", "Supplier"),
            t("سعر الوحدة", "Unit price"),
            t("أيام التوريد", "Lead days"),
            t("تاريخ العرض", "Recorded"),
          ],
          offers.map((o) => [
            o.vendorName,
            currency(o.price),
            o.lead,
            o.created.slice(0, 10),
          ]),
        ) +
        "</article>";
    }
  }
  if (section === "projects") {
    body += form("project", t("إضافة مشروع", "Add project"), [
      name,
      [
        "customer",
        t("العميل", "Customer"),
        data.customers.map((c) => [c.id, c.name]),
      ],
    ]);
    body += form(
      "cost",
      t("تسجيل تكلفة فعلية إضافية", "Record additional actual cost"),
      [project, ref, note, amount],
    );
    for (const p of data.projects.filter(
      (p) => (!projectKey || projectKey === p.id) && match(p.name, p.customer),
    )) {
      body +=
        '<article><h2><a href="?section=projects&amp;project=' +
        esc(p.id) +
        (en ? "&amp;lang=en" : "") +
        '">' +
        esc(p.name) +
        "</a></h2><p>" +
        esc(p.customer) +
        "</p>" +
        table(
          [
            t("بيع مفوتر", "Invoiced sales"),
            t("التكلفة المسجلة", "Recorded actual cost"),
            t("الربح حسب التكلفة المسجلة", "Profit on recorded costs"),
            t("المحصّل", "Collected"),
            t("المتبقي", "Outstanding"),
          ],
          [
            [
              currency(p.sales),
              p.hasCost ? currency(p.actual) : "—",
              p.hasCost ? currency(p.sales - p.actual) : "—",
              currency(p.paid),
              currency(p.sales - p.paid),
            ],
          ],
        ) +
        "</article>";
    }
  }
  if (section === "purchases") {
    body += form("purchase", t("إنشاء أمر شراء", "Create purchase order"), [
      ref,
      project,
      [
        "offer",
        t("عرض المورد", "Supplier offer"),
        data.offers.map((o) => [
          o.id,
          o.materialName +
            " · " +
            o.vendorName +
            " · " +
            currency(o.price) +
            " / " +
            o.unit,
        ]),
      ],
      qty,
    ]);
  }
  if (section === "warehouse" || section === "purchases") {
    const orders = data.orders ?? [];
    body += table(
      [
        t("أمر الشراء", "Order"),
        t("المشروع", "Project"),
        t("الخامة", "Material"),
        t("الوحدة", "Unit"),
        t("مطلوب", "Ordered"),
        t("مستلم", "Received"),
        t("مصروف", "Issued"),
        t("بالمخزن", "On hand"),
      ],
      orders
        .filter((o) => match(o.ref, o.material, o.vendor, o.projectName))
        .map((o) => [
          o.ref,
          o.projectName,
          o.material,
          o.unit,
          o.qty,
          o.received,
          o.issued,
          o.received - o.issued,
        ]),
    );
    if (section === "warehouse") {
      body += form("receive", t("تسجيل استلام", "Record receipt"), [
        [
          "purchase",
          t("أمر الشراء", "Purchase order"),
          orders
            .filter((o) => o.received < o.qty)
            .map((o) => [o.id, fmtRef(o)]),
        ],
        ref,
        qty,
      ]);
      if (data.role !== "accountant")
        body += form("issue", t("صرف خامة للمشروع", "Issue to project"), [
          [
            "purchase",
            t("دفعة الخامة", "Material lot"),
            orders
              .filter((o) => o.received > o.issued)
              .map((o) => [o.id, fmtRef(o)]),
          ],
          ref,
          qty,
        ]);
    }
  }
  if (section === "factory") {
    if (F)
      body += form("work", t("إصدار أمر تشغيل", "Create work order"), [
        ref,
        project,
        ["item", t("القطعة", "Item")],
        qty,
      ]);
    const jobs = data.jobs;
    body += table(
      [
        t("أمر التشغيل", "Work order"),
        t("المشروع", "Project"),
        t("القطعة", "Item"),
        t("مطلوب", "Ordered"),
        t("منفذ", "Completed"),
        t("متبقي", "Remaining"),
      ],
      jobs
        .filter((j) => match(j.ref, j.projectName, j.item))
        .map((j) => [
          j.ref,
          j.projectName,
          j.item,
          j.qty,
          j.done,
          j.qty - j.done,
        ]),
    );
    if (data.role !== "accountant")
      body += form("finish", t("تسجيل إنتاج", "Record production"), [
        [
          "job",
          t("أمر التشغيل", "Work order"),
          jobs.filter((j) => j.done < j.qty).map((j) => [j.id, fmtRef(j)]),
        ],
        ref,
        qty,
      ]);
  }
  if (section === "selling") {
    body += form("quote", t("حفظ عرض سعر", "Save quotation"), [
      ref,
      project,
      amount,
    ]);
    body += form("bill", t("إصدار فاتورة بيع", "Issue sales invoice"), [
      ref,
      [
        "quote",
        t("عرض السعر", "Quotation"),
        data.quotes
          .filter((q) => !q.bill)
          .map((q) => [
            q.id,
            q.ref + " · " + q.projectName + " · " + currency(q.amount),
          ]),
      ],
    ]);
    body += form(
      "collect",
      t("تحصيل فاتورة في الخزنة", "Collect invoice to cashbook"),
      [
        ref,
        [
          "bill",
          t("فاتورة البيع", "Sales invoice"),
          data.bills
            .filter((b) => b.amount > b.paid)
            .map((b) => [b.id, b.ref + " · " + currency(b.amount - b.paid)]),
        ],
        amount,
      ],
    );
    body += table(
      [
        t("عرض السعر", "Quotation"),
        t("المشروع", "Project"),
        t("القيمة", "Amount"),
        t("فاتورة البيع", "Invoice"),
      ],
      data.quotes
        .filter((q) => match(q.ref, q.projectName))
        .map((q) => [
          q.ref,
          q.projectName,
          currency(q.amount),
          data.bills.find((b) => b.id === q.bill)?.ref ?? "—",
        ]),
    );
    body += table(
      [
        t("الفاتورة", "Invoice"),
        t("القيمة", "Amount"),
        t("المحصّل", "Collected"),
        t("المتبقي", "Outstanding"),
      ],
      data.bills
        .filter((b) => match(b.ref))
        .map((b) => [
          b.ref,
          currency(b.amount),
          currency(b.paid),
          currency(b.amount - b.paid),
        ]),
    );
  }
  if (section === "treasury") {
    body +=
      "<h2>" +
      t("رصيد الخزنة", "Cash balance") +
      " · " +
      esc(currency(cash)) +
      "</h2>";
    if (!data.closings.some((c) => c.day === today)) {
      body += form("adjustCash", t("تسجيل سند خزنة", "Post cash voucher"), [
        ref,
        [
          "direction",
          t("نوع الحركة", "Direction"),
          [
            ["in", t("قبض", "Receipt")],
            ["out", t("صرف", "Payment")],
          ],
        ],
        amount,
        note,
      ]);
      body += form("close", t("إقفال اليوم", "Close the day"), [
        [
          "expected",
          t("الرصيد الدفتري", "Book balance"),
          null,
          false,
          piastresToDecimal(cash),
        ],
        ["counted", t("النقدية الفعلية بالجنيه", "Counted cash (EGP)")],
        [
          "note",
          t("سبب الفرق إن وجد", "Reason for any difference"),
          null,
          true,
        ],
      ]);
    }
    body += table(
      [
        t("اليوم", "Day"),
        t("السند", "Voucher"),
        t("البيان", "Description"),
        t("الحركة", "Cash movement"),
      ],
      data.cash
        .filter((c) => match(c.day, c.ref, c.note))
        .map((c) => [c.day, c.ref, c.note, currency(c.delta)]),
    );
    body += table(
      [
        t("تاريخ الإقفال", "Closing day"),
        t("الدفتري", "Book"),
        t("الفعلي", "Counted"),
        t("الفرق", "Variance"),
        t("السبب", "Reason"),
      ],
      data.closings.map((c) => [
        c.day,
        currency(c.book),
        currency(c.counted),
        currency(c.counted - c.book),
        c.note,
      ]),
    );
  }
  const query = (s, lang = en) =>
    "?section=" + s + (lang ? "&amp;lang=en" : "");
  const menu = opts
    .map(
      (s) =>
        "<a " +
        (s === section ? 'aria-current="page" ' : "") +
        'href="' +
        query(s) +
        '">' +
        headings[s][en ? 1 : 0] +
        "</a>",
    )
    .join("");
  return documentPage(
    title,
    "<header><strong>" +
      t("مكتبي · المعاينة المشتركة", "Maktabi · Shared preview") +
      "</strong><span>" +
      esc(
        {
          owner: t("المالك", "Owner"),
          accountant: t("المحاسب", "Accountant"),
          warehouse: t("أمين المخزن", "Warehouse"),
          factory: t("فني المصنع", "Factory"),
        }[data.role],
      ) +
      '</span><a href="' +
      query(section, !en) +
      (section === "projects" && projectKey
        ? "&amp;project=" + encodeURIComponent(projectKey)
        : "") +
      (search ? "&amp;q=" + encodeURIComponent(search) : "") +
      '">' +
      t("English", "العربية") +
      '</a><form method="post"><button name="action" value="logout">' +
      t("خروج", "Sign out") +
      "</button></form></header><main><nav>" +
      menu +
      "</nav><h1>" +
      title +
      "</h1>" +
      (message ? '<p role="alert">' + esc(message) + "</p>" : "") +
      '<form class="fields" method="get"><input type="hidden" name="section" value="' +
      section +
      '">' +
      (en ? '<input type="hidden" name="lang" value="en">' : "") +
      (section === "projects" && projectKey
        ? '<input type="hidden" name="project" value="' + esc(projectKey) + '">'
        : "") +
      "<label>" +
      t("بحث في السجلات", "Search records") +
      '<input type="search" name="q" value="' +
      esc(search) +
      '"></label><button>' +
      t("بحث", "Search") +
      "</button></form>" +
      body +
      "</main>",
    en,
  );
}
