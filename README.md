# GetSmartR

A maths game for children, built so that nothing about a child is stored on a server. This repository holds the browser-only engine; screens and study rooms come later.

## Layout

| Folder            | Purpose                                                                                                                                                                                                         |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core`   | Seeded PRNG (sfc32), skill catalog loader, question generators, answer parsing, minigame reducers (Sprint, Race to 10, Survival), per-skill Elo rating, points and awards. Pure TypeScript, no DOM, no network. |
| `packages/memory` | `BrowserMemory`: tab-only `sessionStorage` under `gsr:v1:*`, with `forgetMe()`.                                                                                                                                 |
| `content/`        | Data only: `skills.json` (the skill catalog), string catalogs and word-problem templates in English and Hungarian.                                                                                              |
| `apps/web`        | Vite shell with a dev harness (`window.gsr`) and no screens.                                                                                                                                                    |

## Commands

```sh
pnpm install
pnpm check   # biome + tsc (strict) + vitest with fast-check
pnpm dev     # dev harness
```

## Adding maths

A new kind of maths is an entry in `content/skills.json` (levels with `beta`, `limitMs` and generator `params`) plus a generator in `packages/core/src/generators.ts` or `exprgen.ts`. Expression trees and linear equations use exact rational arithmetic; `questionText` renders them in English or Hungarian. Questions can carry a `prefix` or `unit` for a future answer box, and code answers retain leading zeroes. `content/packs.json` maps the printed game packs to generated skill and level presets; the printed cards themselves are separate content. A new way to play implements the `Minigame` contract in `packages/core/src/minigames.ts`.

## Privacy rules

No cookies, no `localStorage`, no network calls and no third-party requests from the engine. The only thing kept on a device is in `sessionStorage`, which the browser clears when the tab closes.
