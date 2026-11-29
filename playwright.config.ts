import { existsSync } from "node:fs";
import { defineConfig } from "@playwright/test";

const basePath = process.env.VITE_BASE_PATH || "/";
const baseURL = `http://127.0.0.1:5175${basePath}`;
const hasSystemChrome = existsSync("/opt/google/chrome/chrome");

export default defineConfig({
  testDir: "./e2e",
  timeout: 90000,
  use: {
    baseURL,
    channel: !process.env.CI && hasSystemChrome ? "chrome" : undefined,
    viewport: { width: 1440, height: 1000 },
    trace: "retain-on-failure",
  },
  webServer: {
    command: "npx vite preview --host 127.0.0.1 --port 5175",
    url: baseURL,
    reuseExistingServer: !process.env.CI,
  },
  workers: 1,
});
