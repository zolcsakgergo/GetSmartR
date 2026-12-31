import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { discoverTestFiles, partFiles, selectorFor } from "./e2e-parts.mjs";

const secondsPath = join(process.cwd(), "scripts/e2e-seconds.json");
const seconds = JSON.parse(readFileSync(secondsPath, "utf8"));

// Playwright's default test pattern, used here as the independent oracle: a walk of the folder on disk.
const SPEC = /\.(spec|test)\.[cm]?[jt]sx?$/;
const onDisk = readdirSync("e2e", { recursive: true })
  .filter((name) => SPEC.test(name))
  .sort();

// Reads a selector the way Playwright does: a /…/ literal is a regex with its own flags.
function selects(selector, path) {
  const match = selector.match(/^\/(.*)\/([gi]*)$/);
  return new RegExp(match[1], match[2]).test(path);
}

describe("browser test parts", () => {
  it("discovers the same spec files that are on disk under e2e", () => {
    expect(discoverTestFiles().map((file) => file.name)).toEqual(onDisk);
  });

  it("puts every discovered file in exactly one of four parts", () => {
    const files = discoverTestFiles();
    const parts = [1, 2, 3, 4].flatMap((part) => partFiles({ files, seconds, part, parts: 4 }));
    expect(parts.map((file) => file.name).sort()).toEqual(onDisk);
  });

  // Two parts. b.spec.ts is measured at 100s; sub/b.spec.ts has the same basename but no time of its own, so it
  // takes the median of 10, 20 and 100, which is 20. Longest first: b; then d and sub/b (20s, name order), then c.
  // d goes to part 2, sub/b joins it (40s), and c (10s) joins it (50s), against 100s in part 1.
  it("gives a nested file its own timing key, not a top-level file's time with the same basename", () => {
    const files = [
      { name: "b.spec.ts", path: "e2e/b.spec.ts", file: "/repo/e2e/b.spec.ts" },
      { name: "sub/b.spec.ts", path: "e2e/sub/b.spec.ts", file: "/repo/e2e/sub/b.spec.ts" },
      { name: "c.spec.ts", path: "e2e/c.spec.ts", file: "/repo/e2e/c.spec.ts" },
      { name: "d.spec.ts", path: "e2e/d.spec.ts", file: "/repo/e2e/d.spec.ts" },
    ];
    const measured = { "b.spec.ts": 100, "c.spec.ts": 10, "d.spec.ts": 20 };
    const part = (n) =>
      partFiles({ files, seconds: measured, part: n, parts: 2 }).map((file) => file.name);
    expect(part(1)).toEqual(["b.spec.ts"]);
    expect(part(2)).toEqual(["d.spec.ts", "sub/b.spec.ts", "c.spec.ts"]);
  });

  // Playwright takes each argument as a regex. The selector must match its own absolute path and no other path:
  // not a longer name, not a similar name in the same folder, and not a nested folder ending in the same path.
  it("selects a spec file's absolute path and no other path", () => {
    const selector = selectorFor("/repo/e2e/zoo.spec.ts");
    expect(selects(selector, "/repo/e2e/zoo.spec.ts")).toBe(true);
    expect(selects(selector, "/repo/e2e/zoo.spec.tsx")).toBe(false);
    expect(selects(selector, "/repo/e2e/zoo.spec.ts.bak")).toBe(false);
    expect(selects(selector, "/repo/xe2e/zoo.spec.ts")).toBe(false);
    expect(selects(selector, "/repo/e2e/zoo-solo.spec.ts")).toBe(false);
    expect(selects(selector, "/repo/e2e/nested/e2e/zoo.spec.ts")).toBe(false);
    expect(selects(selector, "/other/repo/e2e/zoo.spec.ts")).toBe(false);
  });

  // A part past the number of spec files is empty: the command must stop with no selectors on stdout.
  it("exits non-zero with no selector output when a part has no spec files", () => {
    const count = onDisk.length;
    const run = spawnSync(
      process.execPath,
      ["scripts/e2e-parts.mjs", `${count + 1}/${count + 1}`, secondsPath],
      {
        cwd: process.cwd(),
        encoding: "utf8",
      },
    );
    expect(run.status).toBe(1);
    expect(run.stdout).toBe("");
    expect(run.stderr).toContain("refusing to run every test");
  });
});
