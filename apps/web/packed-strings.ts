import { readFileSync } from "node:fs";
import type { Plugin } from "vite";

const CATALOG = /^@getsmartr\/content\/strings\/(en|hu)\.json$/;

/**
 * Builds the English and Hungarian string catalogs as one key list and two columns of texts, because a second copy of
 * the keys costs about 1 KB gzipped on first load. Each import still gives the map its JSON file holds, in the file's
 * order. One list can only stand for both files while their keys match, so a build with any difference fails.
 */
export function packedStrings(dir = new URL("../../content/strings/", import.meta.url)): Plugin {
  const read = (locale: string): Record<string, string> =>
    JSON.parse(readFileSync(new URL(`${locale}.json`, dir), "utf8"));
  return {
    name: "packed-strings",
    apply: "build",
    enforce: "pre",
    resolveId(source) {
      const locale = CATALOG.exec(source)?.[1];
      // Without ".json" in the id, or Vite would parse the generated code as JSON.
      return locale && `\0strings-${locale}`;
    },
    load(id) {
      if (id === "\0strings-hu")
        return `import { column } from "@getsmartr/content/strings/en.json";
export default column(${JSON.stringify(Object.values(read("hu")))});`;
      if (id !== "\0strings-en") return;
      const en = read("en");
      const keys = Object.keys(en);
      const huKeys = Object.keys(read("hu"));
      for (let i = 0; i < Math.max(keys.length, huKeys.length); i++)
        if (keys[i] !== huKeys[i])
          this.error(
            `en.json and hu.json need the same keys in the same order: entry ${i + 1} is ${keys[i] ?? "missing"} in English and ${huKeys[i] ?? "missing"} in Hungarian.`,
          );
      return `const keys = ${JSON.stringify(keys)};
export const column = (texts) => Object.fromEntries(keys.map((key, i) => [key, texts[i]]));
export default column(${JSON.stringify(Object.values(en))});`;
    },
  };
}
