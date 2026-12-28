import { defineConfig } from "vite";
import { packedStrings } from "./packed-strings.ts";

export default defineConfig({
  plugins: [packedStrings()],
  build: {
    target: "es2022",
    outDir: "../../node_modules/.size-core-rooms",
    emptyOutDir: true,
    minify: true,
    lib: { entry: "size-entry.ts", formats: ["es"], fileName: "core-rooms" },
    rollupOptions: {
      output: {
        chunkFileNames: (chunk) =>
          chunk.facadeModuleId?.includes("/content/decks/")
            ? "deck-[name]-[hash].js"
            : "[name]-[hash].js",
      },
    },
  },
});
