# Deploying

GetSmartR is one Cloudflare Worker (`wrangler.jsonc` at the repository root). It serves the built pages from `apps/web/dist` as static assets and runs the study-room relay (`services/relay`) under `/arena`. Pages and relay therefore share one origin, which is why the page's Content Security Policy is `default-src 'self'; connect-src 'self'; frame-ancestors 'none'` and names no other address.

Nothing in this repository deploys by itself. Connecting a Cloudflare account to the repository is a separate step that needs the account owner's sign-in.

## What the configuration says

- **Static assets.** `run_worker_first` is only `/arena/*`; every other path is answered from the assets without running code.
- **Relay.** `RoomDO` is declared in `migrations` as a SQLite-backed class, which the free plan requires. The relay never calls the storage API, so nothing is written. Rooms are opened through `jurisdiction("eu")`, so they live in the EU. `/arena/health` answers `{"jurisdiction": "eu"}` once deployed (`null` under `wrangler dev`, which cannot pin one) and nothing else.
- **Code updates.** `code_update_strategy` is `deferred` with `max_delay` 10800 seconds (3 hours, the longest a room lives), so rooms that are running finish on the code they started with while new rooms start on the new code. Keep relay frames compatible across one deploy.
- **Logs.** `observability` is disabled, at the top level and for Previews.
- **Origins.** A socket opens only from the page's own origin, unless `ALLOWED_ORIGINS` lists others.
- **Headers.** `pnpm build` writes `apps/web/dist/_headers` from `apps/web/headers.ts`: the Content Security Policy above, `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, a `Permissions-Policy` denying camera, microphone and geolocation, and `X-Robots-Tag: noindex`. Header rules apply to static assets only, not to the Worker's own `/arena` responses.
- **Nothing foreign in the build.** `pnpm check` ends with `pnpm addresses`, which fails if any built file names an absolute address (`https://`, `wss://`, a protocol-relative `//host`).

## Local check

```sh
pnpm build
pnpm --filter @getsmartr/relay dev   # wrangler dev on http://localhost:8787, pages and relay together
pnpm e2e                             # builds, starts that Worker and runs the browsers against it
```

`wrangler deploy --dry-run --config wrangler.jsonc` validates the configuration without an account.

## Previews

Every pull request gets its own Preview, a copy of the Worker at its own address. The `previews` block repeats the Durable Object binding because bindings are not inherited, so each Preview has its own namespace and its own rooms: a preview never shares a room with production or with another Preview. A Preview needs `pnpm build` to have run first so `apps/web/dist` exists, and carries `X-Robots-Tag: noindex`. Anyone with the link can open it; that is intended, so classmates and reviewers need no account.

## Production

Production is the Worker `getsmartr` built from the default branch: `pnpm build`, then `wrangler deploy`. Until a domain is bought it lives on its free `workers.dev` address; moving to an owned domain later is a route added in `wrangler.jsonc` plus a DNS change, with no code change, because everything is same-origin.

The first deploy applies migration `v1`. Never rename `RoomDO` or edit a migration that has shipped; add a new `migrations` entry instead.

## Rollback

`wrangler rollback [version-id]` returns the Worker, including its assets, to an earlier version. Rooms already open keep running on the version they started with. A rollback cannot cross a Durable Object migration, so a change that adds a migration is rolled forward with a fix instead.

## Go-live

Until go-live every page says `noindex`. Going live is one build setting: set `GETSMARTR_GO_LIVE=1` for the production build only. It removes `X-Robots-Tag`; nothing else changes. Before flipping it, also decide the live address, publish the privacy notice (text in `docs/rooms.md`) and check the Preview of the same commit.
