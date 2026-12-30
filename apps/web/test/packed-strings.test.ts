import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, type InlineConfig, type Rolldown } from "vite";
import { afterEach, describe, expect, it } from "vitest";
import { packedStrings } from "../packed-strings.ts";

// Intent, from the requests to pack the words and then the guide: both rebuilt catalogs and their key order equal the
// source files exactly, the build holds one set of keys, and a missing, extra or moved key fails the build.
type Words = Record<string, string>;
const root = fileURLToPath(new URL("..", import.meta.url));
const read = (catalog: string, locale: string) =>
  JSON.parse(
    readFileSync(new URL(`../../../content/${catalog}/${locale}.json`, import.meta.url), "utf8"),
  );
const source = (locale: string): Words => read("strings", locale);

const textModule = fileURLToPath(new URL("../../../packages/core/src/text.ts", import.meta.url));

/** The code Vite builds from a module; by default core's text module, which exports both word maps. */
async function buildText(config: InlineConfig, entry = textModule): Promise<string> {
  const built = (await build({
    root,
    logLevel: "silent",
    ...config,
    build: { write: false, lib: { entry, formats: ["es"], fileName: "text" } },
  })) as Rolldown.RolldownOutput[];
  const chunk = built.flatMap((b) => b.output).find((o) => o.type === "chunk");
  if (!chunk) throw new Error("Vite built no code");
  return chunk.code;
}

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true });
});
function temporary(): string {
  const dir = mkdtempSync(join(tmpdir(), "packed-"));
  dirs.push(dir);
  return dir;
}
/** A content folder holding one catalog's two files. */
function catalogs(catalog: string, en: unknown, hu: unknown): URL {
  const dir = temporary();
  mkdirSync(join(dir, catalog));
  writeFileSync(join(dir, catalog, "en.json"), JSON.stringify(en));
  writeFileSync(join(dir, catalog, "hu.json"), JSON.stringify(hu));
  return pathToFileURL(`${dir}/`);
}
/** A module that exports both How to play catalogs, as the guide's screen imports them. */
function guideModule(): string {
  const entry = join(temporary(), "guide.js");
  writeFileSync(
    entry,
    `import en from "@getsmartr/content/help/en.json";
import hu from "@getsmartr/content/help/hu.json";
export const guide = { en, hu };`,
  );
  return entry;
}

describe("the packed English and Hungarian words", () => {
  it.each(["vite.config.ts", "size-core-rooms.config.ts"])(
    "equal the source files, key order included, from one key list (%s)",
    async (configFile) => {
      const code = await buildText({ configFile: join(root, configFile) });
      const { strings } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
      for (const locale of ["en", "hu"])
        expect(Object.entries(strings[locale])).toEqual(Object.entries(source(locale)));
      expect(code.split("skill.compare.to1000")).toHaveLength(2);
    },
  );

  it.each<[string, (hu: Words) => Words, RegExp]>([
    [
      "a missing key",
      ({ "game.race": _, ...rest }) => rest,
      /entry 3 is game\.race in English and game\.survival in Hungarian/,
    ],
    [
      "an extra key",
      (hu) => ({ ...hu, "game.chess": "Sakk" }),
      /is missing in English and game\.chess in Hungarian/,
    ],
    [
      "a moved key",
      ({ "room.name": name = "", ...rest }) => ({ ...rest, "room.name": name }),
      /entry 1 is room\.name in English and game\.sprint in Hungarian/,
    ],
  ])("stop the build on %s", async (_, change, message) => {
    const plugins = [packedStrings(catalogs("strings", source("en"), change(source("hu"))))];
    await expect(buildText({ configFile: false, plugins })).rejects.toThrow(message);
  });
});

describe("the packed How to play guide", () => {
  it("equals the source files, key order included, from one set of keys", async () => {
    const code = await buildText({ configFile: join(root, "vite.config.ts") }, guideModule());
    const { guide } = await import(`data:text/javascript,${encodeURIComponent(code)}`);
    for (const locale of ["en", "hu"])
      expect(JSON.stringify(guide[locale])).toBe(JSON.stringify(read("help", locale)));
    expect(code.split("feedbackTitle")).toHaveLength(2);
  });

  it.each<[string, unknown, RegExp]>([
    [
      "a moved key inside a section",
      { basics: { title: "a", nav: "b" } },
      /entry 1 of basics is basics\.nav in English and basics\.title in Hungarian/,
    ],
    [
      "a list one line short",
      { basics: { nav: "a", title: "b", parts: ["c"] } },
      /entry 2 of basics\.parts is basics\.parts\.1 in English and missing in Hungarian/,
    ],
  ])("stops the build on %s", async (_, hu, message) => {
    const en = { basics: { nav: "a", title: "b", parts: ["c", "d"] } };
    const plugins = [packedStrings(catalogs("help", en, hu))];
    await expect(buildText({ configFile: false, plugins }, guideModule())).rejects.toThrow(message);
  });
});
