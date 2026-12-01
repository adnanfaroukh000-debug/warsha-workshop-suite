import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const children = new Set();
let stopping = false;
function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill();
}
function launch(args) {
  const child = spawn(process.execPath, args, {
    cwd: root,
    stdio: "inherit",
    windowsHide: true,
  });
  children.add(child);
  child.on("error", () => stop(1));
  child.on("exit", (code) => {
    children.delete(child);
    stop(code ?? 1);
  });
}
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => stop(0));
launch(["preview/shared/server.mjs"]);
launch([
  "node_modules/vite/bin/vite.js",
  "dev",
  "--config",
  "preview/vite.config.ts",
  "--mode",
  "warsha-isolated",
  ...process.argv.slice(2),
]);
// Allow local compilation before the monitor starts checking availability.
for (let i = 0; i < 60 && !stopping; i++) {
  try {
    const statuses = await Promise.all(
      [4176, 4182].map(async (port) => {
        const response = await fetch("http://127.0.0.1:" + port + "/healthz", {
          signal: AbortSignal.timeout(1000),
        });
        return response.ok && (await response.json()).status === "ok";
      }),
    );
    if (statuses.every(Boolean)) break;
  } catch {}
  await new Promise((resolve) => setTimeout(resolve, 1000));
}
if (!stopping) launch(["preview/shared/monitor.mjs"]);
