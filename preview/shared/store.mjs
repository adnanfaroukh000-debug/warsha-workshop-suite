import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { parseEgpToPiastres, parseWholeQty } from "../../src/lib/costing.ts";
import { MAX_AGGREGATE_PIASTRES, parseCashCount } from "../../src/lib/money.ts";

export const roles = ["owner", "accountant", "warehouse", "factory"];
const finance = ["owner", "accountant"];
const access = {
  supplier: finance,
  customer: ["owner"],
  project: finance,
  material: finance,
  offer: finance,
  purchase: finance,
  receive: ["owner", "accountant", "warehouse"],
  issue: ["owner", "warehouse"],
  work: finance,
  finish: ["owner", "factory"],
  quote: finance,
  bill: finance,
  collect: finance,
  cost: finance,
  adjustCash: finance,
  close: finance,
  alertTest: ["owner"],
};
function check(value, message) {
  if (!value) throw new Error(message);
}
const day = () =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Cairo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
function input(v, label) {
  check(
    typeof v === "string" && v.trim().length > 0 && v.trim().length <= 180,
    label,
  );
  return v.trim();
}
function money(v, zero = false) {
  const n = parseEgpToPiastres(String(v ?? ""));
  check(
    n !== null && n >= (zero ? 0 : 1) && n <= 10000000000,
    "راجع المبلغ بالجنيه والقرش.",
  );
  return n;
}
function qty(v) {
  const n = parseWholeQty(String(v ?? ""));
  check(n && n <= 1000000, "راجع الكمية.");
  return n;
}
export function openWorkshop(filename) {
  const db = new DatabaseSync(filename);
  db.exec(`PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;
  CREATE TABLE IF NOT EXISTS parties(id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, address TEXT NOT NULL, goods TEXT NOT NULL, materials TEXT NOT NULL, UNIQUE(kind,name));
  CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, name TEXT NOT NULL, customer TEXT NOT NULL REFERENCES parties(id));
  CREATE TABLE IF NOT EXISTS materials(id TEXT PRIMARY KEY,name TEXT UNIQUE NOT NULL,unit TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS offers(id TEXT PRIMARY KEY,vendor TEXT REFERENCES parties(id),material TEXT REFERENCES materials(id),price INTEGER NOT NULL,lead INTEGER NOT NULL, created TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS purchases(id TEXT PRIMARY KEY,ref TEXT UNIQUE NOT NULL,project TEXT REFERENCES projects(id),offer TEXT REFERENCES offers(id),qty INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS stock(id TEXT PRIMARY KEY,kind TEXT NOT NULL,purchase TEXT REFERENCES purchases(id),qty INTEGER NOT NULL,ref TEXT NOT NULL,actor TEXT NOT NULL, UNIQUE(kind,ref));
  CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,project TEXT REFERENCES projects(id),item TEXT NOT NULL,qty INTEGER NOT NULL,ref TEXT UNIQUE NOT NULL);
  CREATE TABLE IF NOT EXISTS progress(id TEXT PRIMARY KEY,job TEXT REFERENCES jobs(id),qty INTEGER NOT NULL,ref TEXT UNIQUE NOT NULL,actor TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS quotes(id TEXT PRIMARY KEY,project TEXT REFERENCES projects(id),ref TEXT UNIQUE NOT NULL,amount INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS bills(id TEXT PRIMARY KEY,quote TEXT UNIQUE REFERENCES quotes(id),ref TEXT UNIQUE NOT NULL);
  CREATE TABLE IF NOT EXISTS costs(id TEXT PRIMARY KEY,project TEXT REFERENCES projects(id),ref TEXT UNIQUE NOT NULL,amount INTEGER NOT NULL,note TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS cash(id TEXT PRIMARY KEY,bill TEXT REFERENCES bills(id),ref TEXT UNIQUE NOT NULL,delta INTEGER NOT NULL,day TEXT NOT NULL,note TEXT NOT NULL,actor TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS closings(day TEXT PRIMARY KEY,book INTEGER NOT NULL,counted INTEGER NOT NULL,note TEXT NOT NULL,actor TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS alerts(id INTEGER PRIMARY KEY,time TEXT NOT NULL,message TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS owner_delivery(singleton INTEGER PRIMARY KEY CHECK(singleton=1),last_id INTEGER NOT NULL);
  INSERT OR IGNORE INTO owner_delivery VALUES(1,0);
  CREATE TABLE IF NOT EXISTS incidents(source TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY,actor TEXT NOT NULL,body TEXT NOT NULL);
  CREATE VIEW IF NOT EXISTS order_totals AS SELECT p.id,p.ref,p.project,p.qty,m.name material,m.unit,v.name vendor,j.name projectName,
    COALESCE((SELECT SUM(qty) FROM stock WHERE purchase=p.id AND kind='receive'),0) received,
    COALESCE((SELECT SUM(qty) FROM stock WHERE purchase=p.id AND kind='issue'),0) issued
    FROM purchases p JOIN offers o ON o.id=p.offer JOIN materials m ON m.id=o.material JOIN parties v ON v.id=o.vendor JOIN projects j ON j.id=p.project;
  CREATE VIEW IF NOT EXISTS work_totals AS SELECT j.id,j.ref,j.project,j.item,j.qty,p.name projectName,COALESCE((SELECT SUM(qty) FROM progress WHERE job=j.id),0) done FROM jobs j JOIN projects p ON p.id=j.project;
  CREATE VIEW IF NOT EXISTS sale_totals AS SELECT b.id,b.ref,q.project,q.amount,COALESCE((SELECT SUM(delta) FROM cash WHERE bill=b.id),0) paid FROM bills b JOIN quotes q ON b.quote=q.id;`);
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const balance = () => one("SELECT COALESCE(SUM(delta),0) n FROM cash").n;
  function alert(message) {
    run(
      "INSERT INTO alerts(time,message) VALUES(?,?)",
      new Date().toISOString(),
      message,
    );
  }
  function incident(source, failed) {
    db.exec("BEGIN IMMEDIATE");
    try {
      if (failed) {
        if (run("INSERT OR IGNORE INTO incidents VALUES(?)", source).changes)
          alert("تعذّر الوصول إلى " + source + " في فحصين متتاليين.");
      } else if (run("DELETE FROM incidents WHERE source=?", source).changes) {
        alert("عادت " + source + " للعمل.");
      }
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  function command(role, actor, request, action, f) {
    check(
      Object.hasOwn(access, action) && access[action].includes(role),
      "لا تملك صلاحية تنفيذ هذه العملية.",
    );
    check(
      typeof request === "string" && /^[a-f\d-]{36}$/i.test(request),
      "طلب غير صالح.",
    );
    const body = JSON.stringify([
      action,
      Object.entries(f).sort(([a], [b]) => a.localeCompare(b)),
    ]);
    db.exec("BEGIN IMMEDIATE");
    try {
      const prior = one("SELECT actor,body FROM requests WHERE id=?", request);
      if (prior) {
        check(
          prior.actor === actor && prior.body === body,
          "تعارض في رقم الطلب.",
        );
        db.exec("COMMIT");
        return;
      }
      const id = randomUUID(),
        text = (k) => input(f[k], "أكمل البيانات المطلوبة."),
        optional = (k) =>
          String(f[k] ?? "")
            .trim()
            .slice(0, 180);
      const ref = () => text("ref"),
        amount = () => money(f.amount),
        n = () => qty(f.qty);
      function cashEntry(delta, bill, note) {
        check(
          !one("SELECT day FROM closings WHERE day=?", day()),
          "الخزنة مقفلة لهذا اليوم.",
        );
        const next = balance() + delta;
        check(
          next >= 0 && next <= MAX_AGGREGATE_PIASTRES,
          "راجع الرصيد المتاح.",
        );
        run(
          "INSERT INTO cash VALUES(?,?,?,?,?,?,?)",
          id,
          bill,
          ref(),
          delta,
          day(),
          note,
          actor,
        );
      }
      switch (action) {
        case "supplier":
        case "customer":
          run(
            "INSERT INTO parties VALUES(?,?,?,?,?,?)",
            id,
            action,
            text("name"),
            optional("address"),
            optional("goods"),
            optional("materials"),
          );
          break;
        case "project":
          check(
            one(
              "SELECT id FROM parties WHERE id=? AND kind='customer'",
              text("customer"),
            ),
            "اختر العميل.",
          );
          run(
            "INSERT INTO projects VALUES(?,?,?)",
            id,
            text("name"),
            f.customer,
          );
          break;
        case "material":
          run(
            "INSERT INTO materials VALUES(?,?,?)",
            id,
            text("name"),
            text("unit"),
          );
          break;
        case "offer": {
          check(
            one(
              "SELECT id FROM parties WHERE id=? AND kind='supplier'",
              text("vendor"),
            ),
            "اختر المورد.",
          );
          const lead = parseWholeQty(String(f.lead ?? ""));
          check(lead !== null && lead <= 3650, "راجع مدة التوريد.");
          run(
            "INSERT INTO offers VALUES(?,?,?,?,?,?)",
            id,
            f.vendor,
            text("material"),
            amount(),
            lead,
            new Date().toISOString(),
          );
          break;
        }
        case "purchase":
          run(
            "INSERT INTO purchases VALUES(?,?,?,?,?)",
            id,
            ref(),
            text("project"),
            text("offer"),
            n(),
          );
          break;
        case "receive":
        case "issue": {
          const o = one(
              "SELECT * FROM order_totals WHERE id=?",
              text("purchase"),
            ),
            units = n();
          check(
            o &&
              units <=
                (action === "receive"
                  ? o.qty - o.received
                  : o.received - o.issued),
            "الكمية تتجاوز المتاح.",
          );
          run(
            "INSERT INTO stock VALUES(?,?,?,?,?,?)",
            id,
            action,
            o.id,
            units,
            ref(),
            actor,
          );
          break;
        }
        case "work":
          run(
            "INSERT INTO jobs VALUES(?,?,?,?,?)",
            id,
            text("project"),
            text("item"),
            n(),
            ref(),
          );
          break;
        case "finish": {
          const j = one("SELECT * FROM work_totals WHERE id=?", text("job")),
            units = n();
          check(j && units <= j.qty - j.done, "الكمية تتجاوز المتبقي للتنفيذ.");
          run(
            "INSERT INTO progress VALUES(?,?,?,?,?)",
            id,
            j.id,
            units,
            ref(),
            actor,
          );
          break;
        }
        case "quote":
          run(
            "INSERT INTO quotes VALUES(?,?,?,?)",
            id,
            text("project"),
            ref(),
            amount(),
          );
          break;
        case "bill":
          run("INSERT INTO bills VALUES(?,?,?)", id, text("quote"), ref());
          break;
        case "collect": {
          const b = one("SELECT * FROM sale_totals WHERE id=?", text("bill")),
            value = amount();
          check(
            b && value <= b.amount - b.paid,
            "التحصيل يتجاوز المتبقي من الفاتورة.",
          );
          cashEntry(value, b.id, "تحصيل فاتورة بيع");
          break;
        }
        case "cost":
          run(
            "INSERT INTO costs VALUES(?,?,?,?,?)",
            id,
            text("project"),
            ref(),
            amount(),
            text("note"),
          );
          break;
        case "adjustCash": {
          check(["in", "out"].includes(f.direction), "اختر نوع الحركة.");
          cashEntry(
            amount() * (f.direction === "out" ? -1 : 1),
            null,
            text("note"),
          );
          break;
        }
        case "close": {
          const countAmount = (value) => {
            const amount = parseCashCount(String(value ?? ""));
            check(amount !== null, "راجع مبلغ الجرد.");
            return amount;
          };
          const book = balance(),
            counted = countAmount(f.counted);
          check(
            book === countAmount(f.expected),
            "تغيّر رصيد الخزنة. حدّث الصفحة وراجع العد.",
          );
          check(counted === book || optional("note"), "اكتب سبب فرق الجرد.");
          run(
            "INSERT INTO closings VALUES(?,?,?,?,?)",
            day(),
            book,
            counted,
            optional("note"),
            actor,
          );
          if (counted !== book)
            alert("يوجد فرق في إقفال الخزنة. راجع جرد اليوم.");
          break;
        }
        case "alertTest":
          alert("تنبيه اختبار من مراقبة مكتبي.");
          break;
      }
      for (const field of ["sales", "actual", "paid"]) {
        check(
          !one(
            "SELECT 1 FROM (" + summarySql + ") WHERE " + field + ">? LIMIT 1",
            MAX_AGGREGATE_PIASTRES,
          ),
          "الإجمالي يتجاوز الحد المسموح.",
        );
      }
      if (action === "collect" || action === "adjustCash")
        alert("تم تسجيل حركة نقدية. راجع سند الخزنة.");
      run("INSERT INTO requests VALUES(?,?,?)", request, actor, body);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      if (/UNIQUE constraint/.test(e.message))
        throw new Error("المرجع أو الاسم مسجل بالفعل.");
      if (/FOREIGN KEY/.test(e.message)) throw new Error("اختر سجلًا موجودًا.");
      throw e;
    }
  }
  const summarySql = `SELECT p.id,p.name,c.name customer,
    COALESCE((SELECT SUM(amount) FROM sale_totals WHERE project=p.id),0) sales,
    COALESCE((SELECT SUM(paid) FROM sale_totals WHERE project=p.id),0) paid,
    COALESCE((SELECT SUM(s.qty*o.price) FROM stock s JOIN purchases po ON s.purchase=po.id JOIN offers o ON po.offer=o.id WHERE s.kind='issue' AND po.project=p.id),0)
    + COALESCE((SELECT SUM(amount) FROM costs WHERE project=p.id),0) actual,
    EXISTS(SELECT 1 FROM stock s JOIN purchases po ON s.purchase=po.id WHERE s.kind='issue' AND po.project=p.id) OR EXISTS(SELECT 1 FROM costs WHERE project=p.id) hasCost
    FROM projects p JOIN parties c ON p.customer=c.id`;
  function read(role) {
    check(roles.includes(role), "ليس لديك صلاحية.");
    const data = { role, day: day() };
    if (role !== "factory")
      data.orders = all("SELECT * FROM order_totals ORDER BY ref");
    if (role !== "warehouse")
      data.jobs = all("SELECT * FROM work_totals ORDER BY ref");
    if (finance.includes(role))
      Object.assign(data, {
        vendors: all(
          "SELECT * FROM parties WHERE kind='supplier' ORDER BY name",
        ),
        customers: all(
          role === "owner"
            ? "SELECT * FROM parties WHERE kind='customer' ORDER BY name"
            : "SELECT id,name FROM parties WHERE kind='customer' ORDER BY name",
        ),
        projects: all(summarySql),
        materials: all("SELECT * FROM materials ORDER BY name"),
        offers: all(
          "SELECT o.*,v.name vendorName,m.name materialName,m.unit FROM offers o JOIN parties v ON v.id=o.vendor JOIN materials m ON m.id=o.material ORDER BY o.rowid DESC",
        ),
        quotes: all(
          "SELECT q.*,p.name projectName,b.id bill FROM quotes q JOIN projects p ON p.id=q.project LEFT JOIN bills b ON b.quote=q.id ORDER BY q.rowid DESC",
        ),
        bills: all("SELECT * FROM sale_totals"),
        cash: all("SELECT * FROM cash ORDER BY rowid DESC"),
        balance: balance(),
        closings: all("SELECT * FROM closings ORDER BY day DESC"),
      });
    if (role === "owner")
      data.alerts = all("SELECT * FROM alerts ORDER BY id DESC LIMIT 100");
    return data;
  }
  function pendingMail() {
    return one(
      "SELECT MAX(id) latest,COUNT(*) total FROM alerts WHERE id > (SELECT last_id FROM owner_delivery WHERE singleton=1)",
    );
  }
  function confirmMail(latest) {
    run(
      "UPDATE owner_delivery SET last_id=MAX(last_id,?) WHERE singleton=1",
      latest,
    );
  }
  return {
    command,
    read,
    alert,
    incident,
    pendingMail,
    confirmMail,
    close: () => db.close(),
  };
}
