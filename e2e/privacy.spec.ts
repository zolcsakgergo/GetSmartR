import { expect, test } from "@playwright/test";
import { type TricksState, tricks } from "../packages/core/src/index.ts";
import { nextAction } from "../packages/rooms/test/arena-support.ts";
import { type Capture, findLeaks, leftovers, record, type Secrets } from "./support/privacy.ts";
import {
  autoplay,
  type Device,
  device,
  hostState,
  playerState,
  playTable,
} from "./support/room.ts";

const PORT = process.env.GSR_E2E_PORT ?? "8787";
const WEB = `http://localhost:${PORT}`;
const RELAY = `ws://localhost:${PORT}`;
const OWN_ORIGINS = [WEB, RELAY];

const emptyCapture = (): Capture => ({ requestUrls: [], sockets: [] });

test("a whole session puts no name, answer or key in plain text, calls nobody else and leaves nothing on the devices", async ({
  browser,
}) => {
  const capture = emptyCapture();
  const host = await device(browser, "/", (p) => record(p, capture));
  const { code, link } = await host.page.evaluate(() => window.gsrRooms.host());
  const roomKey = new URL(link).hash.split("/")[3] as string;

  const byLink = await device(browser, link, (p) => record(p, capture));
  await byLink.page.evaluate(() => window.gsrRooms.joinFromFragment());
  const byCode = await device(browser, "/", (p) => record(p, capture));
  await byCode.page.evaluate((c) => window.gsrRooms.join({ code: c }), code);

  await expect
    .poll(() =>
      host.page.evaluate(() => Object.keys(window.gsrRooms.hostState()?.players ?? {}).length),
    )
    .toBe(2);
  await host.page.evaluate(() => window.gsrRooms.admitAll());
  await expect.poll(async () => (await playerState(byCode))?.phase).toBe("lobby");
  await host.page.evaluate(() =>
    window.gsrRooms.startRound(
      { gameId: "sprint", skills: ["add.within10"], mode: "own-level", durationMs: 4000 },
      1000,
    ),
  );
  await autoplay(byLink);
  await autoplay(byCode);
  await expect
    .poll(async () => (await playerState(byCode))?.phase, { timeout: 15_000 })
    .toBe("results");
  await byLink.page.evaluate(() => window.gsrRooms.react("clap"));

  const names = [byLink, byCode].map(async (d) => (await playerState(d))?.nickname as string);
  const avatars = await Promise.all(
    [byLink, byCode].map(
      async (d) => (await d.page.evaluate(() => sessionStorage.getItem("gsr:v1:avatar"))) ?? "",
    ),
  );
  const secrets: Secrets = {
    words: [
      ...(await Promise.all(names)),
      ...avatars.map((a) => JSON.parse(a || '""') as string),
      roomKey,
    ].filter(Boolean),
    origins: OWN_ORIGINS,
  };
  expect(secrets.words.length).toBeGreaterThanOrEqual(5);

  // Something actually crossed the wire, so an empty capture cannot pass.
  expect(capture.sockets).toHaveLength(3);
  expect(capture.sockets.every((s) => s.url.startsWith(`${RELAY}/arena/room/${code}?`))).toBe(true);
  expect(capture.sockets.flatMap((s) => s.frames).length).toBeGreaterThan(50);
  expect(findLeaks(capture, secrets)).toEqual([]);

  // The key travelled in the link's fragment only: no request line or socket address carries it.
  expect(capture.requestUrls.some((u) => u.includes(roomKey))).toBe(false);
  for (const d of [host, byLink, byCode]) expect(await leftovers(d.context, d.page)).toEqual([]);
  // When the host ends the room, every kid is told and no room record or rejoin token stays in any tab.
  await host.page.evaluate(() => window.gsrRooms.endRoom());
  await expect.poll(async () => (await playerState(byCode))?.phase).toBe("ended");
  await expect.poll(async () => (await playerState(byLink))?.phase).toBe("ended");
  for (const d of [host, byLink, byCode]) {
    const left = await d.page.evaluate(() => Object.keys(sessionStorage));
    expect(left.filter((k) => /room|token|snapshot|rejoin/i.test(k))).toEqual([]);
  }
  expect(findLeaks(capture, secrets)).toEqual([]);
  // What a tab does keep is under the one namespace Forget me clears.
  const keys = await byCode.page.evaluate(() => Object.keys(sessionStorage));
  expect(keys.length).toBeGreaterThan(0);
  expect(keys.every((k) => k.startsWith("gsr:v1:"))).toBe(true);
  for (const d of [host, byLink, byCode]) await d.context.close();
});

test("a hosted round of Maths Tricks puts no hand, answer or name in plain text and no hand on another kid's connection", async ({
  browser,
}) => {
  const capture = emptyCapture();
  const perKid: Capture[] = [emptyCapture(), emptyCapture()];
  const host = await device(browser, "/", (p) => record(p, capture));
  const { code, link } = await host.page.evaluate(() => window.gsrRooms.host());
  // One kid joins by the link and one by the typed code, so both key paths carry views.
  const kids = [
    await device(browser, link, (p) => (record(p, capture), record(p, perKid[0] as Capture))),
    await device(browser, "/", (p) => (record(p, capture), record(p, perKid[1] as Capture))),
  ];
  await (kids[0] as Device).page.evaluate(() => window.gsrRooms.joinFromFragment());
  await (kids[1] as Device).page.evaluate((c) => window.gsrRooms.join({ code: c }), code);
  await expect
    .poll(() =>
      host.page.evaluate(() => Object.keys(window.gsrRooms.hostState()?.players ?? {}).length),
    )
    .toBe(2);
  await host.page.evaluate(() => window.gsrRooms.admitAll());
  for (const k of kids) await expect.poll(async () => (await playerState(k))?.phase).toBe("lobby");
  await host.page.evaluate(() =>
    window.gsrRooms.startRound(
      { gameId: "tricks", skills: ["add.within10"], mode: "own-level", durationMs: 300_000 },
      500,
    ),
  );
  for (const k of kids)
    await expect.poll(async () => (await playerState(k))?.round?.hosted?.view).toBeTruthy();

  // Hands as the host holds them, read before anything is played, so they are what the wire must never show.
  const table = (await hostState(host))?.round?.hosted?.tables[0] as
    | { state: { players: Record<string, { hand: unknown[] }> } }
    | undefined;
  const hands: string[] = Object.values(table?.state.players ?? {}).flatMap((p) =>
    p.hand.map((c) => JSON.stringify(c)),
  );
  expect(hands.length).toBeGreaterThanOrEqual(6);
  const names = await Promise.all(
    kids.map(async (k) => (await playerState(k))?.nickname as string),
  );
  const secrets: Secrets = { words: names.filter(Boolean), origins: OWN_ORIGINS };
  expect(secrets.words).toHaveLength(2);

  // Throughout play, each kid's decoded view is exactly their own seat's view of the host's table and not the other's.
  let exact = 0;
  let foreign = 0;
  await playTable(host, kids, "tricks", nextAction, async () => {
    const states = await Promise.all(kids.map(playerState));
    const live = (await hostState(host))?.round?.hosted?.tables[0] as
      | { rev: number; state: TricksState }
      | undefined;
    if (live)
      for (const me of states) {
        const h = me?.round?.hosted;
        if (!me?.id || !h?.view || h.rev !== live.rev) continue;
        const own = JSON.stringify(tricks.view(live.state, me.id));
        const other = states.find((o) => o?.id && o.id !== me.id)?.id as string;
        if (JSON.stringify(h.view) === own) exact++;
        if (JSON.stringify(h.view) === JSON.stringify(tricks.view(live.state, other))) foreign++;
      }
    return states.every((s) => s?.phase === "results");
  });
  expect(exact).toBeGreaterThan(5);
  expect(foreign).toBe(0);

  const frames = capture.sockets.flatMap((s) => s.frames);
  expect(frames.length).toBeGreaterThan(100);
  expect(findLeaks(capture, secrets)).toEqual([]);
  for (const hand of hands) expect(frames.some((f) => f.includes(hand))).toBe(false);

  // Each kid's own connection carried views sealed for that kid alone: no ciphertext is shared between the two.
  const sealedTo = (c: Capture) =>
    c.sockets
      .flatMap((s) => s.frames)
      .map((f) => JSON.parse(f) as { t?: string; k?: string; ct?: string; to?: number })
      .filter((f) => f.t === "frame" && f.k === "p" && typeof f.ct === "string");
  const [a, b] = [sealedTo(perKid[0] as Capture), sealedTo(perKid[1] as Capture)];
  expect(a.length).toBeGreaterThan(5);
  expect(b.length).toBeGreaterThan(5);
  const received = (list: typeof a) => list.filter((f) => f.to !== 0);
  const cts = new Set(received(a).map((f) => f.ct));
  expect(received(b).filter((f) => cts.has(f.ct))).toEqual([]);

  await host.page.evaluate(() => window.gsrRooms.endRoom());
  for (const d of [host, ...kids]) await d.context.close();
});

test("the leak check can fail: a nickname sent in plain text, and a request to another site, are both caught", async ({
  browser,
}) => {
  const capture = emptyCapture();
  const d = await device(browser, "/", (p) => record(p, capture));
  await d.page.evaluate(async (relay) => {
    const ws = new WebSocket(`${relay}/arena/room/ABCDEF?role=player`);
    await new Promise((r) => {
      ws.onclose = r;
      ws.onopen = () => {
        ws.send(JSON.stringify({ t: "frame", to: 0, nickname: "Brave Otter" }));
      };
    });
  }, RELAY);
  const leaks = findLeaks(capture, { words: ["Brave Otter"], origins: OWN_ORIGINS });
  // The word itself must be caught in the frame, not only reported inside the field-name message.
  expect(leaks.some((l) => l.startsWith('"Brave Otter" appears in plain text'))).toBe(true);
  // A separate detector: the frame is also caught for carrying a protocol field name in plain text.
  expect(leaks.some((l) => l.startsWith('plain protocol field "nickname" in:'))).toBe(true);

  const posted: Capture = {
    requestUrls: [`${WEB}/log?who=Brave%20Otter`],
    requestBodies: ["answer=42 Swift Panda"],
    sockets: [],
  };
  const fromRequests = findLeaks(posted, {
    words: ["Brave Otter", "Swift Panda"],
    origins: OWN_ORIGINS,
  });
  expect(fromRequests).toHaveLength(2);

  const elsewhere: Capture = { requestUrls: ["https://analytics.example/collect"], sockets: [] };
  expect(findLeaks(elsewhere, { words: [], origins: OWN_ORIGINS })).toEqual([
    "request left our origins: https://analytics.example",
  ]);
  await d.context.close();
});
