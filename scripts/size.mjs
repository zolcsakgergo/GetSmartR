// Budget from the plan: core plus rooms under 50 KB gzipped, for low-end school tablets.
// The whole built page (engine, rooms, content, harness) is measured, which is the stricter reading.
import { readdirSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const BUDGET = 50 * 1024;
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
