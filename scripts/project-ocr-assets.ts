import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Plugin } from "vite";

const requireFromProject = createRequire(import.meta.url);
// Tesseract resolves a language code relative to langPath and requires these exact filenames.
export function projectOcrAssets(): Plugin {
  const files = new Map(
    ["ara", "eng"].map((code) => [
      "/project-ocr/" + code + ".traineddata.gz",
      requireFromProject.resolve(
        "@tesseract.js-data/" +
          code +
          "/4.0.0_best_int/" +
          code +
          ".traineddata.gz",
      ),
    ]),
  );
  return {
    name: "warsha-project-ocr-models",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = files.get(req.url?.split("?")[0] ?? "");
        if (!path) return next();
        res.setHeader("Content-Type", "application/octet-stream");
        res.end(readFileSync(path));
      });
    },
    generateBundle() {
      if (this.environment.name !== "client") return;
      for (const [name, path] of files)
        this.emitFile({
          type: "asset",
          fileName: name.slice(1),
          source: readFileSync(path),
        });
    },
  };
}
