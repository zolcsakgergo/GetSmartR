import { defineConfig } from "@playwright/test";

// The page and the relay are one origin, as deployed: the built pages are served by the root Worker under
// wrangler dev, which routes /arena/* to the relay Durable Object.
const PORT = 8787;

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${PORT}`, browserName: "chromium", headless: true },
  webServer: {
    command: `pnpm build && pnpm --filter @getsmartr/relay dev --var HOST_GRACE_MS:4000`,
    url: `http://localhost:${PORT}/arena/health`,
    env: { WRANGLER_SEND_METRICS: "false", CI: "1" },
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
