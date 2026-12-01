import http from "node:http";
import https from "node:https";
import { randomBytes, timingSafeEqual, createHash } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { openWorkshop, roles } from "./store.mjs";
import { login, screen } from "./pages.mjs";

const hash = (s) => createHash("sha256").update(s).digest();
const token = () => randomBytes(24).toString("base64url");
function secrets(dir) {
  const file = path.join(dir, "test-accounts.json");
  if (!existsSync(file))
    writeFileSync(
      file,
      JSON.stringify(
        Object.fromEntries([...roles, "monitor"].map((r) => [r, token()])),
        null,
        2,
      ),
      { flag: "wx", mode: 0o600 },
    );
  return JSON.parse(readFileSync(file, "utf8"));
}
export function workshopServer({ dir, tls, host = "127.0.0.1", port = 4182 }) {
  if (
    host !== "127.0.0.1" &&
    (!tls || !/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(host))
  )
    throw new Error("Use loopback or a private IPv4 address with TLS.");
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const codes = secrets(dir),
    db = openWorkshop(path.join(dir, "workshop.sqlite")),
    sessions = new Map(),
    attempts = new Map();
  let lastRuntimeAlert = 0;
  async function handle(req, res) {
    const hostname = req.headers.host ?? "";
    if (
      hostname.split(":")[0] !== host &&
      !(host === "127.0.0.1" && hostname.split(":")[0] === "localhost")
    ) {
      res.writeHead(403);
      res.end();
      return;
    }
    const url = new URL(req.url, "http://" + hostname),
      en = url.searchParams.get("lang") === "en";
    const section = url.searchParams.get("section") ?? "",
      q = url.searchParams.get("q") ?? "",
      projectKey = url.searchParams.get("project") ?? "";
    const cookieName = "warsha_training=";
    const cookie = (req.headers.cookie ?? "")
      .split(";")
      .map((v) => v.trim())
      .find((v) => v.startsWith(cookieName))
      ?.slice(cookieName.length);
    const session = sessions.get(cookie);
    const role = session && session.expires > Date.now() ? session.role : null;
    const headers = {
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "same-origin",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'self'; base-uri 'none'",
    };
    const send = (code, body, more = {}) => {
      res.writeHead(code, {
        "Content-Type": "text/html; charset=utf-8",
        ...headers,
        ...more,
      });
      res.end(body);
    };
    const here = "/practice/" + url.search;
    const cookieHeader = (v, age) =>
      "warsha_training=" +
      v +
      "; HttpOnly; SameSite=Strict; Path=/practice/; Max-Age=" +
      age +
      (tls ? "; Secure" : "");
    if (url.pathname === "/healthz") {
      send(200, JSON.stringify({ status: "ok" }), {
        "Content-Type": "application/json",
      });
      return;
    }
    if (
      url.pathname !== "/practice/" &&
      url.pathname !== "/practice/owner-alert" &&
      url.pathname !== "/practice/site-event"
    ) {
      send(404, "");
      return;
    }
    if (req.method === "GET" && url.pathname === "/practice/") {
      send(
        200,
        role
          ? screen(db.read(role), section, en, "", q, projectKey)
          : login(en),
      );
      return;
    }
    if (req.method !== "POST") {
      send(405, "");
      return;
    }
    let body = "";
    for await (const chunk of req) {
      body += chunk;
      if (Buffer.byteLength(body) > 8192) {
        send(413, "");
        return;
      }
    }
    if (url.pathname === "/practice/owner-alert") {
      if (
        !timingSafeEqual(
          hash(req.headers.authorization ?? ""),
          hash("Bearer " + codes.monitor),
        )
      ) {
        send(403, "");
        return;
      }
      const parsed = JSON.parse(body);
      if (!["health", "operations", "test"].includes(parsed.kind)) {
        send(400, "");
        return;
      }
      db.alert(
        {
          test: "وصل تنبيه الاختبار من مراقب الأعطال.",
          health: "تعذّر الوصول إلى الموقع في فحصين متتاليين.",
          operations: "رصد المراقب تعطل عملية أو تجاوزها زمن الاستجابة المحدد.",
        }[parsed.kind],
      );
      send(200, "ok");
      return;
    }
    if (
      req.headers.origin !== (tls ? "https://" : "http://") + hostname ||
      !(req.headers["content-type"] ?? "").startsWith(
        "application/x-www-form-urlencoded",
      )
    ) {
      send(403, "");
      return;
    }
    const f = Object.fromEntries(new URLSearchParams(body));
    if (url.pathname === "/practice/site-event") {
      const messages = {
        cash: "تم تسجيل حركة خزنة في المعاينة المحلية.",
        variance: "يوجد فرق جرد خزنة في المعاينة المحلية.",
        runtime: "حدث خطأ في واجهة المعاينة المحلية.",
      };
      if ((host !== "127.0.0.1" && !role) || !Object.hasOwn(messages, f.kind)) {
        send(403, "");
        return;
      }
      if (f.kind !== "runtime" || Date.now() - lastRuntimeAlert >= 60000) {
        db.alert(messages[f.kind]);
        if (f.kind === "runtime") lastRuntimeAlert = Date.now();
      }
      send(204, "");
      return;
    }
    if (!role) {
      const ip = req.socket.remoteAddress ?? "",
        now = Date.now(),
        bad = (attempts.get(ip) ?? []).filter((n) => now - n < 60000);
      if (bad.length >= 12) {
        send(429, login(en, "انتظر دقيقة ثم حاول مرة أخرى."));
        return;
      }
      const r = roles.find((r) =>
        timingSafeEqual(hash(codes[r]), hash(f.code ?? "")),
      );
      if (!r) {
        attempts.set(ip, [...bad, now]);
        send(401, login(en, "رمز الحساب غير صحيح."));
        return;
      }
      const sid = token();
      for (const [k, v] of sessions) if (v.expires <= now) sessions.delete(k);
      sessions.set(sid, { role: r, expires: now + 8 * 3600000 });
      send(303, "", { "Set-Cookie": cookieHeader(sid, 28800), Location: here });
      return;
    }
    if (f.action === "logout") {
      sessions.delete(cookie);
      send(303, "", { "Set-Cookie": cookieHeader("", 0), Location: here });
      return;
    }
    const { action, request, ...fields } = f;
    try {
      db.command(role, role, request, action, fields);
    } catch (err) {
      if (err.code?.startsWith("ERR_SQLITE")) throw err;
      send(
        422,
        screen(db.read(role), section, en, err.message, q, projectKey, {
          action,
          fields,
        }),
      );
      return;
    }
    send(303, "", { Location: here });
  }
  const listener = (req, res) => {
    handle(req, res).catch(() => {
      try {
        db.alert("تعذّر إكمال طلب في بيئة التشغيل المشتركة.");
      } catch {}
      if (!res.headersSent)
        res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("تعذّر إكمال الطلب.");
    });
  };
  const server = tls
    ? https.createServer(tls, listener)
    : http.createServer(listener);
  server.on("close", () => db.close());
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => resolve(server));
  });
}
if (
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
) {
  const dir =
    process.env.WARSHA_TRAINING_DIR ||
    path.join(homedir(), ".warsha-local", "shared-training");
  const host = process.env.WARSHA_TRAINING_HOST || "127.0.0.1";
  const tls = process.env.WARSHA_TRAINING_CERT
    ? {
        cert: readFileSync(process.env.WARSHA_TRAINING_CERT),
        key: readFileSync(process.env.WARSHA_TRAINING_KEY),
      }
    : undefined;
  const server = await workshopServer({
    dir,
    host,
    port: Number(process.env.WARSHA_TRAINING_PORT ?? 4182),
    tls,
  });
  console.log(
    "Shared training:",
    (tls ? "https" : "http") +
      "://" +
      host +
      ":" +
      server.address().port +
      "/practice/",
  );
}
