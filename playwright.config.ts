import { defineConfig } from "@playwright/test";

const WEB_PORT = 5199;
const RELAY_PORT = 8787;

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${WEB_PORT}`, browserName: "chromium", headless: true },
  webServer: [
    {
      command: "pnpm --filter @getsmartr/relay dev --var HOST_GRACE_MS:4000",
      url: `http://localhost:${RELAY_PORT}/health`,
      env: { WRANGLER_SEND_METRICS: "false", CI: "1" },
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      // The built app, as a kid would get it, with no development client in it.
      command: `pnpm --filter @getsmartr/web build && pnpm --filter @getsmartr/web exec vite preview --port ${WEB_PORT} --strictPort`,
      url: `http://localhost:${WEB_PORT}/`,
      reuseExistingServer: false,
      timeout: 60_000,
    },
  ],
});
