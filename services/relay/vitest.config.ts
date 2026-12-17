import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "../../wrangler.jsonc" },
      miniflare: { bindings: { LOCAL_DEV: "1", HOST_GRACE_MS: "300", MAX_LIFE_MS: "60000" } },
    }),
  ],
  test: { include: ["test/**/*.test.ts"] },
});
