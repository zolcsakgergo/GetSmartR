import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { partFiles, specFiles } from "./e2e-parts.mjs";

// The measured seconds file the CI workflow reads, and the real spec folder it splits.
const secondsPath = join(process.cwd(), "scripts/e2e-seconds.json");
const seconds = JSON.parse(readFileSync(secondsPath, "utf8"));

describe("browser test parts", () => {
  // Intent: each browser spec file runs in exactly one CI part (the captain's split brief).
  it("puts every spec file on disk in exactly one of four parts", () => {
    const onDisk = specFiles("e2e");
    const parts = [1, 2, 3, 4].flatMap((part) =>
      partFiles({ files: onDisk, seconds, part, parts: 4 }),
    );
    expect(parts.sort()).toEqual([...onDisk].sort());
  });

  // Intent: a spec file without a measured time gets the middle time, per the captain's brief.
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

  // Intent: an empty part stops the run, because `pnpm e2e` with no files runs every test (captain's brief).
  it("exits non-zero with no output when a part has no spec files", () => {
    const dir = mkdtempSync(join(tmpdir(), "e2e-parts-"));
    try {
      mkdirSync(join(dir, "e2e"));
      const run = spawnSync(
        process.execPath,
        [join(process.cwd(), "scripts/e2e-parts.mjs"), "1/4", secondsPath],
        {
          cwd: dir,
          encoding: "utf8",
        },
      );
      expect(run.status).toBe(1);
      expect(run.stdout).toBe("");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
