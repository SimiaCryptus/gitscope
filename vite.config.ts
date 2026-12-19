import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig(({ mode }) => {
  const isServerMode =
    process.env.VITE_GITSCOPE_MODE === "server" || mode === "server";
  const base = process.env.VITE_BASE_PATH || "/";
  const outDir =
    process.env.VITE_OUT_DIR || (isServerMode ? "dist-server" : "dist");
  const apiOrigin = process.env.VITE_API_ORIGIN || "http://127.0.0.1:7878";

  return {
    base,
    define: {
      global: "globalThis",
      ...(isServerMode
        ? { "import.meta.env.VITE_GITSCOPE_MODE": JSON.stringify("server") }
        : {}),
    },
  resolve: {
    alias: {
      buffer: "buffer/",
      ...(isServerMode
        ? {
            "virtual:pwa-register": path.resolve(
              import.meta.dirname,
              "src/pwa-noop.ts",
            ),
          }
        : {}),
    },
  },
  plugins: [
    react(),
    tailwind(),
    ...(!isServerMode
      ? [
          VitePWA({
            registerType: "prompt",
            includeAssets: [
              "favicon.svg",
              "favicon-32.png",
              "apple-touch-icon.png",
              "icon-192.png",
              "icon-512.png",
              "maskable-512.png",
            ],
            manifest: {
              id: base,
              name: "GitScope — Visual Git Workspace",
              short_name: "GitScope",
              description:
                "Local-first Git debugger, conflict lab, and offline workspace",
              start_url: base,
              scope: base,
              theme_color: "#101319",
              background_color: "#101319",
              display: "standalone",
              display_override: ["window-controls-overlay", "standalone"],
              categories: ["developer tools", "productivity"],
              icons: [
                {
                  src: "favicon.svg",
                  sizes: "any",
                  type: "image/svg+xml",
                  purpose: "any",
                },
                {
                  src: "icon-192.png",
                  sizes: "192x192",
                  type: "image/png",
                  purpose: "any",
                },
                {
                  src: "icon-512.png",
                  sizes: "512x512",
                  type: "image/png",
                  purpose: "any",
                },
                {
                  src: "maskable-512.png",
                  sizes: "512x512",
                  type: "image/png",
                  purpose: "maskable",
                },
              ],
            },
            workbox: {
              maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
              globPatterns: ["**/*.{js,css,html,svg,png,woff2}"],
              navigateFallback: "index.html",
              navigateFallbackDenylist: [/^\/git\//],
            },
          }),
        ]
      : []),
  ],
  worker: { format: "es" },
  build: {
    outDir,
    chunkSizeWarningLimit: 1800,
  },
    server: {
      proxy: {
        ...(isServerMode
          ? {
              "/api": {
                target: apiOrigin,
                changeOrigin: true,
              },
            }
          : {}),
        "/git/github.com/SimiaCryptus": {
          target: "https://github.com",
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/git\/github\.com/, ""),
        },
      },
    },
  };
});
