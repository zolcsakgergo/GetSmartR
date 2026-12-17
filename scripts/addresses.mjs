// The pages may talk to no address but their own, and "their own" is never written in the files: the page and
// the relay share one origin, so every address is relative. Any absolute address left in a built file is
// therefore someone else's (or a stray development address) and fails the check, unless it is one of the
// approved exceptions below.
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

// Approved exceptions, by built file (always "/"-separated): the reference links already inside the font
// licence texts, which ship unchanged. No page or script may name any address.
const ALLOWED = {
  "fonts/andika-OFL.txt": ["http://www.sil.org/", "http://scripts.sil.org/OFL"],
  "fonts/baloo2-OFL.txt": ["https://github.com/EkType/Baloo2", "http://scripts.sil.org/OFL"],
};

const ADDRESS_END = "[^\\s\"'`<>)\\\\]*";
const ABSOLUTE = new RegExp(`\\b(?:https?|wss?|ftp)://${ADDRESS_END}`, "gi");
// Protocol-relative: after a quote, backtick, "(", "=" or "," and any spaces (so `a//b` never matches, while
// `src= //h`, `url( //h )` and a later srcset candidate do), a host with an optional port, which may be a single
// label such as localhost. A compact comment right after a comma, as in `[1,//note`, also matches: the check
// errs towards reporting.
const PROTOCOL_RELATIVE = new RegExp(
  `(?<=["'\`(=,]\\s*)//[a-z0-9-]+(?:\\.[a-z0-9-]+)*(?::\\d+)?(?=[/?#:"'\`)\\s>]|$)${ADDRESS_END}`,
  "gi",
);

function* walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(path);
    else yield path;
  }
}

/** Every address named in the files under `dir` that is not an approved exception, as `{ file, address }`. */
export function foreignAddresses(dir) {
  const found = [];
  for (const file of walk(dir)) {
    const text = readFileSync(file, "utf8");
    const name = relative(dir, file).split(sep).join("/");
    for (const re of [ABSOLUTE, PROTOCOL_RELATIVE]) {
      for (const match of text.matchAll(re)) {
        if (!ALLOWED[name]?.includes(match[0])) found.push({ file: name, address: match[0] });
      }
    }
  }
  return found;
}
