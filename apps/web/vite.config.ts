import { defineConfig } from "vite";
import { isLive, META_CSP, renderHeaders } from "./headers.ts";
import { packedStrings } from "./packed-strings.ts";

export default defineConfig({
  build: {
    target: "es2022",
    modulePreload: false,
    rollupOptions: {
      output: {
        // Nothing here reads a property for its effect, so an unused read can go.
        minify: {
          compress: { treeshake: { propertyReadSideEffects: false } },
          mangle: true,
          codegen: true,
        },
        // Every import repeats its file's hash, which gzip cannot shrink, so the hash is kept short. Seven characters,
        // not six: Rolldown refuses six once a build has more than 64 files (INVALID_OPTION), and seven costs about 40
        // bytes over six on the first load while still telling two versions of one file apart. Hex, because the wider
        // default alphabet compresses worse, by an amount that swings with each build's own hashes.
        hashCharacters: "hex",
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
      // Vite's own helper also handles script preloads, nonces and import maps, none of which this page uses. Its
      // check for a stylesheet already on the page stays: some lists name the page's own, and linking that again would
      // put its rules after a later screen's.
      name: "small-preload-helper",
      apply: "build",
      enforce: "pre",
      load: (id: string) =>
        id === "\0vite/preload-helper.js"
          ? `const styles = {};
export const __vitePreload = (load, deps = []) => Promise.all(deps.map((dep) => styles[dep] ??= document.querySelector(\`link[href="/\${dep}"]\`) || new Promise((ok, no) => {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.crossOrigin = "";
  link.href = "/" + dep;
  link.onload = ok;
  link.onerror = () => {
    link.remove();
    delete styles[dep];
    no(Error(dep));
  };
  document.body.append(link);
}))).then(load);
export const __vitePreloadThunk = (load, deps) => __vitePreload(load, deps).then((run) => run());`
          : undefined,
    },
    {
      // A stylesheet in the head holds back the first paint and every script after it. At the end of the body it leaves
      // the first shell readable, in the browser's language and with a working Reload, while the file is on its way.
      name: "shell-before-styles",
      apply: "build",
      transformIndexHtml: {
        order: "post",
        handler: (html: string) => {
          const link = /\s*<link rel="stylesheet"[^>]*>/.exec(html)?.[0] ?? "";
          return html.replace(link, "").replace("</body>", `${link}\n  </body>`);
        },
      },
    },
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
