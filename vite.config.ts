import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
const base = process.env.VITE_BASE_PATH || "/";

export default defineConfig({
  base,
  define: { global: "globalThis" },
  resolve: { alias: { buffer: "buffer/" } },
  plugins: [
    react(),
    tailwind(),
    VitePWA({
      registerType: "prompt",
      includeAssets: [
        "icon.svg",
        "apple-touch-icon.png",
        "pwa-192x192.png",
        "pwa-512x512.png",
        "pwa-maskable-512x512.png",
      ],
      manifest: {
        id: base,
        name: "GitScope — Visual Git Workspace",
        short_name: "GitScope",
        description: "Local-first Git debugger, conflict lab, and offline workspace",
        start_url: base,
        scope: base,
        theme_color: "#101319",
        background_color: "#101319",
        display: "standalone",
        display_override: ["window-controls-overlay", "standalone"],
        categories: ["developer tools", "productivity"],
        icons: [
          {
            src: "icon.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any",
          },
          {
            src: "pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "pwa-maskable-512x512.png",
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
  ],
  worker: { format: "es" },
  build: { chunkSizeWarningLimit: 1800 },
  server: {
    proxy: {
      "/git/github.com/SimiaCryptus": {
        target: "https://github.com",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/git\/github\.com/, ""),
      },
    },
  },
});
