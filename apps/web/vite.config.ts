import { defineConfig } from "vite";
import { isLive, META_CSP, renderHeaders } from "./headers.ts";
import { packedStrings } from "./packed-strings.ts";

export default defineConfig({
  build: {
    target: "es2022",
    modulePreload: false,
    rollupOptions: {
      output: {
        // Every import repeats its file's hash, which gzip cannot shrink, so the hash is kept short. Seven characters,
        // not six: Rolldown refuses six once a build has more than 64 files (INVALID_OPTION), and seven costs about 40
        // bytes over six on the first load while still telling two versions of one file apart.
        entryFileNames: "assets/[name]-[hash:7].js",
        // Printed decks are content fetched only for printed play; naming them apart keeps them out of a game's code chunk.
        chunkFileNames: (chunk) =>
          chunk.facadeModuleId?.includes("/content/decks/")
            ? "assets/deck-[name]-[hash:7].js"
            : "assets/[name]-[hash:7].js",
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
    packedStrings(),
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
