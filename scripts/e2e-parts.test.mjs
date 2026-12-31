import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { partFiles } from "./e2e-parts.mjs";

const secondsPath = join(process.cwd(), "scripts/e2e-seconds.json");
const seconds = JSON.parse(readFileSync(secondsPath, "utf8"));

describe("browser test parts", () => {
  it("puts every file Playwright lists in exactly one of four parts", () => {
    // Playwright's own raw listing, read here directly rather than through the splitter's discovery.
    const listed = JSON.parse(
      execFileSync("pnpm", ["exec", "playwright", "test", "--list", "--reporter=json"], {
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
      }),
    );
    const expected = new Set();
    const walk = (suite) => {
      for (const spec of suite.specs ?? []) {
        expected.add(relative(process.cwd(), `${listed.config.projects[0].testDir}/${spec.file}`));
      }
      for (const child of suite.suites ?? []) walk(child);
    };
    listed.suites.forEach(walk);

    const parts = [1, 2, 3, 4].flatMap((part) =>
      partFiles({ files: [...expected], seconds, part, parts: 4 }),
    );
    expect(parts.sort()).toEqual([...expected].sort());
  });

  // Two parts; a=100s, b=50s, c=10s measured; new has no time, so it counts as the median 50s.
  // Longest first: a, then b and new (50s, name order), then c. b takes part 2, then new joins part 2 (100s),
  // and c goes to part 1 on the tie at 100s, making part 1 total 110s.
  it("gives a file with no measured time the median time and places it mid-list", () => {
    const files = ["e2e/a.spec.ts", "e2e/b.spec.ts", "e2e/c.spec.ts", "e2e/new.spec.ts"];
    const measured = { "a.spec.ts": 100, "b.spec.ts": 50, "c.spec.ts": 10 };
    expect(partFiles({ files, seconds: measured, part: 1, parts: 2 })).toEqual([
      "e2e/a.spec.ts",
      "e2e/c.spec.ts",
    ]);
    expect(partFiles({ files, seconds: measured, part: 2, parts: 2 })).toEqual([
      "e2e/b.spec.ts",
      "e2e/new.spec.ts",
    ]);
  });

  // 50 parts for 41 files: part 45 gets nothing. The command must stop with no file list on stdout.
  it("exits non-zero with no output when a part has no spec files", () => {
    const run = spawnSync(
      process.execPath,
      [join(process.cwd(), "scripts/e2e-parts.mjs"), "45/50", secondsPath],
      {
        cwd: process.cwd(),
        encoding: "utf8",
      },
    );
    expect(run.status).toBe(1);
    expect(run.stdout).toBe("");
  });
});
