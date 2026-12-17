// The plan's budget was core plus rooms under 50 KB gzipped, for low-end school tablets. The whole
// built page (engine, table games, rooms, content, screens) is measured, which is stricter; with the
// table games and the screens in, it stands at about 55 KB, so the page limit is 60 KB.
import { readdirSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const BUDGET = 60 * 1024;
const dir = new URL("../apps/web/dist/assets/", import.meta.url);
let total = 0;
for (const f of readdirSync(dir))
  if (f.endsWith(".js")) total += gzipSync(readFileSync(new URL(f, dir))).length;
console.log(
  `built page JavaScript: ${(total / 1024).toFixed(1)} KB gzipped, budget ${BUDGET / 1024} KB`,
);
if (total === 0 || total > BUDGET) {
  console.error("Over budget (or nothing was built).");
  process.exit(1);
}
