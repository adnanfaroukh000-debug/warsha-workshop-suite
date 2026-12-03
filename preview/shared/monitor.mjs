import { openWorkshop } from "./store.mjs";
import { checkHealth } from "../../scripts/check-health.mjs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { mkdirSync, existsSync } from "node:fs";
import { pathToFileURL } from "node:url";

export async function deliverPending(db, send) {
  const batch = db.pendingMail();
  if (!batch.total) return;
  await send(batch.total);
  db.confirmMail(batch.latest);
}

export function ownerMailCommand(total, env, windowsConfig) {
  if (env.WARSHA_OWNER_SMTP_HOST) {
    return [
      env.WARSHA_MAIL_PYTHON ||
        (process.platform === "win32" ? "python" : "python3"),
      [
        fileURLToPath(
          new URL("../../scripts/notify-owner.py", import.meta.url),
        ),
        "alert",
        String(total),
      ],
    ];
  }
  if (windowsConfig) {
    return [
      "pwsh.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-File",
        fileURLToPath(
          new URL("../../scripts/owner-mail-windows.ps1", import.meta.url),
        ),
        "-SendPending",
        "-Count",
        String(total),
      ],
    ];
  }
  return null;
}

export async function checkLocalSite(db, target, label, delay = 1000) {
  const outcome = await checkHealth({
    healthUrl: target,
    local: true,
    retryDelayMs: delay,
  });
  db.incident(label, outcome.state !== "healthy");
  return outcome.state;
}
if (
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
) {
  const dir =
    process.env.WARSHA_TRAINING_DIR ||
    path.join(homedir(), ".warsha-local", "shared-training");
  mkdirSync(dir, { recursive: true });
  const db = openWorkshop(path.join(dir, "workshop.sqlite"));
  let running = false;
  async function check() {
    if (running) return;
    running = true;
    try {
      await checkLocalSite(
        db,
        "http://127.0.0.1:4176/healthz",
        "المعاينة المحلية",
      );
      await checkLocalSite(
        db,
        "http://127.0.0.1:4182/healthz",
        "المعاينة المشتركة",
      );
      const windowsConfig =
        process.platform === "win32" &&
        existsSync(path.join(homedir(), ".warsha-local", "owner-mail.xml"));
      if (windowsConfig || process.env.WARSHA_OWNER_SMTP_HOST) {
        await deliverPending(db, (total) => {
          const [program, args] = ownerMailCommand(
            total,
            process.env,
            windowsConfig,
          );
          return promisify(execFile)(program, args, {
            timeout: 25000,
            windowsHide: true,
          });
        });
      }
    } catch {
      console.error(
        "Could not complete the local monitoring or owner delivery check.",
      );
    } finally {
      running = false;
    }
  }
  await check();
  setInterval(check, 60000);
}
