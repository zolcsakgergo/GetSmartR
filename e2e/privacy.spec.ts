import { expect, test } from "@playwright/test";
import { type Capture, findLeaks, leftovers, record, type Secrets } from "./support/privacy.ts";
import { autoplay, device, playerState } from "./support/room.ts";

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
