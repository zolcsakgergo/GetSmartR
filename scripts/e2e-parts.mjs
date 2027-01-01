// Splits the browser spec files into parts, one per GitHub machine (see .github/workflows/ci.yml).
// Usage: node scripts/e2e-parts.mjs <part>/<parts> [seconds-file]
// Prints one exact Playwright file selector per line on stdout, and each file's path on stderr. Exits 1 when the
// part is empty, because `pnpm e2e` with no files runs every test on the machine.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { relative } from "node:path";
import { pathToFileURL } from "node:url";

// The entry files Playwright lists under the config's testDir: each top-level suite's file, so a spec in a subfolder
// is included and a helper imported by a spec is not. `name` is the path under testDir (sub/x.spec.ts) and keys the
// seconds file; `file` is the absolute path, which Playwright matches its file arguments against.
export function discoverTestFiles() {
  const out = execFileSync("pnpm", ["exec", "playwright", "test", "--list", "--reporter=json"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const report = JSON.parse(out);
  const root = report.config.rootDir;
  const names = [...new Set(report.suites.map((suite) => suite.file))].sort();
  return names.map((name) => ({
    name,
    path: relative(process.cwd(), `${root}/${name}`),
    file: `${root}/${name}`,
  }));
}

// Playwright reads each command-line file argument as a regex, unanchored: `e2e/zoo.spec.ts` would also select
// zoo.spec.tsx, and the relative path would also select e2e/nested/e2e/zoo.spec.ts. This /…/ literal matches the
// file's absolute path only, anchored at both ends, with every regex character escaped.
export function selectorFor(file) {
  const escaped = file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return `/^${escaped}$/`;
}

// Longest first, each file into the part with the least time so far (ties go to the lower part number).
// A file with no measured time takes the median of the measured ones, so a new file lands mid-list. Timing keys are
// paths under testDir, so a nested spec never takes the time of a top-level file with the same basename.
export function partFiles({ files, seconds, part, parts }) {
  if (!Number.isInteger(part) || !Number.isInteger(parts) || part < 1 || part > parts) {
    throw new Error(`part ${part} of ${parts} is not a part number`);
  }
  const known = Object.values(seconds).sort((a, b) => a - b);
  const middle = known[known.length >> 1];
  const time = (file) => seconds[file.name] ?? middle;
  const load = Array.from({ length: parts }, () => ({ total: 0, files: [] }));
  const longestFirst = [...files].sort((a, b) => time(b) - time(a) || a.name.localeCompare(b.name));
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
  const list = partFiles({ files: discoverTestFiles(), seconds, part, parts });
  if (list.length === 0) {
    console.error(`part ${spec} has no spec files; refusing to run every test`);
    process.exit(1);
  }
  console.error(list.map((file) => file.path).join("\n"));
  console.log(list.map((file) => selectorFor(file.file)).join("\n"));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
