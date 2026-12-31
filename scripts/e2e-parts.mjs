// Splits the browser spec files into parts, one per GitHub machine (see .github/workflows/ci.yml).
// Usage: node scripts/e2e-parts.mjs <part>/<parts> [seconds-file]
// Prints the part's spec files, one per line, for `pnpm e2e` to run. Exits 1 when the part is empty,
// because `pnpm e2e` with no files runs every test on the machine.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { pathToFileURL } from "node:url";

// The files Playwright itself finds under the config's testDir, so a spec in a subfolder or a new .test.tsx
// file cannot be left out. Paths come back relative to the repository root, such as e2e/zoo.spec.ts.
export function discoverSpecFiles() {
  const out = execFileSync("pnpm", ["exec", "playwright", "test", "--list", "--reporter=json"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const report = JSON.parse(out);
  const files = new Set();
  const walk = (suite) => {
    for (const spec of suite.specs ?? [])
      files.add(relative(process.cwd(), `${report.config.projects[0].testDir}/${spec.file}`));
    for (const child of suite.suites ?? []) walk(child);
  };
  report.suites.forEach(walk);
  return [...files].sort();
}

// Longest first, each file into the part with the least time so far (ties go to the lower part number).
// A file with no measured time takes the median of the measured ones, so a new file lands mid-list.
export function partFiles({ files, seconds, part, parts }) {
  if (!Number.isInteger(part) || !Number.isInteger(parts) || part < 1 || part > parts) {
    throw new Error(`part ${part} of ${parts} is not a part number`);
  }
  const known = Object.values(seconds).sort((a, b) => a - b);
  const middle = known[known.length >> 1];
  const time = (file) => seconds[file.split("/").pop()] ?? middle;
  const load = Array.from({ length: parts }, () => ({ total: 0, files: [] }));
  const longestFirst = [...files].sort((a, b) => time(b) - time(a) || a.localeCompare(b));
  for (const file of longestFirst) {
    const emptiest = load.reduce((least, next) => (next.total < least.total ? next : least));
    emptiest.total += time(file);
    emptiest.files.push(file);
  }
  return load[part - 1].files;
}

function main(argv) {
  const [spec, secondsPath = "scripts/e2e-seconds.json"] = argv;
  const [part, parts] = (spec ?? "").split("/").map(Number);
  const seconds = JSON.parse(readFileSync(secondsPath, "utf8"));
  const list = partFiles({ files: discoverSpecFiles(), seconds, part, parts });
  if (list.length === 0) {
    console.error(`part ${spec} has no spec files; refusing to run every test`);
    process.exit(1);
  }
  console.log(list.join("\n"));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
