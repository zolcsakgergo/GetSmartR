import { expect, test } from "@playwright/test";
import { nextAction } from "../packages/rooms/test/arena-support.ts";
import { type Device, device, hostState, playerState, playTable } from "./support/room.ts";

test("five kids play Maths Tricks at two tables over the real relay, each seeing only their own hand", async ({
  browser,
}) => {
  const host = await device(browser, "/");
  const { code } = await host.page.evaluate(() => window.gsrRooms.host());
  const kids: Device[] = [];
  for (let i = 0; i < 5; i++) {
    const k = await device(browser, "/");
    await k.page.evaluate((c) => window.gsrRooms.join({ code: c }), code);
    kids.push(k);
  }
  await expect.poll(async () => Object.keys((await hostState(host))?.players ?? {}).length).toBe(5);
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

  const tables = (await hostState(host))?.round?.hosted?.tables as {
    id: string;
    seats: string[];
    state: { players: Record<string, { hand: { answer: unknown }[] }> };
  }[];
  expect(tables.map((t) => t.seats.length).sort()).toEqual([2, 3]);
  const mine = await playerState(kids[0] as never);
  const theirs = tables.flatMap((t) => t.seats).filter((id) => id !== mine?.id);
  const myView = JSON.stringify(mine?.round?.hosted?.view);
  for (const id of theirs) {
    const hand = tables.map((t) => t.state.players[id]?.hand).find(Boolean) ?? [];
    for (const card of hand) expect(myView).not.toContain(JSON.stringify(card));
  }
  expect(myView).not.toContain('"answer"');

  await playTable(host, kids, "tricks", nextAction, async () =>
    (await Promise.all(kids.map(playerState))).every((s) => s?.phase === "results"),
  );
  const rows = (await playerState(kids[0] as never))?.results?.results ?? [];
  expect(rows).toHaveLength(5);
  expect(rows.every((r) => r.unit === "cards")).toBe(true);
  expect(new Set(rows.map((r) => r.tableId)).size).toBe(2);
  await host.page.evaluate(() => window.gsrRooms.endRoom());
  for (const d of [host, ...kids]) await d.context.close();
});
