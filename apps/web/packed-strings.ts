import { readFileSync } from "node:fs";
import type { Plugin } from "vite";

const CATALOG = /^@getsmartr\/content\/(strings|help)\/(en|hu)\.json$/;

/**
 * Builds the English and Hungarian catalogs as one set of keys and two columns of texts, because a second copy of the
 * keys costs about 1 KB gzipped on first load and about 100 bytes in How to play. Each import still gives what its
 * JSON file holds, in the file's order. One set of keys can only stand for both files while their keys match, so a
 * build with any difference fails.
 */
export function packedStrings(content = new URL("../../content/", import.meta.url)): Plugin {
  const read = (catalog: string, locale: string): unknown =>
    JSON.parse(readFileSync(new URL(`${catalog}/${locale}.json`, content), "utf8"));
  return {
    name: "packed-strings",
    apply: "build",
    enforce: "pre",
    resolveId(source) {
      const [, catalog, locale] = CATALOG.exec(source) ?? [];
      // Without ".json" in the id, or Vite would parse the generated code as JSON.
      return catalog && `\0${catalog}-${locale}`;
    },
    load(id) {
      const [, catalog, locale] = /^\0(strings|help)-(en|hu)$/.exec(id) ?? [];
      if (!catalog) return;
      const en = read(catalog, "en");
      const hu = read(catalog, "hu");
      if (locale === "hu")
        return `import { column } from "@getsmartr/content/${catalog}/en.json";
export default column(${JSON.stringify(texts(hu))});`;
      const at = mismatch(en, hu);
      if (at)
        this.error(
          `The English and Hungarian ${catalog} files need the same keys in the same order: ${at}.`,
        );
      // The strings are one flat list of keys; the guide nests, so it keeps its shape with a 0 for each text.
      const column =
        catalog === "strings"
          ? `const keys = ${JSON.stringify(Object.keys(en as object))};
export const column = (texts) => Object.fromEntries(keys.map((key, i) => [key, texts[i]]));`
          : `const shape = ${JSON.stringify(en, (_, v) => (typeof v === "string" ? 0 : v))};
export const column = (texts) => {
  let i = 0;
  const fill = (at) => {
    if (at === 0) return texts[i++];
    if (Array.isArray(at)) return at.map(fill);
    return Object.fromEntries(Object.entries(at).map(([key, v]) => [key, fill(v)]));
  };
  return fill(shape);
};`;
      return `${column}
export default column(${JSON.stringify(texts(en))});`;
    },
  };
}

/** Every text in a catalog, in file order. */
const texts = (at: unknown): string[] =>
  typeof at === "string" ? [at] : Object.values(at as object).flatMap(texts);

/** The first place where two catalogs differ in shape, in words; nothing when they match. */
function mismatch(en: unknown, hu: unknown, path = ""): string | undefined {
  if (typeof en !== "object" || typeof hu !== "object")
    return typeof en === typeof hu ? undefined : `${path} is not the same kind of value in both`;
  const a = Object.keys(en as object);
  const b = Object.keys(hu as object);
  const under = (key: string) => (path ? `${path}.${key}` : key);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const key = a[i];
    const other = b[i];
    if (key === undefined || key !== other)
      return `entry ${i + 1}${path && ` of ${path}`} is ${key === undefined ? "missing" : under(key)} in English and ${other === undefined ? "missing" : under(other)} in Hungarian`;
    const inside = mismatch(
      (en as Record<string, unknown>)[key],
      (hu as Record<string, unknown>)[key],
      under(key),
    );
    if (inside) return inside;
  }
}
