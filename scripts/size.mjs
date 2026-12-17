// Budget from the plan: core plus rooms under 50 KB gzipped, for low-end school tablets, with each game of Brain
// Arenas in a chunk of its own. The whole built page (engine, rooms, content, harness, every game chunk) is measured,
// which is the stricter reading, and the page that loads first is reported beside it.
import { readdirSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const BUDGET = 50 * 1024;
const GAMES = ["fortune", "archipelago", "detectives", "conquest", "tricks"];
const dir = new URL("../apps/web/dist/assets/", import.meta.url);
const gz = (f) => gzipSync(readFileSync(new URL(f, dir))).length;
const files = readdirSync(dir).filter((f) => f.endsWith(".js"));
const total = files.reduce((n, f) => n + gz(f), 0);
const first = files.filter((f) => f.startsWith("index-")).reduce((n, f) => n + gz(f), 0);
const missing = GAMES.filter((g) => !files.some((f) => f.startsWith(`${g}-`)));
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
console.log(
  `built page JavaScript: ${kb(total)} gzipped (first load ${kb(first)}), budget ${kb(BUDGET)}`,
);
if (missing.length > 0) {
  console.error(`Games without a chunk of their own: ${missing.join(", ")}`);
  process.exit(1);
}
if (total === 0 || total > BUDGET) {
  console.error("Over budget (or nothing was built).");
  process.exit(1);
}
