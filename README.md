# GetSmartR

A maths game for children, built so that nothing about a child is stored on a server. This repository holds the browser-only engine and study rooms ("Brain Arenas"); the web app plays every game in a Brain Arena, and alone from the practice menu.

## Layout

| Folder            | Purpose                                                                                                                                                                                                                                                                                                                                                                            |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core`   | Seeded PRNG (sfc32), skill catalog loader, question generators, answer parsing, minigame reducers (Sprint, Race to 10, Survival, Maths Fortune, Archipelago Adventure and Maths Detectives), per-skill Elo rating, points and awards. Pure TypeScript, no DOM, no network.                                                                                                         |
| `packages/memory` | `BrowserMemory`: tab-only `sessionStorage` under `gsr:v1:*`, with `forgetMe()`.                                                                                                                                                                                                                                                                                                    |
| `packages/rooms`  | Study rooms: protocol v2 (Zod), WebCrypto sealing, host and player state machines as pure reducers, leaderboard, relay / in-memory / BroadcastChannel transports. See [docs/rooms.md](docs/rooms.md).                                                                                                                                                                              |
| `services/relay`  | Cloudflare Worker plus one Durable Object per room, EU jurisdiction, no storage, no logs. Deployed with the pages as one Worker; see [docs/deploying.md](docs/deploying.md).                                                                                                                                                                                                       |
| `content/`        | Data only: `skills.json` (the skill catalog), string catalogs, How to play texts (`help/`) and word-problem templates in English and Hungarian.                                                                                                                                                                                                                                    |
| `apps/web`        | Vite app: home, solo practice (warm-up, Sprint, Race to 10, Survival, plus Maths Fortune, Archipelago Adventure, Maths Detectives, Maths Conquest and Maths Tricks), How to play, and the Brain Arena join, host lobby, play and board screens in English and Hungarian, plus the localhost dev harness (`window.gsr`), included only in Vite development and browser-test builds. |

The site opens on its game cards, one illustrated game at a time, coloured by kind (Quick, Adventure, Versus, Puzzle). A wider screen keeps one card with arrows and the **All games** list; a phone swipes the cards, jumps with the four kind tabs and opens every game at once with **All**. **Play** runs the warm-up first when the tab still owes it, then the game. Results offer the next game, and a game finished alone earns a star kept in the tab until it closes or **Forget me**. **How to play** holds every game’s guide. In a Brain Arena, **Change** opens the picker without changing the round. **Use this game** confirms; **Cancel** keeps the existing setup. The host can admit players while browsing and starts the round separately. Maths Bingo is practice-only.

## Commands

```sh
pnpm install
pnpm check   # biome + tsc (strict) + vitest with fast-check + relay tests in workerd + bundle size + no unapproved addresses in the build
pnpm size    # rebuild the production page and core plus rooms, then check their gzipped JavaScript sizes
pnpm e2e     # Playwright: solo practice, host and kids through the local Worker (pages + relay), plus the headers and privacy checks
pnpm dev     # dev harness
```

## Adding maths

A new kind of maths is an entry in `content/skills.json` (levels with `beta`, `limitMs` and generator `params`) plus a generator in `packages/core/src/generators.ts` or `exprgen.ts`. Expression trees and linear equations use exact rational arithmetic; `questionText` renders them in English or Hungarian. Questions can carry a `prefix` or `unit` for a future answer box, and code answers retain leading zeroes. A generator whose level can give a negative answer sets `signed` on every question of that level, which puts a minus on the number pad in place of the decimal key. `content/packs.json` maps the printed game packs to generated skill and level presets. Fixed printed cards are in `content/decks/` and are exported by `@getsmartr/content`; their IDs retain the printed identifiers. Select the relevant colour and difficulty before passing cards to `deck(cards, "printed" | "random", seed)` from core. Its iterator draws every supplied card once and ends; it never silently reshuffles. Keep the seed and draw position to reconstruct a pile. Printed answers remain as numeric strings, including six-digit codes with leading zeroes. When an answer carries a unit or an `x =` prefix, `printedAnswerAsPrinted` retains the full original label. A new way to play implements the `Minigame` contract in `packages/core/src/minigames.ts`. The `gameRegistry` exposes each game's `init`, `next`, `act` and `result`; steps identify a question, choice, roll or completion. The original Sprint, Race and Survival interfaces remain available. Native results use tokens, squares or missions, while the original games retain their points. A caller can keep Detectives' `progress` in the `detectiveProgress` tab-memory key and pass it back on the next game; it should save after an unlock and clear it with the other tab data. For printed play, callers supply selected Fortune cards grouped by risk, Archipelago ordinary, challenge and risk cards in draw order, or the selected Detectives missions. The reducers keep draw positions and reject exhausted or missing decks; the card data and arena integration are separate work.

## Changing words

Most of the screens' words are in `content/strings/en.json` and `content/strings/hu.json`. Keep the same keys in the same order in both files: `pnpm build` packs them into one key list for the page (`apps/web/packed-strings.ts`) and stops if they differ. The How to play words in `content/help/` are packed the same way and need matching keys and list lengths.

## Shared table games

Maths Conquest takes 2–5 distinct seat IDs, a host-held seed and a pack of at least 15 questions per difficulty for each seat. Call `legal` for the available choices and map moves; its `answer` entry signals that the seat may submit an answer value. Call `act` to reduce an action, `view` for one seat's question without its answer, `publicView` for the shared board, and `result` once the fifteenth round ends. Keep the reducer state and seed on the host: only the views are suitable for distribution. Packs may contain generated questions or compatible fixed cards. Maths Tricks takes 2–4 seats with WT, WA or EE levels and generates a balanced deck for each seat. The default is 36 cards and two power cards per player; settings can select 27 cards or disable powers. A player submits hand indices and numeric answers in a `play` action, optionally selecting a power when leading. Double Trouble uses two indices and two answers. For an even number of correct plays, Middle Wins uses the lower middle rank; tied ranks go to the earliest play. The game skips exhausted seats and ends after all cards are played. `view` exposes only the requesting seat's hand and powers; keep the reducer state and seed on the host. Shared games implement the `TableGame` contract in `packages/core/src/tablegame.ts`.

## Product Four

Product Four is a two-seat `TableGame` in `packages/core/src/product4.ts`. The 36 products of 1–9 (or, with `negatives`, 36 of the products of −9 to 9 without 0, for grades 6–8) are shuffled by the seed into a 6×6 grid. A move puts either clip on another factor, and the mover names the product by tapping its square. A right answer claims it and a wrong one passes the turn with the clip left where it was put. Four in a row wins; a grid with no square left to reach goes to the seat with more squares. A win scores 3 points, a tie 1 each, and squares claimed break ties. Everything is public, so the view has no hidden part. `product4Computer` plays the solo opponent: it wins if it can, blocks if it must, and otherwise builds the longest line. The arena driver is `packages/rooms/src/games/product4.ts` (tables of exactly 2, so a round needs an even number of kids) and the screen is `apps/web/src/app/product4.ts`, loaded as its own chunk. Team mode is not built.

## Hit the Target

Five rounds: the child joins every tile with + − × ÷ (usual precedence, every division whole) to reach the target; an exact hit is 3 stars, within 5 is 2, within 10 is 1. The tiles come from `targetRound(seed, level, round)` in `packages/core/src/target.ts`, the level from the kid's `expr.steps` rating. In a room the host holds the state and a kid's view carries the tiles and target but no solution. The game's code (engine, driver and screen) is lazy chunks named `target-*`, held to 5 KB by `pnpm size`.

## Tug of War

Tug of War is in `packages/core/src/tug.ts`: two sides pull one rope, and every member of a side answers their own stream of questions (at their own level in own-level mode, the shared level in same-questions mode). A side's pull is its right answers per member, so teams of different sizes pull fairly. The knot moves one notch for each half answer of lead, from −10 to 10, and a side that reaches 10 notches wins at once; otherwise the side with the furthest pull wins at the bell (3 minutes by default). A wrong answer pulls nothing and moves the member on to their next question. The arena driver is `packages/rooms/src/games/tug.ts`: the host plays it as two teams (`TeamRules.each` lets every member's answer act on the team's seat on its own), and its screen is `apps/web/src/app/games/tug.ts`, which shows the rope as a scene of zoo animals (`tug-scene.ts`, pictures in `apps/web/public/sea/zoo`): three a side on a child's page, one a child on the class screen and the host's board. Solo practice pulls against a pacer that answers at the kid's recent rate.

## Shark Nap

A sea game in which right answers steal pearls from under a sleeping shark, and only the pearls swum home before it wakes count; see [docs/rooms.md](docs/rooms.md). It runs in a Brain Arena, with a class screen, and alone from the practice menu. `pnpm size` caps its code at 10 KB gzipped and counts neither its styles nor its pictures.

## Big Gulp

A sea game with nothing to type: the child is told a number, taps the fish whose sums make it, and grows from fish to whale; see [docs/rooms.md](docs/rooms.md). It runs in a Brain Arena, with a class screen, and alone from the practice menu. `pnpm size` caps its code at 10 KB gzipped and counts neither its styles nor its pictures.

## Reef Builder

A sea game in which each right answer is a coral to plant, and three alike that touch bring a sea creature to live there; see [docs/rooms.md](docs/rooms.md). It runs in a Brain Arena, with a class screen, and alone from the practice menu. `pnpm size` caps its code at 10 KB gzipped and counts neither its styles nor its pictures.

## Octo Juggle

A sea game in which an octopus juggles up to six sums at once, each with its own answer, and typing any ball's answer throws it back up; see [docs/rooms.md](docs/rooms.md). It runs in a Brain Arena, with a class screen, and alone from the practice menu. `pnpm size` caps its code at 10 KB gzipped and counts neither its styles nor its pictures.

## Zoo Escape

A class race to the waterfall in which each right answer runs further the quicker it comes, missed sums return, and a round lasts five minutes (56 paces) or three, or a knockout of five-minute rounds halves the class down to one winner; see [docs/rooms.md](docs/rooms.md). It runs in a Brain Arena and, alone, from the practice menu (`zooSoloScreen`, which runs the room's driver in the tab). `pnpm size` caps the race's code at 15 KB gzipped, above other games' 5 KB, and counts neither its styles nor its pictures. The practice menu loads the `zoo-solo` screen on demand. It has a separate 5 KB cap and counts toward the page total; a child racing in a Brain Arena never downloads it.

## Privacy rules

No cookies, no `localStorage`, no network calls and no third-party requests from the engine. The only thing kept on a device is in `sessionStorage`, which the browser clears when the tab closes.

## Visual kit examples

Start `pnpm dev` and open `/kit.html` to inspect the development-only visual kit.
The page illustrates controls and game actions; it does not play games or connect to a room.
Animal stickers are keyed by the room avatar identifiers (imported, not copied). Shared styles and control bindings live in `apps/web/src/kit`. The local font files in
`apps/web/public/fonts` include their SIL Open Font Licenses.
