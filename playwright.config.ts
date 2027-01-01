import { defineConfig } from "@playwright/test";

// The page and the relay are one origin, as deployed: the built pages are served by the root Worker under
// wrangler dev, which routes /arena/* to the relay Durable Object.
// Wrangler's own default port; GSR_E2E_PORT moves it when something else holds 8787.
const PORT = Number(process.env.GSR_E2E_PORT ?? 8787);

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  fullyParallel: false,
  // One test at a time on each machine. CI runs the files in four parts on four machines instead (see
  // .github/workflows/ci.yml), so the speed comes from the machines. Two tests on one machine slow each page
  // and have broken timing-sensitive tests before (GETS-112, GETS-181, GETS-91).
  workers: 1,
  // On CI each part writes a blob report. The CI workflow uploads the reports of the parts that did not pass, and its
  // last job merges only those.
  reporter: process.env.CI ? [["blob"], ["list"]] : [["list"]],
  use: { baseURL: `http://localhost:${PORT}`, browserName: "chromium", headless: true },
  webServer: {
    command: `pnpm build --mode e2e && pnpm --filter @getsmartr/relay dev --port ${PORT} --var HOST_GRACE_MS:4000`,
    url: `http://localhost:${PORT}/arena/health`,
    env: { WRANGLER_SEND_METRICS: "false", CI: "1" },
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
