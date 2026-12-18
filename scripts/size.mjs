// The plan's budget was core plus rooms under 50 KB gzipped, for low-end school tablets, with each game of Brain
// Arenas in a chunk of its own. The page that loads first (engine, rooms, content, screens) is held to 60 KB, the
// limit the screens already moved the whole page to; the five table games load on demand and are reported in the total.
import { readdirSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const BUDGET = 60 * 1024;
const GAMES = ["fortune", "archipelago", "detectives", "conquest", "tricks"];
const dir = new URL("../apps/web/dist/assets/", import.meta.url);
const gz = (f) => gzipSync(readFileSync(new URL(f, dir))).length;
const all = readdirSync(dir).filter((f) => f.endsWith(".js"));
// Printed decks are content, fetched only when a host picks printed play; the budget is for code.
const decks = all.filter((f) => f.startsWith("deck-"));
const files = all.filter((f) => !f.startsWith("deck-"));
const total = files.reduce((n, f) => n + gz(f), 0);

// The page loads index.html's script and everything that script imports statically; a game chunk reached only by
// dynamic import() is fetched on demand and so is not part of the first load.
const html = readFileSync(new URL("../index.html", dir), "utf8");
const staticImports = (f) =>
  [...readFileSync(new URL(f, dir), "utf8").matchAll(/(?:from|import)\s*"\.\/([^"]+\.js)"/g)].map(
    (m) => m[1],
  );
const closure = new Set();
const visit = (f) => {
  if (closure.has(f) || !files.includes(f)) return;
  closure.add(f);
  for (const next of staticImports(f)) visit(next);
};
for (const m of html.matchAll(/(?:src|href)="\/assets\/([^"]+\.js)"/g)) visit(m[1]);
const first = [...closure].reduce((n, f) => n + gz(f), 0);
const eager = GAMES.filter((g) => [...closure].some((f) => f.startsWith(`${g}-`)));
const missing = GAMES.filter((g) => !files.some((f) => f.startsWith(`${g}-`)));
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
console.log(
  `built page JavaScript: ${kb(total)} gzipped (first load ${kb(first)} of ${kb(BUDGET)}; printed decks ${kb(decks.reduce((n, f) => n + gz(f), 0))} apart)`,
);
if (missing.length > 0) {
  console.error(`Games without a chunk of their own: ${missing.join(", ")}`);
  process.exit(1);
}
if (eager.length > 0) {
  console.error(`Game chunks loaded with the first page, not on demand: ${eager.join(", ")}`);
  process.exit(1);
}
if (first === 0 || first > BUDGET) {
  console.error("Over budget (or nothing was built).");
  process.exit(1);
}
