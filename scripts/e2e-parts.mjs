// Splits the browser spec files into parts, one per GitHub machine (see .github/workflows/ci.yml).
// Usage: node scripts/e2e-parts.mjs <part>/<parts> [seconds-file]
// Prints the part's spec files, space separated, for `pnpm e2e` to run. Exits 1 when the part is empty,
// because `pnpm e2e` with no files runs every test on the machine.
import { readdirSync, readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// Playwright's default test pattern for .spec and .test files.
const SPEC = /\.(spec|test)\.[cm]?[jt]sx?$/;

export function specFiles(dir) {
  return readdirSync(dir)
    .filter((name) => SPEC.test(name))
    .map((name) => `${dir}/${name}`);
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
  const list = partFiles({ files: specFiles("e2e"), seconds, part, parts });
  if (list.length === 0) {
    console.error(`part ${spec} has no spec files; refusing to run every test`);
    process.exit(1);
  }
  console.log(list.join(" "));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2));
}
