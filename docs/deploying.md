# Deploying

GetSmartR is one Cloudflare Worker (`wrangler.jsonc` at the repository root). It serves the built pages from `apps/web/dist` as static assets and runs the study-room relay (`services/relay`) under `/arena`. Pages and relay therefore share one origin, which is why the page's Content Security Policy (`apps/web/headers.ts`) names no other address: everything is `'self'`, plus inline styles and, by its hash, the few lines in `index.html` that run before the app's files arrive.

Nothing in this repository deploys by itself. Connecting a Cloudflare account to the repository is a separate step that needs the account owner's sign-in.

## What the configuration says

- **Static assets.** `run_worker_first` covers `/` and `/arena/*`. The Worker fetches the home page through `ASSETS` and adds the request origin to its share image address. Each home page request counts toward the Worker request limit. Other existing files, including `/favicon.ico`, are served directly from the assets. Missing paths reach the Worker, which answers 404 and counts them as requests.
- **Relay.** `RoomDO` is declared in `migrations` as a SQLite-backed class, which the free plan requires. The relay never calls the storage API, so nothing is written. Rooms are opened through `jurisdiction("eu")`, so they live in the EU. `/arena/health` answers `{"jurisdiction": "eu"}` once deployed (`null` under `wrangler dev`, which cannot pin one) and nothing else.
- **Code updates.** `code_update_strategy` is `deferred` with `max_delay` 10800 seconds (3 hours, the longest a room lives), so rooms that are running can finish on the code they started with while new rooms start on the new code. Cloudflare calls this best effort: if a room's object is restarted or moved first, the room (held only in memory) is lost and its devices see a closed room. Keep relay frames compatible across one deploy.
- **Logs.** `observability` is disabled, at the top level and for Previews.
- **Origins.** A socket opens from the page's own origin, plus any origin `ALLOWED_ORIGINS` lists (the local relay script lists the Vite dev server). `LOCAL_DEV` only skips jurisdiction pinning on a developer's machine; it never relaxes origins.
- **Headers.** `pnpm build` writes `apps/web/dist/_headers` from `apps/web/headers.ts`: the Content Security Policy above (which allows, by its hash, the one inline script of `index.html`), `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, a `Permissions-Policy` denying camera, microphone and geolocation, and `X-Robots-Tag: noindex`. Files under `/assets/` are named by their content and are sent with `Cache-Control: public, max-age=31536000, immutable`; every other file is revalidated. Header rules apply to static assets, including the home page fetched through `ASSETS`, not to the Worker's own `/arena` responses, which are JSON or a WebSocket.
- **Nothing foreign in the build.** `pnpm check` ends with `pnpm addresses`, which fails if any built file names an absolute address (`https://`, `wss://`, a protocol-relative `//host`). The only exceptions, listed in `scripts/addresses.mjs`, are the reference links already inside the two font licence texts.

## Local check

Two ways, which use the same port, 8787 by default, and so cannot run together:

```sh
# By hand: build first, because Wrangler needs apps/web/dist to exist. Pages and relay together on http://localhost:8787.
pnpm build
pnpm --filter @getsmartr/relay dev

# Automatic: builds in e2e mode, starts the Worker itself and runs the browsers against it.
# Port 8787 must be free, or set GSR_E2E_PORT to another port.
pnpm e2e
```

The `e2e` build mode keeps the localhost test harness. The regular `pnpm build` omits it and the same-computer broadcast connector, as do the Preview and production builds.

`pnpm dev` serves the pages with Vite on port 5173 and proxies `/arena` to the relay on 8787, so start the relay first.

`wrangler deploy --dry-run --config wrangler.jsonc` validates the configuration without an account.

## Previews

Every pull request gets its own Preview, a copy of the Worker at its own address. The `previews` block repeats the Durable Object binding because bindings are not inherited, so each Preview has its own namespace and its own rooms: a preview never shares a room with production or with another Preview. The Preview must also expose the `ASSETS` binding so the Worker can fetch its home page. A Preview needs `pnpm build` to have run first so `apps/web/dist` exists, and carries `X-Robots-Tag: noindex` unless its build sets `GETSMARTR_GO_LIVE`. Anyone with the link can open it; that is intended, so classmates and reviewers need no account.

## Production

Production is the Worker `getsmartr` built from the default branch: `pnpm build`, then `wrangler deploy`. Until a domain is bought it lives on its free `workers.dev` address; moving to an owned domain later is a route added in `wrangler.jsonc` plus a DNS change, with no code change, because everything is same-origin.

The first deploy applies migration `v1`. Never rename `RoomDO` or edit a migration that has shipped; add a new `migrations` entry instead.

## Rollback

`wrangler rollback [version-id]` returns the Worker, including its assets, to an earlier version. A rollback is a deployment like any other, so deferral applies to it with the same best-effort limit: rooms that are open usually finish on the code they started with, but a room whose object restarts first is lost. A rollback cannot cross a Durable Object migration, so a change that adds a migration is rolled forward with a fix instead.

## Go-live

Until go-live every page says `noindex`. Going live is one build setting: set `GETSMARTR_GO_LIVE=1` for the production build only. It removes `X-Robots-Tag`; nothing else changes. Before flipping it, also decide the live address, review and publish a privacy notice, and check the Preview of the same commit. The text in `docs/rooms.md` is a draft, not publishable copy: it says nothing is left on any server, while Cloudflare records Durable Object IDs outside the EU, so its wording needs a decision before launch.
