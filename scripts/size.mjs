// Three limits, all gzipped, for low-end school tablets:
// - core plus rooms under 50 KB on first load, the plan's figure: a build of the room code plus every core value the
//   screens import (apps/web/size-entry.ts), with no screens and no harness, each Brain Arenas game in a chunk of its
//   own loaded on demand;
// - the built page's first load under 60 KB: engine, rooms, content and screens, without the lazy
//   game chunks; and all its code, the lazy game chunks included, under 66 KB plus 5 KB for each game added after
//   the first five (printed decks apart). A game's own chunks, screen included, may not pass 5 KB gzipped.
// Printed decks are content, fetched only when a host picks printed play, and are counted apart.
import { readdirSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

const PAGE_BUDGET = 60 * 1024;
// The 66 KB total covers the first five games; each game added since brings its own code, up to 5 KB.
const NEW_GAMES = ["bingo", "pinit"];
const NEW_GAME_BUDGET = 5 * 1024;
const PAGE_TOTAL_BUDGET = 66 * 1024 + NEW_GAMES.length * NEW_GAME_BUDGET;
const CORE_ROOMS_BUDGET = 50 * 1024;
const GAMES = ["fortune", "archipelago", "detectives", "conquest", "tricks", "bingo", "pinit"];
const kb = (n) => `${(n / 1024).toFixed(1)} KB`;
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

/** One build's code files, the part of them a page loads at once, and the printed decks counted apart. */
function measure(dir, entries) {
  const gz = (f) => gzipSync(readFileSync(new URL(f, dir))).length;
  const all = readdirSync(dir).filter((f) => f.endsWith(".js"));
  const decks = all.filter((f) => f.startsWith("deck-"));
  const files = all.filter((f) => !f.startsWith("deck-"));
  // The entry loads everything it imports statically; a chunk reached only by dynamic import() is fetched on demand.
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
  for (const e of entries) visit(e);
  const sum = (list) => list.reduce((n, f) => n + gz(f), 0);
  return {
    total: sum(files),
    first: sum([...closure]),
    decks: sum(decks),
    perGame: Object.fromEntries(
      GAMES.map((g) => [g, sum(files.filter((f) => f.startsWith(`${g}-`)))]),
    ),
    eager: GAMES.filter((g) => [...closure].some((f) => f.startsWith(`${g}-`))),
    missing: GAMES.filter((g) => !files.some((f) => f.startsWith(`${g}-`))),
  };
}

const pageDir = new URL("../apps/web/dist/assets/", import.meta.url);
const html = readFileSync(new URL("../index.html", pageDir), "utf8");
const page = measure(
  pageDir,
  [...html.matchAll(/(?:src|href)="\/assets\/([^"]+\.js)"/g)].map((m) => m[1]),
);
const libDir = new URL("../node_modules/.size-core-rooms/", import.meta.url);
const lib = measure(libDir, ["core-rooms.js"]);

console.log(
  `built page: first load ${kb(page.first)} of ${kb(PAGE_BUDGET)} gzipped; with the games loaded on demand ${kb(page.total)} of ${kb(PAGE_TOTAL_BUDGET)}; printed decks ${kb(page.decks)} apart`,
);
console.log(
  `core plus rooms: ${kb(lib.first)} of ${kb(CORE_ROOMS_BUDGET)} gzipped; with the games ${kb(lib.total)}`,
);
for (const [name, m] of [
  ["page", page],
  ["core plus rooms", lib],
]) {
  if (m.missing.length > 0)
    fail(`${name}: games without a chunk of their own: ${m.missing.join(", ")}`);
  if (m.eager.length > 0)
    fail(`${name}: game chunks loaded with the first load, not on demand: ${m.eager.join(", ")}`);
}
for (const g of NEW_GAMES)
  if (page.perGame[g] > NEW_GAME_BUDGET)
    fail(`${g}'s code (${kb(page.perGame[g])}) is over ${kb(NEW_GAME_BUDGET)}.`);
if (page.first === 0 || page.first > PAGE_BUDGET)
  fail("The page's first load is over budget (or nothing was built).");
if (page.total > PAGE_TOTAL_BUDGET)
  fail(`All the page's code (${kb(page.total)}) is over ${kb(PAGE_TOTAL_BUDGET)}.`);
if (lib.first === 0 || lib.first > CORE_ROOMS_BUDGET)
  fail("Core plus rooms is over budget (or nothing was built).");
