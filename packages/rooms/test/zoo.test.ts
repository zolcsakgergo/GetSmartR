import { defaultCatalog } from "@getsmartr/core";
import { expect, it } from "vitest";
import {
  COUNTDOWN_MS,
  currentBoard,
  type HostEvent,
  hostReduce,
  loadGame,
  newHostState,
  PROTOCOL_VERSION,
  restoreHost,
  snapshotHost,
} from "../src/index.ts";

// The classroom plan ranks a full class by host finish time, then distance, without revealing misses.
it("restores a 40-seat race, refuses stale moves and ranks equal finishes and distances", async () => {
  const ctx = { catalog: defaultCatalog, games: { zoo: await loadGame("zoo") } };
  let s = newHostState("ABC234");
  const run = (e: HostEvent) => {
    s = hostReduce(s, e, ctx).state;
  };
  for (let slot = 1; slot <= 40; slot++)
    run({
      type: "knock",
      slot,
      now: 0,
      hello: {
        type: "hello",
        protocol: PROTOCOL_VERSION,
        avatar: "🐼",
        nickname: "Swift Panda",
        token: `seat-${slot}`,
        levels: {},
      },
    });
  run({ type: "admitAll", now: 1 });
  run({
    type: "start",
    seed: "class-race",
    now: 2,
    config: { gameId: "zoo", mode: "same-questions", skills: ["add.within10"], durationMs: 180000 },
  });
  const start = 2 + COUNTDOWN_MS;
  run({ type: "tick", now: start });
  const action = (slot: number, index: number, seq: number, now: number, submitted?: number) => {
    const t = s.round?.hosted?.tables.find((t) => t.seats.includes(`p${slot}`));
    if (!t) throw Error("Missing seat");
    const v = ctx.games.zoo.view(t.state, `p${slot}`);
    const [a, b] = String(v.prompt).split(" + ").map(Number);
    run({
      type: "action",
      slot,
      now,
      msg: {
        type: "action",
        seq,
        roundId: 1,
        tableId: t.id,
        action: { index, value: submitted ?? (a ?? 0) + (b ?? 0) },
      },
    });
  };
  action(1, 0, 1, start + 10);
  action(1, 0, 2, start + 20);
  action(1, 1, 1, start + 30);
  expect(currentBoard(s, ctx).find((r) => r.id === "p1")?.score).toBe(1);
  const snapshot = snapshotHost(s);
  const rebuilt = restoreHost(snapshot, ctx, start + 35);
  expect(currentBoard(rebuilt, ctx)).toEqual(currentBoard(s, ctx));
  for (let i = 0; i < 3; i++) action(5, i, i + 1, start + 40 + i, -1);
  for (let i = 0; i < 10; i++) {
    for (const seat of [1, 2, 3]) {
      if (seat === 1 && i === 0) continue;
      if (i === 3 && seat === 1) {
        const table = s.round?.hosted?.tables.find((t) => t.seats.includes("p1"));
        if (!table) throw Error("Missing matching question");
        const prompt = String(ctx.games.zoo.view(table.state, "p1").prompt);
        const correct = prompt.split(" + ").reduce((n, x) => n + Number(x), 0);
        const before = currentBoard(s, ctx);
        action(5, 3, 4, start + 100 + i * 100, correct);
        expect(currentBoard(s, ctx)).toEqual(before);
      }
      action(seat, i, i + 4, start + 100 + i * 100 + (seat === 3 ? 1 : 0));
    }
  }
  action(4, 0, 1, start + 180000);
  run({ type: "tick", now: start + 180000 });
  const rows = s.lastResults?.results ?? [];
  expect(rows).toHaveLength(40);
  expect(rows.find((r) => r.id === "p1")).toMatchObject({ rank: 1, score: 10 });
  expect(rows.find((r) => r.id === "p2")?.rank).toBe(1);
  expect(rows.find((r) => r.id === "p3")?.rank).toBe(3);
  expect(rows.find((r) => r.id === "p4")).toMatchObject({ rank: 4, score: 0 });
  for (const row of rows) {
    expect(row).not.toHaveProperty("wrong");
    expect(row).not.toHaveProperty("missed");
  }
});
