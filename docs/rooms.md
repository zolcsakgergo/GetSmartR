# Study rooms ("Brain Arenas")

Kids compete in a room that one browser hosts. The relay passes sealed messages between browsers and keeps nothing.

## Joining

- The host opens a room and gets a 6-symbol code (28 symbols, no look-alikes) and a link of the form `/#/join/CODE/KEY`. The key sits after `#`, which browsers never send to any server. A QR code carries this link.
- A kid can instead type the code. The kid's browser and the host's agree on a key with ECDH (P-256) over the relay, and the host hands over the room key under it only after the host lets that kid in.
- Each kid gets a generated name such as "Brave Otter" (English or Hungarian) and an avatar, with a reroll before joining. The host refuses any nickname that is not a generated one, so no typed name reaches the board.
- The host admits each kid (or turns on auto-admit), can lock the room, and holds at most 40 kids.

## Rounds

The host picks, per round, a minigame, the skills, and the mode:

- `own-level`: every kid gets questions at their own level (the seed is mixed with the kid's id).
- `same-questions`: everyone gets the same questions at levels the host chooses.

Every browser builds questions from the round's seed. The host rebuilds each kid's game from their answers, clamps the reported time to between 300 ms and the time since the host last heard from that kid plus their round trip (at most 2 s of credit), and alone awards points. The board goes out at most once a second; the final results go to everyone at the end. Ties share a rank.

A kid who reloads their tab mid-round takes their seat back with their token and keeps their points, but sits out the rest of that round; the host keeps its own record of what they had answered.

## Protocol v1

Every message is sealed (AES-GCM, fresh 96-bit IV, routing fields as associated data, per-sender counter against replays) and checked with Zod after unsealing. See `packages/rooms/src/protocol.ts`.

- Player to host: `hello`, `answer`, `react`, `ping`.
- Host to players: `welcome`, `denied`, `lobby`, `roundStart`, `board`, `roundEnd`, `reactions` (one frame a second listing that second's claps), `closed`, `pong`.

The host sends room messages only to admitted seats. Round messages include only the receiving child's skill levels; classmates receive public standings without those levels. A room link contains the room key, so it must be shared carefully.

## Relay

`services/relay` is the code of a Cloudflare Worker plus one Durable Object per room code, created in the EU jurisdiction. It runs in the same Worker as the pages (root `wrangler.jsonc`), under `/arena`; see [deploying.md](deploying.md). It calls no storage API, sets no alarm, logs nothing and has observability off. Seat numbers, forwarding, the 40-seat cap, 20 frames a second per kid, the 2-minute wait after the host leaves and the 3-hour limit all live in `packages/rooms/src/hub.ts`, which the Durable Object, the in-memory transport and the BroadcastChannel transport share.

Local development: run `pnpm build` once on a fresh checkout (Wrangler needs `apps/web/dist`), then `pnpm --filter @getsmartr/relay dev` (the local runtime cannot pin a jurisdiction, so `LOCAL_DEV` turns pinning off there and nowhere else). The web app connects to `/arena` on its own origin, so `pnpm dev` proxies `/arena` to that local relay and the Content Security Policy needs no relay address.

## Privacy notice (draft: needs review before it is published)

Not yet accurate for publication: Cloudflare records Durable Object IDs outside the EU, which the claim that nothing is left on any server does not allow for. See [deploying.md](deploying.md#go-live).

While a room is open, the relay passes sealed messages between the devices in it and, like any web server, sees their IP addresses. It cannot read names, answers or scores, and it stores nothing: when the room ends, nothing is left on any server. Names are generated, not typed. Each browser keeps a kid's own name, avatar, rating and rejoin token in tab storage that the browser clears when the tab closes; "Forget me" clears it sooner.

## Tests

- `pnpm test`: unit and property tests for sealing, protocol, reducers, hub, transports and sessions (Vitest, fast-check), plus the relay's tests in workerd.
- `pnpm e2e`: Playwright with one host and three kids through the local Worker (pages and relay): join by link and by code, two rounds in both modes, identical boards, host reload, room close, and the privacy check that records every request and WebSocket frame and fails on any plain-text name, answer or key, any request to another origin, or anything left in cookies, `localStorage`, IndexedDB or caches. First run: `pnpm exec playwright install chromium`.

## Rules the host enforces

- Race to N is won by whoever reaches the target first, judged by the later of when the host received that answer and the round start plus the kid's game clock (which counts every 1.5 s wrong-answer pause, so skipping a pause gains no place); everyone else is ranked by points beneath them.
- The host ignores a new answer that arrives after the round's deadline plus a short in-flight grace.
- A kid rates its own level with the time it reports (at least 300 ms), and the host rates the same way, so both build the same next question. The host scores with a clamped time: at least 300 ms and at most the time since the kid's last answer plus its round trip.
- The host saves its room after every accepted answer (at most every 300 ms). After a reload, the welcome says how many of a kid's answers the host holds, and the kid resends only the rest, marked as replays and spaced under the relay's per-kid limit. A replayed answer keeps the 300 ms floor but skips the upper clamp, so a replay can only claim a slower time, never a faster one.
- The host paces its own frames to 80 per second and sends one roster per burst of changes and one frame of reactions per second, so admitting a class of 40 stays inside the relay's per-socket allowance.

## Relay and hibernation

The relay keeps a room's seats, host token and the two room timers (2 minutes after the host leaves, 3 hours at most) in memory and never writes storage; alarms would be stored, so they are not used. Cloudflare keeps an object with a pending timer awake, and hibernation would only keep sockets and their attachments, so the 3-hour close would have to wait for the next message. Classroom rooms are short and mostly busy, so hibernation would save little and cost exact closing; the sockets use the ordinary WebSocket API and the object stays awake while a room is open. Idle open rooms are therefore billed for their open time.
