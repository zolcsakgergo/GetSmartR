// The pages may talk to no address but their own, and "their own" is never written in the files: the page and
// the relay share one origin, so every address is relative. Any absolute address left in a built file is
// therefore someone else's (or a stray development address) and fails the check.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// Addresses that may appear, by built file. These are the reference links inside the font licence texts,
// which ship as the licences require; no page or script may name any address.
const ALLOWED = {
  "fonts/andika-OFL.txt": ["http://www.sil.org/", "http://scripts.sil.org/OFL"],
  "fonts/baloo2-OFL.txt": ["https://github.com/EkType/Baloo2", "http://scripts.sil.org/OFL"],
};

const ADDRESS_END = "[^\\s\"'`<>)\\\\]*";
const ABSOLUTE = new RegExp(`\\b(?:https?|wss?|ftp)://${ADDRESS_END}`, "gi");
// Protocol-relative: after a quote, backtick, "(" or "=" (so `a//b` and comments never match), a host with an
// optional port, which may be a single label such as localhost.
const PROTOCOL_RELATIVE = new RegExp(
  `(?<=["'\`(=])//[a-z0-9-]+(?:\\.[a-z0-9-]+)*(?::\\d+)?(?=[/?#:"'\`)\\s>]|$)${ADDRESS_END}`,
  "gi",
);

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
        const name = file.slice(dir.length + 1);
        if (!ALLOWED[name]?.includes(match[0])) found.push({ file: name, address: match[0] });
      }
    }
  }
  return found;
}
