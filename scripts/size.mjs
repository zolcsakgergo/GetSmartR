// Limits, all gzipped, for low-end school tablets:
// - core plus rooms under 51.5 KB on first load: a build of the room code plus every core value the
//   screens import (apps/web/size-entry.ts), with no screens and no harness, each Brain Arenas game in a chunk of its
//   own loaded on demand;
// - the built page's first load under 63 KB: engine, rooms, content and screens, without the lazy
//   game chunks; and all its code, the lazy game chunks included, under 66 KB plus 5 KB for each game added after
//   the first five and for each of those five's play screens (How to play and printed decks apart). A play screen of
//   the first five is a chunk of its own, `screen-<game>`; it, and each later game's own chunks, may not pass 5 KB
//   gzipped, but Zoo Escape's race may reach 15 KB for its full-page view, board drawing, trail map, crates and boosts,
//   and Shark Nap, Big Gulp, Reef Builder and Octo Juggle 10 KB each for their drawn sea, solo game and class screen.
//   The total rises by 10 KB for Zoo Escape, 5 KB for Shark Nap and 7.5 KB each for Reef Builder and Octo Juggle, which
//   need no more than that, 7.25 KB for Big Gulp, which uses the same sea code, and by another 0.5 KB for the practice
//   screen's copy of a lone child's last race, by 0.5 KB more for cracked crates and by 0.5 KB for keeping kids' pages
//   on the host's clock. Zoo Escape's practice-only code and its class screen (`zooclass`) have separate 5 KB caps
//   because a child racing in a Brain Arena never loads them.
// - How to play, its code and its texts in both languages, under 24 KB, fetched only when someone opens it.
// Printed decks are content, fetched only when a host picks printed play, and are counted apart.
import { readdirSync, readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

// 60 KB before team play; the team layer in the room code and the setup choices cost about 2.2 KB gzipped on first load.
const PAGE_BUDGET = 63 * 1024;
// The 66 KB total covers the first five games' code; each play screen of those five and each game added since
// bring their own code, up to 5 KB.
const SCREEN_GAMES = ["fortune", "archipelago", "detectives", "conquest", "tricks"];
const NEW_GAMES = [
  "bingo",
  "pinit",
  "balance",
  "pyramid",
  "product4",
  "tug",
  "target",
  "zoo",
  "nap",
  "gulp",
  "reef",
  "juggle",
];
const GAME_BUDGET = 5 * 1024;
/** The games allowed more than `GAME_BUDGET`. */
const BIG_GAMES = {
  zoo: 15 * 1024,
  nap: 10 * 1024,
  gulp: 10 * 1024,
  reef: 10 * 1024,
  juggle: 10 * 1024,
};
const budgetOf = (g) => BIG_GAMES[g] ?? GAME_BUDGET;
/** What a game adds to the total, where that is less than its own cap. */
const TOTAL_SHARE = { gulp: 7.25 * 1024, reef: 7.5 * 1024, juggle: 7.5 * 1024 };
/** Room in the total for the practice screen's copy of a child's last race. */
const ZOO_SOLO_EXTRA = 512;
/** Cracked crates add 2 KB to the total; the race cap's own rise above covers 1.5 KB of it. */
const ZOO_BOOSTS_EXTRA = 512;
/** What kids' pages add by measuring the host's clock all through a room. */
const HOST_CLOCK_EXTRA = 512;
/** 8 KB approved for the arena return, Zoo Escape screens, negative answers, solo exits, two-tab arenas, and Tug of
 *  War and Balance Scales. Kept whole: the work still to come needs all of it. */
const APPROVED_WORK_EXTRA = 8 * 1024;
/** The shared loading screen and the class start that waits for every page, past the room above: a higher limit was
 *  approved over dropping Zod's checks, by no more than the measured total needs. */
const LOADING_EXTRA = 943;
const PAGE_TOTAL_BUDGET =
  66 * 1024 +
  SCREEN_GAMES.length * GAME_BUDGET +
  NEW_GAMES.reduce((n, g) => n + (TOTAL_SHARE[g] ?? budgetOf(g)), 0) +
  ZOO_SOLO_EXTRA +
  ZOO_BOOSTS_EXTRA +
  HOST_CLOCK_EXTRA +
  APPROVED_WORK_EXTRA +
  LOADING_EXTRA;
const HELP_BUDGET = 24 * 1024;
// 50 KB before knockout rounds seated late arrivals, and 51 KB before kids' pages kept measuring the host's clock.
const CORE_ROOMS_BUDGET = 51.5 * 1024;
const GAMES = [...SCREEN_GAMES, ...NEW_GAMES];
// Exact bytes beside the rounded figure: a change can be tens of bytes from a limit.
const kb = (n) => `${(n / 1024).toFixed(1)} KB (${n} B)`;
// gzip output, and so every figure here, differs between Node patches.
const pinned = readFileSync(new URL("../.nvmrc", import.meta.url), "utf8").trim();
if (process.versions.node !== pinned)
  console.warn(
    `Node ${process.versions.node}: CI measures with ${pinned}, so its figures will differ.`,
  );
const fail = (msg) => {
  console.error(msg);
  process.exit(1);
};

/** One build's code files, the part of them a page loads at once, and the printed decks counted apart. */
function measure(dir, entries) {
  const gz = (f) => gzipSync(readFileSync(new URL(f, dir))).length;
  const all = readdirSync(dir).filter((f) => f.endsWith(".js"));
  const decks = all.filter((f) => f.startsWith("deck-"));
  const help = all.filter((f) => f.startsWith("help-"));
  const files = all.filter((f) => !f.startsWith("deck-") && !f.startsWith("help-"));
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
  // The help chunk is left out of `files`, so a static import of it would hide in the closure's count: look for one.
  const helpEager = [...closure].some((f) => staticImports(f).some((g) => help.includes(g)));
  const sum = (list) => list.reduce((n, f) => n + gz(f), 0);
  const zooSolo = files.filter((f) => f.startsWith("zoo-solo-"));
  const gameFiles = files.filter((f) => !zooSolo.includes(f));
  return {
    total: sum(files),
    zooSoloSize: sum(zooSolo),
    zooSoloChunks: zooSolo.length,
    first: sum([...closure]),
    decks: sum(decks),
    perGame: Object.fromEntries(
      GAMES.map((g) => [g, sum(gameFiles.filter((f) => f.startsWith(`${g}-`)))]),
    ),
    help: sum(help),
    helpChunks: help.length,
    helpEager,
    eager: GAMES.filter((g) => [...closure].some((f) => f.startsWith(`${g}-`))),
    missing: GAMES.filter((g) => !gameFiles.some((f) => f.startsWith(`${g}-`))),
  };
}

const pageDir = new URL("../apps/web/dist/assets/", import.meta.url);
const html = readFileSync(new URL("../index.html", pageDir), "utf8");
const page = measure(
  pageDir,
  [...html.matchAll(/(?:src|href)="\/assets\/([^"]+\.js)"/g)].map((m) => m[1]),
);
for (const g of SCREEN_GAMES) {
  const file = readdirSync(pageDir).find((f) => f.startsWith(`screen-${g}-`) && f.endsWith(".js"));
  if (!file) fail(`${g} has no play screen chunk of its own (screen-${g}).`);
  const size = gzipSync(readFileSync(new URL(file, pageDir))).length;
  if (size > GAME_BUDGET) fail(`The ${g} screen is ${kb(size)}, over ${kb(GAME_BUDGET)}.`);
}
if (!page.zooSoloChunks) fail("zoo has no solo practice chunk of its own (zoo-solo).");
if (page.zooSoloSize > GAME_BUDGET)
  fail(`zoo's solo practice is ${kb(page.zooSoloSize)}, over ${kb(GAME_BUDGET)}.`);
const classFile = readdirSync(pageDir).find((f) => f.startsWith("zooclass-") && f.endsWith(".js"));
if (!classFile) fail("zoo has no class screen chunk of its own (zooclass).");
const classSize = gzipSync(readFileSync(new URL(classFile, pageDir))).length;
if (classSize > GAME_BUDGET)
  fail(`zoo's class screen is ${kb(classSize)}, over ${kb(GAME_BUDGET)}.`);
const libDir = new URL("../node_modules/.size-core-rooms/", import.meta.url);
const lib = measure(libDir, ["core-rooms.js"]);

console.log(
  `built page: first load ${kb(page.first)} of ${kb(PAGE_BUDGET)} gzipped; with the games loaded on demand ${kb(page.total)} of ${kb(PAGE_TOTAL_BUDGET)}; How to play ${kb(page.help)} of ${kb(HELP_BUDGET)} apart; printed decks ${kb(page.decks)} apart`,
);
console.log(
  `zoo: race and rules ${kb(page.perGame.zoo)} of ${kb(BIG_GAMES.zoo)}; solo practice ${kb(page.zooSoloSize)} and class screen ${kb(classSize)} of ${kb(GAME_BUDGET)} each`,
);
for (const g of ["nap", "gulp", "reef", "juggle"])
  console.log(`${g}: ${kb(page.perGame[g])} of ${kb(BIG_GAMES[g])}`);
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
  if (page.perGame[g] > budgetOf(g))
    fail(`${g}'s code (${kb(page.perGame[g])}) is over ${kb(budgetOf(g))}.`);
if (page.first === 0 || page.first > PAGE_BUDGET)
  fail("The page's first load is over budget (or nothing was built).");
if (page.total > PAGE_TOTAL_BUDGET)
  fail(`All the page's code (${kb(page.total)}) is over ${kb(PAGE_TOTAL_BUDGET)}.`);
if (page.helpChunks === 0 || page.helpEager)
  fail("How to play is not a chunk of its own loaded on demand.");
if (page.help > HELP_BUDGET) fail(`How to play (${kb(page.help)}) is over ${kb(HELP_BUDGET)}.`);
if (lib.first === 0 || lib.first > CORE_ROOMS_BUDGET)
  fail("Core plus rooms is over budget (or nothing was built).");
