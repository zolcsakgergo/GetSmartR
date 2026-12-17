import { expect, test } from "@playwright/test";
import type { RoundConfig, RoundEndMsg } from "../packages/rooms/src/index.ts";
import { autoplay, device, hostState, playerState, stopAutoplay } from "./support/room.ts";

const publicResult = (result: RoundEndMsg | null | undefined) =>
  result && {
    ...result,
    results: result.results.map(({ levels: _levels, ...row }) => row),
  };

const sprint = (mode: RoundConfig["mode"], durationMs = 4000): RoundConfig => ({
  gameId: "sprint",
  skills: ["add.within10", "sub.within10"],
  mode,
  durationMs,
});

test("a teacher opens a room, kids join by link and by code, two rounds run, the host reloads and the room closes", async ({
  browser,
}) => {
  const host = await device(browser);
  const { code, link } = await host.page.evaluate(() => window.gsrRooms.host());
  expect(code).toMatch(/^[A-HJ-KM-NP-RT-TW-Z2-9]{6}$/);
  expect(new URL(link).hash).toMatch(/^#\/join\/[A-Z0-9]{6}\/[A-Za-z0-9_-]{43}$/);

  const ana = await device(browser, link);
  await ana.page.evaluate(() => window.gsrRooms.joinFromFragment());
  const ben = await device(browser, link);
  await ben.page.evaluate(() => window.gsrRooms.joinFromFragment());
  const cy = await device(browser);
  await cy.page.evaluate((c) => window.gsrRooms.join({ code: c.toLowerCase() }), code);
  const kids = [ana, ben, cy];

  await expect.poll(async () => Object.keys((await hostState(host))?.players ?? {}).length).toBe(3);
  // Nobody is let in until the host says so.
  for (const k of kids)
    await expect.poll(async () => (await playerState(k))?.phase).toBe("waiting");
  for (const k of kids) expect((await playerState(k))?.lobby).toEqual([]);
  await host.page.evaluate(() => window.gsrRooms.admitAll());
  for (const k of kids) await expect.poll(async () => (await playerState(k))?.phase).toBe("lobby");
  await expect.poll(async () => (await playerState(cy))?.lobby.length).toBe(3);
  const names = (await playerState(cy))?.lobby.map((p: { nickname: string }) => p.nickname) ?? [];
  expect(new Set(names).size).toBe(3);
  for (const n of names) expect(n).toMatch(/^[\p{L}]+ [\p{L}]+( \d)?$/u);

  // Round 1: each kid at their own level. Cy answers wrong every time.
  await host.page.evaluate((cfg) => window.gsrRooms.startRound(cfg, 1000), sprint("own-level"));
  await autoplay(ana);
  await autoplay(ben);
  await autoplay(cy, false);
  for (const k of kids)
    await expect
      .poll(async () => (await playerState(k))?.phase, { timeout: 15_000 })
      .toBe("results");
  const results = await Promise.all(kids.map(async (k) => (await playerState(k))?.results));
  expect(publicResult(results[1])).toEqual(publicResult(results[0]));
  expect(publicResult(results[2])).toEqual(publicResult(results[0]));
  expect(publicResult((await hostState(host))?.lastResults)).toEqual(publicResult(results[0]));
  for (let i = 0; i < kids.length; i++) {
    const id = (await playerState(kids[i] as typeof ana))?.id;
    for (const row of results[i]?.results ?? []) {
      if (row.id === id) expect(row.levels).toBeDefined();
      else expect(row.levels).toBeUndefined();
    }
  }
  const rows = results[0]?.results ?? [];
  expect(rows).toHaveLength(3);
  expect(rows.at(-1)?.score).toBe(0);
  expect(rows[0]?.score).toBeGreaterThan(0);
  expect(rows[0]?.rank).toBe(1);

  // Every kid saw the same successive boards, and they changed as answers came in.
  const roundOne = await Promise.all(
    kids.map(async (k) =>
      (await k.page.evaluate(() => window.gsrRooms.seen().boards))
        .filter((b) => b.roundId === 1)
        .map((b) => JSON.stringify(b.rows)),
    ),
  );
  expect(new Set(roundOne[0]).size).toBeGreaterThan(1);
  expect(roundOne[1]).toEqual(roundOne[0]);
  expect(roundOne[2]).toEqual(roundOne[0]);

  // The board reached kids at most once a second.
  const seen = await ana.page.evaluate(() => window.gsrRooms.seen());
  expect(seen.boardTimes.length).toBeGreaterThan(0);
  for (let i = 1; i < seen.boardTimes.length; i++) {
    expect(
      (seen.boardTimes[i] as number) - (seen.boardTimes[i - 1] as number),
    ).toBeGreaterThanOrEqual(900);
  }

  // Round 2: same questions for everyone. Reload the host in the middle of it.
  await host.page.evaluate(() => window.gsrRooms.backToLobby());
  for (const k of kids) await expect.poll(async () => (await playerState(k))?.phase).toBe("lobby");
  await host.page.evaluate(
    (cfg) => window.gsrRooms.startRound(cfg, 1000),
    sprint("same-questions", 16_000),
  );
  await autoplay(ana);
  await autoplay(ben);
  await autoplay(cy);
  await expect.poll(async () => (await playerState(ana))?.round?.started).toBe(true);
  const anaId = (await playerState(ana))?.id as string;
  const hostScoreOf = async (h: typeof host) =>
    (await hostState(h))?.round?.games?.[anaId]?.score ?? -1;
  // Ana stops answering across the reload, so the score after it can only grow from answers given after it.
  await expect.poll(() => hostScoreOf(host)).toBeGreaterThan(0);
  await stopAutoplay(ana);
  await ana.page.waitForTimeout(1500);
  const sentBefore = (await playerState(ana))?.round?.sent?.length ?? 0;
  await host.page.reload();
  await host.page.waitForFunction(() => "gsrRooms" in window);
  const resumed = await host.page.evaluate(() => window.gsrRooms.resume());
  expect(resumed?.code).toBe(code);
  await expect
    .poll(async () => (await hostState(host))?.round?.log?.[anaId]?.length ?? 0, {
      timeout: 20_000,
    })
    .toBe(sentBefore);
  const restored = await hostScoreOf(host);
  expect(restored).toBeGreaterThan(0);
  await autoplay(ana);
  await expect.poll(() => hostScoreOf(host), { timeout: 20_000 }).toBeGreaterThan(restored);
  for (const k of kids)
    await expect
      .poll(async () => (await playerState(k))?.phase, { timeout: 20_000 })
      .toBe("results");
  const second = await Promise.all(kids.map(async (k) => (await playerState(k))?.results));
  expect(publicResult(second[1])).toEqual(publicResult(second[0]));
  expect(publicResult(second[2])).toEqual(publicResult(second[0]));
  expect(second[0]?.results.every((r: { score: number }) => r.score > 0)).toBe(true);
  // Points carried over from round 1 and the reload lost nobody.
  expect(second[0]?.results.some((r: { total: number; score: number }) => r.total > r.score)).toBe(
    true,
  );

  // Everyone saw the same questions in the same order.
  const [qa, qb] = await Promise.all(
    [ana, ben].map((k) => k.page.evaluate(() => window.gsrRooms.seen().questions)),
  );
  const n = Math.min(qa?.length ?? 0, qb?.length ?? 0);
  expect(n).toBeGreaterThan(3);
  expect((qa as string[]).slice(0, n)).toEqual((qb as string[]).slice(0, n));

  // Closing the room tells every kid, and nothing stays behind in the relay.
  await host.page.evaluate(() => window.gsrRooms.endRoom());
  for (const k of kids) {
    await expect.poll(async () => (await playerState(k))?.phase).toBe("ended");
    expect((await playerState(k))?.endedReason).toBe("host-ended");
  }
  const late = await device(browser);
  const refused = await late.page.evaluate(
    (c) =>
      window.gsrRooms.join({ code: c }).then(
        () => "joined",
        () => "refused",
      ),
    code,
  );
  expect(refused).toBe("refused");
  for (const d of [host, ...kids, late]) await d.context.close();
});

test("a host who is away longer than the grace period finds the room closed, and the kids are told", async ({
  browser,
}) => {
  const host = await device(browser);
  const { code, roomKey } = await host.page.evaluate(async () => {
    const r = await window.gsrRooms.host();
    return { code: r.code, roomKey: new URL(r.link).hash.split("/")[3] as string };
  });
  const kid = await device(browser);
  await kid.page.evaluate((a) => window.gsrRooms.join(a), { code, roomKey });
  await expect.poll(async () => Object.keys((await hostState(host))?.players ?? {}).length).toBe(1);
  await host.page.evaluate(() => window.gsrRooms.admitAll());
  await expect.poll(async () => (await playerState(kid))?.phase).toBe("lobby");

  // Leave the page (tab storage stays) for longer than the relay's grace period, which the test relay sets to 4 s.
  await host.page.goto("about:blank");
  await expect.poll(async () => (await playerState(kid))?.hostAway).toBe(true);
  await kid.page.waitForTimeout(5000);
  await expect.poll(async () => (await playerState(kid))?.phase).toBe("ended");
  expect((await playerState(kid))?.endedReason).toBe("host-gone");

  await host.page.goto("/");
  await host.page.waitForFunction(() => "gsrRooms" in window);
  expect(await host.page.evaluate(() => window.gsrRooms.resume())).toBeNull();
  await host.context.close();
  await kid.context.close();
});

test("kids can reroll a generated name in either language, and a typed name or a wrong key never gets in", async ({
  browser,
}) => {
  const host = await device(browser);
  const { code, link } = await host.page.evaluate(() => window.gsrRooms.host());

  const hu = await device(browser);
  const huName = await hu.page.evaluate((c) => {
    const identity = window.gsrRooms.roll("hu");
    return window.gsrRooms.join({ code: c, locale: "hu", identity }).then(() => identity.nickname);
  }, code);
  const en = await device(browser);
  const enName = await en.page.evaluate((c) => {
    const identity = window.gsrRooms.roll("en");
    return window.gsrRooms.join({ code: c, locale: "en", identity }).then(() => identity.nickname);
  }, code);
  await expect.poll(async () => Object.keys((await hostState(host))?.players ?? {}).length).toBe(2);
  await host.page.evaluate(() => window.gsrRooms.admitAll());
  await expect.poll(async () => (await playerState(en))?.lobby.length).toBe(2);
  const listed = (await playerState(en))?.lobby.map((p: { nickname: string }) => p.nickname);
  expect(listed).toEqual(expect.arrayContaining([huName, enName]));
  expect(huName).not.toBe(enName);

  // A name somebody typed is refused; the room never lists it.
  const typed = await device(browser);
  const typedPhase = await typed.page.evaluate(
    (c) =>
      window.gsrRooms
        .join({ code: c, identity: { nickname: "Kovács Béla", avatar: "🦊" } })
        .then(() => new Promise((r) => setTimeout(r, 1500)))
        .then(() => window.gsrRooms.playerState()?.phase),
    code,
  );
  expect(typedPhase).toBe("ended");

  // A link with the wrong key opens nothing: the host never sees a knock from it, whatever it admits.
  const wrongKey = link.replace(/\/[^/]+$/, "/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
  const intruder = await device(browser, wrongKey);
  await intruder.page.evaluate(() => window.gsrRooms.joinFromFragment().catch(() => null));
  await intruder.page.waitForTimeout(1500);
  await host.page.evaluate(() => window.gsrRooms.admitAll());
  await intruder.page.waitForTimeout(500);
  expect(Object.keys((await hostState(host))?.players ?? {})).toHaveLength(2);
  expect((await playerState(intruder))?.phase).not.toBe("lobby");

  // An unknown room code is refused outright.
  const nowhere = await device(browser);
  const refused = await nowhere.page.evaluate(() =>
    window.gsrRooms.join({ code: "ZZZZZZ" }).then(
      () => "joined",
      () => "refused",
    ),
  );
  expect(refused).toBe("refused");
  for (const d of [host, hu, en, typed, intruder, nowhere]) await d.context.close();
});
