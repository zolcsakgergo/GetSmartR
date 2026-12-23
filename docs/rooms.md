# Study rooms ("Brain Arenas")

Kids compete in a room that one browser hosts. The relay passes sealed messages between browsers and keeps nothing.

## Joining

- The host opens a room and gets a 6-symbol code (28 symbols, no look-alikes) and a link of the form `/#/join/CODE/KEY`. The key sits after `#`, which browsers never send to any server. A QR code carries this link.
- Every join, by link or by typed code, exchanges an ECDH (P-256) key between that kid's browser and the host's, so each kid has a key of their own. The host hands a typed-code kid the room key under it only after the host lets that kid in. Views of a hosted game travel under the kid's own key and never under the room key.
- Each kid gets a generated name such as "Brave Otter" (English or Hungarian) and an avatar, with a reroll before joining. The host refuses any nickname that is not a generated one, so no typed name reaches the board.
- The host admits each kid (or turns on auto-admit), can lock the room, and holds at most 40 kids.

## Rounds

The host picks, per round, a minigame, the skills, and the mode:

- `own-level`: every kid gets questions at their own level (the seed is mixed with the kid's id).
- `same-questions`: everyone gets the same questions at levels the host chooses.

In the older minigames every browser builds questions from the round's seed. The host rebuilds each kid's game from their answers, clamps the reported time to between 300 ms and the time since the host last heard from that kid plus their round trip (at most 2 s of credit), and alone awards points. The board goes out at most once a second; the final results go to everyone at the end. Ties share a rank.

In the older minigames a kid who reloads their tab mid-round takes their seat back with their token and keeps their points, but sits out the rest of that round. In a table game the seat is held for 2 minutes and the kid picks up the table's current view.

## Brain Arenas games on tables

Nine games run on the host rather than in each kid's browser: Maths Fortune, Archipelago, Maths Detectives, Conquest, Maths Tricks, Maths Bingo, Pin It, Product Four and Tug of War. Pin It is a solo game: each kid places ten pins on a number line (0–10, 0–100, 0–1000, 0 to 1 or −10 to 10, chosen from the kid's levels) and earns up to 3 stars a pin for landing within 2%, 5% or 10% of the line from the target. A pin is an integer from 0 to 1000, in thousandths of the line, and a kid's view holds only the current target and how the last pin went. It has no printed deck. Number Pyramid is also solo: each kid gets five towers built from the round's seed, fills hidden bricks with `fill` actions (row, column, integer), and scores a point for each right brick; a kid's view shows only the known bricks, and the tier follows the kid's mean level. It has no printed deck. Product Four is a table of exactly 2 (so a round needs an even number of kids): two seats share two clips on the factors 1–9, or −9 to 9 with `settings.negatives`, and claim products on a 6×6 grid the seed shuffles; a move names the clip, the factor and the square the kid says holds the product, a right square is claimed and a wrong one passes the turn, and four in a row wins (3 points, 1 each for a tie, squares claimed break ties). Everything is public, and it has no printed deck. The host keeps each table's game state and the round's seed (dice, card draws and maps come from it) until the round ends, and shows the seed in the results only.

- Seating: the host splits the arena into tables of 2 to 5 (`settings.tableSize`, default 5), at random from the seed or by level (`settings.seating`). Fortune, Archipelago and Detectives are solo, so each kid sits at a table of one.
- A kid's move is `action{roundId, tableId, seq, action}`. The host checks the action against that game's Zod schema, judges it, and answers with `view{roundId, tableId, rev, ack, view}` sealed under that kid's key alone. A view holds the kid's own hand and the public table, never an answer or another kid's hand. `seq` counts a kid's moves; `ack` is the last one the host dealt with, a refused move included. A move that never arrived is not sent again: a kid who returns takes the host's next view whatever its numbers and carries on from its `ack`.
- The host times every move itself. A seat the table waits on is passed by the host when its turn timer ends (`settings.turnMs`, 60 seconds by default). A seat whose connection dropped is held for 2 minutes, then passed.
- `roundStart` carries `tables` and `settings`. Board rows carry `unit` (points, tokens, squares, missions or cards) and `tiebreak`, and a result row carries `tableId`, `tableRank` and `placement`. A table ranks its own seats by score, then tiebreak. Across a room's rounds the host adds either each game's scores (`scores`) or placement points, one per seat beaten plus one (`placement`).
- Question source is the host's choice per round: generated questions by default, or a printed pack (`settings.source: "printed"`, `settings.pack`; Detectives also takes `settings.mission` and `settings.hostCheck`). In own-level mode each kid gets the pack made for their rating (`content/packs.json`), the host's pack when it fits; same-questions gives everyone the host's pack. A used-up Archipelago pile is shuffled again. Printed decks are fetched only when chosen. In Detectives with `hostCheck` on, a solved mission waits for the host's approval, which no kid can send.
- A pass is the host's alone: a kid cannot send one. In Tricks it spends the seat's top card, scored for nobody, so a table whose only cards belong to an absent seat runs out. An expired turn is passed before any later move is read. A kid who is back inside the hold gets a fresh turn clock; one who was never away, or whose hold ran out, keeps theirs. After a host reload every seat is held for 2 minutes.
- A host that reloads rebuilds each table from the seed, the seating and the log of accepted moves.
- Each game is its own code chunk, loaded when the first round of it starts; `pnpm size` fails if a game has no chunk of its own, if a game's code is part of the first page load, if core plus rooms is over 50 KB gzipped on first load, or if the page's first load is over 63 KB gzipped, if a game's own chunks (its screen included) are over 5 KB gzipped, or if all the page's code, the lazy game and screen chunks included, is over 66 KB gzipped plus 5 KB for each game after the first five and for each play screen of the first five, or if How to play, which has a chunk of its own loaded on demand, is over 24 KB gzipped. Core plus rooms is built alone, with the room code and every core value the screens import (`apps/web/size-entry.ts`) but none of the screen code; the page is the built site. Zoo Escape is the one game with a higher cap, 8 KB, because a child racing downloads the race and its trail map together; the page total does not rise for it. Its solo practice screen (`zoo-solo`) has a separate 5 KB cap and still counts toward the page total. Printed decks are content and counted apart, as is How to play, and the total is the first load plus the lazy chunks. Each hosted game's play screen, its words and the table cards it puts on the host's board are one lazy chunk; solo practice runs the same driver in the child's tab, with a computer in the second seat of Conquest and Tricks, and the host's shared screen draws only each table's public view. The host screen is a lazy chunk too, fetched when someone opens it, so children's devices never download it.

## Team play

For Maths Conquest, Maths Tricks and Maths Detectives the host can play a round in teams instead of kids at tables (`settings.play: "teams"`, `settings.teams`: 2 to 5, or 2 to 4 for Tricks; `settings.seating` splits the class at random or by level, dealing kids in level order back and forth across the teams). Fortune and Archipelago have no team play. Tug of War (`tug`) is played as two teams: its team rules set `each`, so there are no ballots or choosers and every member's own answer is played for the team's seat as it comes, with the member's id as the acting seat. Its view and results follow the seat the team holds, and each member's own right and wrong answers are counted in their team's stats. A team of one kid (or a table of two kids with no teams) plays the same game with a seat per kid.

- A team is one seat. Conquest and Tricks seat every team at one table and share one board; Detectives gives each team a table of its own. The game never learns that a seat is several kids: the host plays one action for the seat. A team plays at the median level of its members.
- `roundStart.teams` lists each team (id `team1`..`team5`) and its members; `tables[].seats` holds team ids. Every member's `view` carries the team's seat view plus `team`: the members, the chooser, what the team `need`s (`direct`, `stage`, `answer` or nothing), the staged choice, who has `voted` (never what) and how many right answers are `needed`.
- A choice (a Conquest difficulty or map move, a Tricks pick) belongs to the chooser alone. The chooser is the next member in turn after every choice, skipping a member whose connection dropped. In Tricks the chooser sends `{type: "pick", cards, power?}`, which every member then plays with their own answers.
- Every member answers once. The team's seat moves as soon as most members are right (1, 2, 2, 3 and 3 of 1 to 5), or as soon as so many are wrong that most cannot be, and then plays the answer that decided it. A late answer is ignored. The turn timer passes for a team like for a seat, and a team is away only when every member is.
- A member's results row has their team's rank, score and placement (placement counts teams, not kids) and the answers that member gave.

## Protocol v2

Every message is sealed (AES-GCM, fresh 96-bit IV, routing fields as associated data, per-sender counter against replays) and checked with Zod after unsealing. See `packages/rooms/src/protocol.ts`.

- Player to host: `hello`, `answer`, `action`, `react`, `ping`.
- Host to players: `welcome`, `denied`, `lobby`, `roundStart`, `view`, `board`, `roundEnd`, `reactions` (one frame a second listing that second's claps), `closed`, `pong`.

The host sends room messages only to admitted seats. Round messages include only the receiving child's skill levels; classmates receive public standings without those levels. A room link contains the room key, so it must be shared carefully.

## Relay

`services/relay` is the code of a Cloudflare Worker plus one Durable Object per room code, created in the EU jurisdiction. It runs in the same Worker as the pages (root `wrangler.jsonc`), under `/arena`; see [deploying.md](deploying.md). It calls no storage API, sets no alarm, logs nothing and has observability off. Seat numbers, forwarding, the 40-seat cap, the frame allowance (20 frames a second per kid, 100 for the host), the 2-minute wait after the host leaves and the 3-hour limit all live in `packages/rooms/src/hub.ts`, which the Durable Object, the in-memory transport and the BroadcastChannel transport share.

Local development: run `pnpm build` once on a fresh checkout (Wrangler needs `apps/web/dist`), then `pnpm --filter @getsmartr/relay dev` (the local runtime cannot pin a jurisdiction, so `LOCAL_DEV` turns pinning off there and nowhere else). The web app connects to `/arena` on its own origin, so `pnpm dev` proxies `/arena` to that local relay and the Content Security Policy needs no relay address.

## Privacy notice (draft: needs review before it is published)

Not yet accurate for publication: Cloudflare records Durable Object IDs outside the EU, which the claim that nothing is left on any server does not allow for. See [deploying.md](deploying.md#go-live).

While a room is open, the relay passes sealed messages between the devices in it and, like any web server, sees their IP addresses. It cannot read names, answers or scores, and it stores nothing: when the room ends, nothing is left on any server. Names are generated, not typed. Each browser keeps a kid's own name, avatar, rating and rejoin token in tab storage that the browser clears when the tab closes; "Forget me" clears it sooner.

## Tests

- `pnpm test`: unit and property tests for sealing, protocol, reducers, hub, transports and sessions (Vitest, fast-check), plus the relay's tests in workerd.
- `pnpm e2e`: Playwright with one host and three kids through the local Worker (pages and relay): join by link and by code, two rounds in both modes, identical boards, host reload, room close, five kids at two Maths Tricks tables, and the privacy check that records every request and WebSocket frame and fails on any plain-text name, answer or key, any request to another origin, any hand or table field in plain text, any ciphertext shared between two kids' connections, or anything left in cookies, `localStorage`, IndexedDB or caches. First run: `pnpm exec playwright install chromium`.

## Rules the host enforces

- Race to N is won by whoever reaches the target first, judged by the later of when the host received that answer and the round start plus the kid's game clock (which counts every 1.5 s wrong-answer pause, so skipping a pause gains no place); everyone else is ranked by points beneath them.
- The host ignores a new answer that arrives after the round's deadline plus a short in-flight grace. Zoo Escape has no grace: the host stops scoring at three minutes.
- A kid rates its own level with the time it reports (at least 300 ms), and the host rates the same way, so both build the same next question. The host scores with a clamped time: at least 300 ms and at most the time since the kid's last answer plus its round trip.
- The host saves its room after every accepted answer or move (at most every 300 ms), and writes a save still waiting when the page is hidden, so a reload keeps every move a kid was shown as counted. After a reload, the welcome says how many of a kid's answers the host holds, and the kid resends only the rest, marked as replays and spaced under the relay's per-kid limit. A replayed answer keeps the 300 ms floor but skips the upper clamp, so a replay can only claim a slower time, never a faster one.
- The host paces its own frames to 80 per second and sends one roster per burst of changes and one frame of reactions per second, so admitting a class of 40 stays inside the relay's per-socket allowance. The relay holds each socket to its allowance on average: unused frames are saved up, a second's worth for a kid and two seconds' worth for the host. A delay on the way can make one second's frames arrive together with the next second's, and the saved frames absorb that instead of the relay closing the host.

## Relay and hibernation

The relay keeps a room's seats, host token and the two room timers (2 minutes after the host leaves, 3 hours at most) in memory and never writes storage; alarms would be stored, so they are not used. Cloudflare keeps an object with a pending timer awake, and hibernation would only keep sockets and their attachments, so the 3-hour close would have to wait for the next message. Classroom rooms are short and mostly busy, so hibernation would save little and cost exact closing; the sockets use the ordinary WebSocket API and the object stays awake while a room is open. Idle open rooms are therefore billed for their open time.

## Zoo Escape

The whole class races in one race from the zoo to the waterfall, 24 paces. The host chooses addition, subtraction, multiplication or exact division in either question mode. There is no steering, passive progress or rating change.

**Cards.** Every answer is a typed number. Besides plain sums there are missing-number cards (`3 + ? = 7`) and double and half cards, drawn from the chosen skills' own ranges; a small level that has used up its doubles goes back to sums. New cards do not repeat a sum while the level still has unused ones, after which the longest unseen comes back. In own-level mode two 3-pace answers in a row raise the child's level by one in every chosen skill and a miss lowers it by one, staying within each skill's levels. In same-questions mode no level moves, so every child meets the same new cards. A child's level is never shown, sent to others or saved.

**Speed.** A right answer runs 3 paces in the first third of the card's own time limit, 2 in the second and 1 after that. No card times out. The next card appears three seconds after an answer, and the host leaves that pause out of the child's time. The host times each child itself, from that child's own card.

**Misses.** A wrong answer shows the right one. The sum returns after two other cards; in same-questions mode every child still meets the same new cards in the same order. With three missed sums unsolved the keeper's buggy holds the child: the next right answer earns no paces, clears the misses and frees them. Nobody is ever out. Misses and the buggy are private: the board, the class screen and the results show paces, time and place only.

**Crates.** Three right answers in a row earn a crate, and a child holds one item at a time and uses it when they like. What is in it goes by their place as they earn it: the leader (nobody ahead) gets a **leaf shield**, so the next miss brings no buggy (the sum still returns); a child with fewer than two racers behind who is three or more paces off the lead gets a **vine swing**, up to 5 paces at once, never past the next racer ahead or the waterfall; everyone else gets a **golden acorn**, so the next right answer counts double. No item can be used while the buggy holds the child, and an item only ever helps its owner. Alone, the child always leads, so every crate holds a leaf shield.

**Shortcuts.** After 30% and 63% of the course (from 8 and 16 paces) a card one level harder is on offer for 2 extra paces. The offer stands for five seconds after the pause; with no choice the usual card opens, timed from then. The harder card is a plain sum (or a double or half from a level made of them) one level above where the child's climbing has got to: in a room the next level of the next new card's skill, and at that skill's top the next skill of the same operation in the catalog, chosen for the round or not; alone, the next level in the starting list. It moves the level like any other answer, and in same-questions mode it leaves every later new card unchanged. The offer waits for a new card that has one, so a child on the hardest sums sees none.

The host judges both. Its stamp on a logged answer or item holds the other racers' paces where they decide something (`GameDriver.stamp`), so a host reload replays the same crates, and answers logged before the stamp replay without crates or shortcuts.

**What is on screen.** A crate button beside the sum counts down to the next crate and holds the item; an armed shield or acorn rides beside the child's name. A shortcut is two buttons in place of the card, with the five seconds draining under them. A child's trail map marks every racer: their own face and the nearest rivals as faces, the rest as dots. The stage names the two nearest racers ahead and the two behind (filled up from either side), shows one too far to draw as a face with the pace difference, and says how far the nearest one is. The class screen shows one trail map with every face and names the leader, above the live board. A nickname that names a fox, rabbit or panda gets that animal; the other children take the five animals by seat.

**The end.** 24 paces reach the waterfall; equal host-observed finish times tie, and everyone else ranks by paces. The round ends when every child is home or after three minutes.

**Alone**, from the practice menu, a child plays the same race with no rivals: the tab runs the room's own Zoo Escape driver (`zooSoloScreen` in `apps/web/src/app/zoo-solo.ts`, a chunk of its own that only the practice menu fetches). The child picks a starting level: sums to 10, doubles and halves, sums to 20 (preselected), easy tables, all tables or hard tables. The level then moves along that list by the same rule. There is no host, relay connection, board or place, and nothing is saved: a reload returns to the home page. Play again starts a new race.

The screen is built from pictures and CSS, fetched only when Zoo Escape is played or shown: a child's screen loads the race and the trail map, and the class screen loads the map with its styles and the animals' heads (`zoo-map`, `/zoo/heads.webp`). Zoo Escape's own code may reach 8 KB gzipped, above the 5 KB other games get. Boosts draw speed lines and dust, a vine swing swings the runner; reduced motion shows still poses that jump between positions.

Each card's clock starts at the host's time it opened, three seconds after the last answer (or when the child took or left a shortcut), so the pause, the meter and the score agree whatever the connection does, and a reload finds the meter where it was. A round begun under the earlier ten-boost rules (no version in the saved round) replays under them after a host reload, and one begun before levels moved (version 2) replays with the same plain sums. A double or half card's text is still a sum with the same answer, so a page from before these cards can answer it.
