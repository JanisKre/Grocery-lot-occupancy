import { readFileSync } from "fs";
import { resolve } from "path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const { version } = JSON.parse(
  readFileSync(resolve(__dirname, "package.json"), "utf-8"),
) as { version: string };

// GitHub Pages sends no headers of our own, so the policy is a meta tag: only
// the site's own files, nothing a visitor does reaches another host. Build
// only: the dev server injects an inline script for hot reloading.
const CSP = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "frame-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join("; ");

function contentSecurityPolicy(): Plugin {
  return {
    name: "site-content-security-policy",
    apply: "build",
    transformIndexHtml: () => [
      {
        tag: "meta",
        attrs: { "http-equiv": "Content-Security-Policy", content: CSP },
        injectTo: "head-prepend",
      },
    ],
  };
}

/**
 * The project website with its live demos (src/site/README.md), published by
 * .github/workflows/pages.yml. Reuses the app's React, Tailwind theme and
 * components; it is never part of the Electron app. Output: dist/site/
 * (git-ignored).
 */
export default defineConfig({
  root: resolve(__dirname, "src/site"),
  // Works below the repository's path on GitHub Pages and on a domain.
  base: "./",
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [react(), tailwindcss(), contentSecurityPolicy()],
  resolve: {
    alias: {
      "@renderer": resolve(__dirname, "src/renderer/src"),
      "@shared": resolve(__dirname, "src/shared"),
    },
  },
  server: { port: 5290, strictPort: true },
  preview: { port: 5290, strictPort: true },
  build: {
    outDir: resolve(__dirname, "dist/site"),
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      input: {
        home: resolve(__dirname, "src/site/index.html"),
        demo: resolve(__dirname, "src/site/demo/index.html"),
      },
    },
  },
});
