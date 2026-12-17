// The pages may talk to no address but their own, and "their own" is never written in the files: the page and
// the relay share one origin, so every address is relative. Any absolute address left in a built file is
// therefore a request to someone else (or a stray development address) and fails the check.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Exact addresses that may appear, each with the reason. Empty on purpose.
const ALLOWED = new Set();

const ABSOLUTE = /\b(?:https?|wss?|ftp):\/\/[^\s"'`<>)\\]+/g;
// Protocol-relative addresses in quotes or url(), such as "//cdn.example/x.js".
const PROTOCOL_RELATIVE = /(?<=["'(])\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+[^\s"'`<>)\\]*/gi;

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else yield path;
  }
}

/** Every absolute address named in the files under `dir`, as `{ file, address }`. */
export function foreignAddresses(dir) {
  const found = [];
  for (const file of walk(dir)) {
    const text = readFileSync(file, "utf8");
    for (const re of [ABSOLUTE, PROTOCOL_RELATIVE]) {
      for (const match of text.matchAll(re)) {
        if (!ALLOWED.has(match[0]))
          found.push({ file: file.slice(dir.length + 1), address: match[0] });
      }
    }
  }
  return found;
}
