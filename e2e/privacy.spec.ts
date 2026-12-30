import { type Browser, expect, type Page, test } from "@playwright/test";
import { defaultCatalog, type TricksState, tricks } from "../packages/core/src/index.ts";
import { nextAction } from "../packages/rooms/test/arena-support.ts";
import {
  type Capture,
  findLeaks,
  leftovers,
  plainHands,
  record,
  type Secrets,
} from "./support/privacy.ts";
import {
  autoplay,
  type Device,
  device,
  hostState,
  playerState,
  playTable,
  stopAutoplay,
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

/** A host and three kids, one by link and two by typed code, each page recorded alone and all together. */
async function hostedRoom(browser: Browser) {
  const all = emptyCapture();
  const perKid: Capture[] = [emptyCapture(), emptyCapture(), emptyCapture()];
  const host = await device(browser, "/", (p) => record(p, all));
  const { code, link } = await host.page.evaluate(() => window.gsrRooms.host());
  const kids = [
    await device(browser, link, both(all, perKid[0] as Capture)),
    await device(browser, "/", both(all, perKid[1] as Capture)),
    await device(browser, "/", both(all, perKid[2] as Capture)),
  ];
  await (kids[0] as Device).page.evaluate(() => window.gsrRooms.joinFromFragment());
  for (const k of kids.slice(1))
    await k.page.evaluate((c) => window.gsrRooms.join({ code: c }), code);
  await expect
    .poll(() =>
      host.page.evaluate(() => Object.keys(window.gsrRooms.hostState()?.players ?? {}).length),
    )
    .toBe(3);
  await host.page.evaluate(() => window.gsrRooms.admitAll());
  for (const k of kids) await expect.poll(async () => (await playerState(k))?.phase).toBe("lobby");
  const names = await Promise.all(
    kids.map(async (k) => (await playerState(k))?.nickname as string),
  );
  expect(names.filter(Boolean)).toHaveLength(3);
  return { host, kids, all, perKid, names };
}

const both = (a: Capture, b: Capture) => (p: Page) => {
  record(p, a);
  record(p, b);
};

type Wire = { t?: string; k?: string; ct?: string; to?: number; from?: number };
const sealedFrames = (c: Capture) =>
  c.sockets
    .flatMap((s) => s.frames)
    .map((f) => JSON.parse(f) as Wire)
    .filter((f) => f.t === "frame" && typeof f.ct === "string");

/**
 * Every pairwise frame the host sent to one kid opens with that kid's own key and with no other kid's; every frame a
 * kid sent is pairwise too, so none rests on the key all kids share.
 */
async function expectSealedPerKid(kids: Device[], perKid: Capture[]) {
  for (const [i, own] of perKid.entries()) {
    const frames = sealedFrames(own);
    const fromHost = frames.filter((f) => f.to !== 0 && f.k === "p");
    expect(fromHost.length).toBeGreaterThan(5);
    expect(frames.filter((f) => f.to === 0).every((f) => f.k === "p")).toBe(true);
    const sample = [...fromHost.slice(0, 4), ...fromHost.slice(-4)];
    for (const [j, other] of kids.entries()) {
      const opens = await Promise.all(
        sample.map((f) => other.page.evaluate((fr) => window.gsrRooms.canOpen(fr as never), f)),
      );
      expect(opens, `kid ${i} frames on kid ${j}`).toEqual(sample.map(() => i === j));
    }
  }
}

/** Keeps everything the page manages to decrypt, so a test can read what reached a child and not only who could. */
function readMail() {
  const w = window as unknown as { opened: string[] };
  w.opened = [];
  const decrypt = crypto.subtle.decrypt.bind(crypto.subtle);
  crypto.subtle.decrypt = async (...args) => {
    const plain = await decrypt(...args);
    w.opened.push(new TextDecoder().decode(plain));
    return plain;
  };
}

type Mail = {
  type: string;
  done?: unknown[];
  results?: { id: string; levels?: unknown }[];
};
/** The messages a page has opened since `readMail`, taking them so the next read starts afresh. */
const mail = async (d: Device) =>
  (await d.page.evaluate(() => (window as unknown as { opened: string[] }).opened.splice(0)))
    .map((text) => (JSON.parse(text) as { m: Mail | string }).m)
    .filter((m): m is Mail => typeof m === "object");

test("a returning child's own answers and results reach that child alone", async ({ browser }) => {
  const all = emptyCapture();
  const host = await device(browser, "/", (p) => record(p, all));
  const { code, link } = await host.page.evaluate(() => window.gsrRooms.host());
  const byLink = await device(browser, link, (p) => record(p, all));
  const byCode = await device(browser, "/", (p) => record(p, all));
  await byLink.page.evaluate(() => window.gsrRooms.joinFromFragment());
  await byCode.page.evaluate((c) => window.gsrRooms.join({ code: c }), code);
  await expect.poll(async () => Object.keys((await hostState(host))?.players ?? {}).length).toBe(2);
  await host.page.evaluate(() => window.gsrRooms.admitAll());
  await expect.poll(async () => (await playerState(byCode))?.phase).toBe("lobby");
  await host.page.evaluate(() =>
    window.gsrRooms.startRound(
      { gameId: "sprint", skills: ["add.within10"], mode: "own-level", durationMs: 20_000 },
      500,
    ),
  );
  const answered = async (d: Device) => (await playerState(d))?.round?.game?.answers.length ?? 0;
  for (const d of [byLink, byCode]) {
    await expect.poll(async () => (await playerState(d))?.round?.started).toBe(true);
    await autoplay(d);
    await expect.poll(() => answered(d)).toBeGreaterThan(1);
    await stopAutoplay(d);
  }
  const held = await answered(byLink);
  const theirs = await answered(byCode);
  const id = async (d: Device) => (await playerState(d))?.id as string;
  const ids = [await id(byLink), await id(byCode)] as const;
  for (const d of [byLink, byCode]) await d.page.context().addInitScript(readMail);

  await byCode.page.evaluate(readMail);
  await byLink.page.reload();
  await byLink.page.waitForFunction(() => "gsrRooms" in window);
  await byLink.page.evaluate(() => window.gsrRooms.joinFromFragment());
  await expect.poll(() => answered(byLink)).toBe(held);
  const histories = (read: Mail[]) => read.flatMap((m) => (m.done ? [m.done.length] : []));
  expect(histories(await mail(byLink))).toEqual([held]);
  expect(histories(await mail(byCode))).toEqual([]);
  expect(await answered(byCode)).toBe(theirs);

  await expect
    .poll(async () => (await playerState(byCode))?.phase, { timeout: 30_000 })
    .toBe("results");
  await expect.poll(async () => (await playerState(byLink))?.phase).toBe("results");
  await mail(byLink);
  await byCode.page.reload();
  await byCode.page.waitForFunction(() => "gsrRooms" in window);
  await byCode.page.evaluate((c) => window.gsrRooms.join({ code: c }), code);
  await expect.poll(async () => (await playerState(byCode))?.phase).toBe("results");
  const resent = (await mail(byCode)).filter((m) => m.type === "roundEnd");
  expect(resent).toHaveLength(1);
  const rows = resent[0]?.results ?? [];
  expect(rows.map((r) => r.id).sort()).toEqual([...ids].sort());
  expect(rows.filter((r) => r.levels).map((r) => r.id)).toEqual([ids[1]]);
  expect((await mail(byLink)).filter((m) => m.type === "roundEnd")).toEqual([]);
  expect(findLeaks(all, { words: [], origins: OWN_ORIGINS })).toEqual([]);
  for (const d of [host, byLink, byCode]) await d.context.close();
});

test("a hosted round of Maths Tricks puts no hand, answer or name in plain text and no hand on another kid's connection", async ({
  browser,
}) => {
  const { host, kids, all, perKid, names } = await hostedRoom(browser);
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
  expect(hands.length).toBeGreaterThanOrEqual(9);
  const secrets: Secrets = { words: names, origins: OWN_ORIGINS };

  // Throughout play, each kid's decoded view is exactly their own seat's view of the host's table and no other's.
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
        const shown = JSON.stringify(h.view);
        const own = JSON.stringify(tricks.view(live.state, me.id));
        if (shown === own) exact++;
        // Two kids with no cards left see the same view, which shows nothing of another's hand.
        else
          for (const o of states)
            if (o?.id && o.id !== me.id && shown === JSON.stringify(tricks.view(live.state, o.id)))
              foreign++;
      }
    return states.every((s) => s?.phase === "results");
  });
  expect(exact).toBeGreaterThan(8);
  expect(foreign).toBe(0);

  expect(all.sockets.flatMap((s) => s.frames).length).toBeGreaterThan(100);
  expect(findLeaks(all, secrets)).toEqual([]);
  expect(plainHands(all, hands)).toEqual([]);
  await expectSealedPerKid(kids, perKid);

  await host.page.evaluate(() => window.gsrRooms.endRoom());
  for (const d of [host, ...kids]) await d.context.close();
});

test("a hosted round of Maths Fortune puts no question, answer or name in plain text and no frame opens on another kid", async ({
  browser,
}) => {
  const { host, kids, all, perKid, names } = await hostedRoom(browser);
  await host.page.evaluate(() =>
    window.gsrRooms.startRound(
      { gameId: "fortune", skills: ["add.within10"], mode: "own-level", durationMs: 300_000 },
      500,
    ),
  );
  // Each kid's questions as their own screen showed them, collected while they play.
  const asked = new Set<string>();
  // The page hands the host's state over as JSON, which loses the skill catalog the bot's answer lookup needs.
  const withCatalog = (game: string, state: unknown, seat: string) =>
    nextAction(
      game,
      {
        ...(state as { config: object }),
        config: { ...(state as { config: object }).config, catalog: defaultCatalog },
      },
      seat,
    );
  await playTable(host, kids, "fortune", withCatalog, async () => {
    const states = await Promise.all(kids.map(playerState));
    for (const s of states) {
      const step = (
        s?.round?.hosted?.view as { step?: { question?: unknown; card?: unknown } } | null
      )?.step;
      const q = step?.question ?? step?.card;
      if (q) asked.add(JSON.stringify(q));
    }
    return states.every((s) => s?.phase === "results");
  });
  expect(asked.size).toBeGreaterThan(5);

  const frames = all.sockets.flatMap((s) => s.frames);
  expect(findLeaks(all, { words: names, origins: OWN_ORIGINS })).toEqual([]);
  // A question on the wire in plain text would be its JSON, bare in a frame or escaped inside a string field.
  const asWritten = [...asked].flatMap((q) => [q, JSON.stringify(q).slice(1, -1)]);
  expect(plainHands(all, asWritten)).toEqual([]);
  expect(frames.some((f) => f.includes('"kind":"answer"'))).toBe(false);
  await expectSealedPerKid(kids, perKid);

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

  // A hand or a question that reaches the wire in plain text is caught, whether it sits in a field or in a string.
  const planted: Capture = {
    requestUrls: [],
    sockets: [
      {
        url: "ws://localhost:8787/room/ABCDEF?role=player",
        frames: [
          JSON.stringify({
            t: "frame",
            to: 2,
            view: { hand: [{ id: "AMBER 2", text: "4² + 2" }] },
          }),
        ],
      },
    ],
  };
  expect(plainHands(planted, ['"AMBER 2"', '"7 + 8"'])).toEqual(['"AMBER 2"']);
  expect(
    findLeaks(planted, { words: [], origins: OWN_ORIGINS }).some((l) => l.includes('"hand"')),
  ).toBe(true);

  const elsewhere: Capture = { requestUrls: ["https://analytics.example/collect"], sockets: [] };
  expect(findLeaks(elsewhere, { words: [], origins: OWN_ORIGINS })).toEqual([
    "request left our origins: https://analytics.example",
  ]);
  await d.context.close();
});
