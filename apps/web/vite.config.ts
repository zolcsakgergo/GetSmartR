import { defineConfig } from "vite";
import { isLive, META_CSP, renderHeaders } from "./headers.ts";

export default defineConfig({
  build: {
    target: "es2022",
    modulePreload: { polyfill: false },
    rollupOptions: {
      output: {
        // Printed decks are content fetched only for printed play; naming them apart keeps them out of a game's code chunk.
        chunkFileNames: (chunk) =>
          chunk.facadeModuleId?.includes("/content/decks/")
            ? "assets/deck-[name]-[hash].js"
            : "assets/[name]-[hash].js",
      },
    },
  },
  // In development the page is served by Vite and the relay by `pnpm --filter @getsmartr/relay dev`;
  // the proxy makes them one origin, as they are once deployed. The relay allows this port's origin (see
  // its dev script), so keep the port fixed.
  server: {
    port: 5173,
    strictPort: true,
    proxy: { "/arena": { target: "http://localhost:8787", ws: true } },
  },
  plugins: [
    {
      name: "security-headers",
      transformIndexHtml: (html: string) => html.replace("%CSP%", META_CSP),
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "_headers",
          source: renderHeaders(isLive(process.env)),
        });
      },
    },
  ],
});
