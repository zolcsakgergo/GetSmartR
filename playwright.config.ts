import { defineConfig } from "@playwright/test";

// The page and the relay are one origin, as deployed: the built pages are served by the root Worker under
// wrangler dev, which routes /arena/* to the relay Durable Object.
// Wrangler's own default port; GSR_E2E_PORT moves it when something else holds 8787.
const PORT = Number(process.env.GSR_E2E_PORT ?? 8787);

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${PORT}`, browserName: "chromium", headless: true },
  webServer: {
    command: `pnpm build --mode e2e && pnpm --filter @getsmartr/relay dev --port ${PORT} --var HOST_GRACE_MS:4000`,
    url: `http://localhost:${PORT}/arena/health`,
    env: { WRANGLER_SEND_METRICS: "false", CI: "1" },
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
