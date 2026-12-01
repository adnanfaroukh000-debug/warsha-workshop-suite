import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { projectOcrAssets } from "../scripts/project-ocr-assets";

const root = fileURLToPath(new URL("../", import.meta.url));
const preview = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const localBackend = preview("./backend.ts");
const csp = [
  "default-src 'self'",
  "connect-src 'self'",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "worker-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self' data:",
  "img-src 'self' data: blob:",
  "frame-src 'self'",
  "frame-ancestors 'self'",
  "form-action 'none'",
  "base-uri 'none'",
  "object-src 'none'",
].join("; ");

export default defineConfig({
  root,
  publicDir: preview("./public"),
  envDir: false,
  envPrefix: [],
  optimizeDeps: { include: ["pdfjs-dist", "tesseract.js"] },
  resolve: {
    alias: [
      { find: "@/integrations/external/client", replacement: localBackend },
      {
        find: "@/integrations/supabase/auth-attacher",
        replacement: preview("./auth-attacher.ts"),
      },
      {
        find: "@/lib/pdf-import/analyze.server",
        replacement: preview("./pdf-analysis.ts"),
      },
      { find: "@", replacement: preview("../src") },
    ],
  },
  server: {
    host: "127.0.0.1",
    port: 4176,
    strictPort: true,
    hmr: false,
    proxy: { "/practice/": { target: "http://127.0.0.1:4182" } },
    fs: { allow: [root, realpathSync(preview("../node_modules"))] },
  },
  plugins: [
    projectOcrAssets(),
    {
      name: "warsha-isolated-preview",
      configResolved(config) {
        if (
          config.command !== "serve" ||
          config.mode !== "warsha-isolated" ||
          config.server.host !== "127.0.0.1"
        ) {
          throw new Error(
            "The isolated preview must run in warsha-isolated mode on 127.0.0.1.",
          );
        }
      },
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          response.setHeader("Content-Security-Policy", csp);
          response.setHeader("Cache-Control", "no-store");
          const path = new URL(request.url ?? "/", "http://127.0.0.1").pathname;
          const product =
            /^\/__l5e\/assets-v1\/[^/]+\/product-(\d{2})\.png$/.exec(path);
          if (product)
            request.url = `/preview-product-images/product-${product[1]}.jpg`;
          else if (/^\/(?:api|_server|__l5e)(?:\/|$)/.test(path)) {
            response.statusCode = 404;
            response.end("Unavailable in the isolated preview.");
            return;
          }
          next();
        });
      },
    },
    tailwind(),
    tanstackStart({ server: { entry: "server" } }),
    react(),
  ],
});
