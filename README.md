# GetSmartR

A maths game for children, built so that nothing about a child is stored on a server. This repository holds the browser-only engine and study rooms ("Brain Arenas"); screens come later.

## Layout

| Folder            | Purpose                                                                                                                                                                                                         |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core`   | Seeded PRNG (sfc32), skill catalog loader, question generators, answer parsing, minigame reducers (Sprint, Race to 10, Survival), per-skill Elo rating, points and awards. Pure TypeScript, no DOM, no network. |
| `packages/memory` | `BrowserMemory`: tab-only `sessionStorage` under `gsr:v1:*`, with `forgetMe()`.                                                                                                                                 |
| `packages/rooms`  | Study rooms: protocol v1 (Zod), WebCrypto sealing, host and player state machines as pure reducers, leaderboard, relay / in-memory / BroadcastChannel transports. See [docs/rooms.md](docs/rooms.md).           |
| `services/relay`  | Cloudflare Worker code plus one Durable Object per room, EU jurisdiction, no storage, no logs. Deployed with the pages as one Worker; see [docs/deploying.md](docs/deploying.md).                               |
| `content/`        | Data only: `skills.json` (the skill catalog), string catalogs and word-problem templates in English and Hungarian.                                                                                              |
| `apps/web`        | Vite shell with a dev harness (`window.gsr`) and no screens.                                                                                                                                                    |

## Commands

```sh
pnpm install
pnpm check   # biome + tsc (strict) + vitest with fast-check + relay tests in workerd + bundle size + no unapproved addresses in the build
pnpm e2e     # Playwright: host and kids through the local Worker (pages + relay), plus the headers and privacy checks
pnpm dev     # dev harness
```

## Adding maths

A new kind of maths is an entry in `content/skills.json` (levels with `beta`, `limitMs` and generator `params`) plus a generator in `packages/core/src/generators.ts`. A new way to play implements the `Minigame` contract in `packages/core/src/minigames.ts`.

## Privacy rules

No cookies, no `localStorage`, no network calls and no third-party requests from the engine. The only thing kept on a device is in `sessionStorage`, which the browser clears when the tab closes.

## Visual kit examples

Start `pnpm dev` and open `/kit.html` to inspect the development-only visual kit.
The page illustrates controls and game actions; it does not play games or connect to a room.
Animal stickers are keyed by the room avatar identifiers (imported, not copied). Shared styles and control bindings live in `apps/web/src/kit`. The local font files in
`apps/web/public/fonts` include their SIL Open Font Licenses.
