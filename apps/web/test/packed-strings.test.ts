import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, type InlineConfig, type Rolldown } from "vite";
import { afterEach, describe, expect, it } from "vitest";
import { packedStrings } from "../packed-strings.ts";

// Intent, from the request to pack the words: both rebuilt maps and their key order equal the source files exactly,
// the build holds one key list, and a missing or extra key fails the build.
type Words = Record<string, string>;
const root = fileURLToPath(new URL("..", import.meta.url));
const source = (locale: string): Words =>
  JSON.parse(
    readFileSync(new URL(`../../../content/strings/${locale}.json`, import.meta.url), "utf8"),
  );

/** The code Vite builds from core's text module, which exports both maps. */
async function buildText(config: InlineConfig): Promise<string> {
  const entry = fileURLToPath(new URL("../../../packages/core/src/text.ts", import.meta.url));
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

  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true });
  });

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
    const dir = mkdtempSync(join(tmpdir(), "strings-"));
    dirs.push(dir);
    writeFileSync(join(dir, "en.json"), JSON.stringify(source("en")));
    writeFileSync(join(dir, "hu.json"), JSON.stringify(change(source("hu"))));
    const plugins = [packedStrings(pathToFileURL(`${dir}/`))];
    await expect(buildText({ configFile: false, plugins })).rejects.toThrow(message);
  });
});
