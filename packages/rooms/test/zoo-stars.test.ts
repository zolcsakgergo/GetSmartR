import { defaultCatalog, newLearner } from "@getsmartr/core";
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
  zooStarGoal,
} from "../src/index.ts";
import { solve } from "./zoo-cards.ts";

// Source: the approved class-stars plan: a harder answer and each of Fireflies' next three right answers add a star.
const zoo = await loadGame("zoo");

function child(legacy?: number) {
  let state = zoo.init({
    seats: [{ id: "p1", levels: {}, learner: newLearner() }],
    seed: "class-stars",
    catalog: defaultCatalog,
    skills: ["add.within10"],
    mode: "own-level",
    levels: {},
    settings: { course: 56 },
    ...(legacy === undefined ? {} : { legacy }),
  });
  const view = () =>
    zoo.view(state, "p1") as {
      index: number;
      prompt: string;
      offerMs: number;
      paces: number;
      pair?: string[];
      stars?: number;
      fireflies?: number;
    };
  const send = (action: Record<string, unknown>, elapsed: number) => {
    state = zoo.act(state, "p1", { index: view().index, ...action }, elapsed);
  };
  const answer = (right = true) => {
    const v = view();
    send({ value: right ? solve(v.prompt) : -1 }, (v.index ? 3000 : 0) + v.offerMs + 9000);
  };
  return { view, send, answer };
}

it("rounds the per-child goal for either race length, including solo", () => {
  expect([
    zooStarGoal(24, 1),
    zooStarGoal(56, 1),
    zooStarGoal(24, 10),
    zooStarGoal(24, 11),
    zooStarGoal(24, 12),
    zooStarGoal(24, 40),
    zooStarGoal(56, 40),
  ]).toEqual([1, 2, 6, 6, 7, 24, 60]);
});

it("awards one star for a solved harder sum and three more on later right answers", () => {
  const c = child();
  // Pass the first two crates to reach Fireflies in the fixed rotation.
  for (let crate = 0; crate < 2; crate++) {
    for (let i = 0; i < 3; i++) c.answer();
    c.send({ boost: 0 }, 1000);
  }
  for (let i = 0; i < 3; i++) c.answer();
  expect(c.view().pair).toContain("fireflies");
  c.send({ boost: (c.view().pair?.indexOf("fireflies") ?? -1) + 1 }, 1000);
  c.answer();
  expect(c.view()).toMatchObject({ stars: 1, fireflies: 3 });
  c.answer(false);
  expect(c.view()).toMatchObject({ stars: 1, fireflies: 3 });
  c.answer();
  c.answer();
  c.answer();
  expect(c.view()).toMatchObject({ stars: 4, fireflies: 0 });
});

it("does not light a star when a harder sum is wrong", () => {
  const c = child();
  for (let i = 0; i < 3; i++) c.answer();
  c.send({ boost: 1 }, 1000);
  c.answer(false);
  expect(c.view()).toMatchObject({ stars: 0, fireflies: 0 });
});

it("gives Fireflies no effect on a child's paces", () => {
  const fireflies = child();
  const leaf = child();
  for (const c of [fireflies, leaf]) {
    for (let crate = 0; crate < 2; crate++) {
      for (let i = 0; i < 3; i++) c.answer();
      c.send({ boost: 0 }, 1000);
    }
    for (let i = 0; i < 3; i++) c.answer();
    const pick = c === fireflies ? "fireflies" : "leaf";
    c.send({ boost: (c.view().pair?.indexOf(pick) ?? -1) + 1 }, 1000);
    for (let i = 0; i < 4; i++) c.answer();
  }
  expect(fireflies.view().paces).toBe(leaf.view().paces);
  expect(fireflies.view().stars).toBe(4);
  expect(leaf.view().stars).toBe(1);
});

it("keeps the previous crate rotation when replaying a version 7 race", () => {
  const c = child(7);
  for (let crate = 0; crate < 2; crate++) {
    for (let i = 0; i < 3; i++) c.answer();
    c.send({ boost: 0 }, 1000);
  }
  for (let i = 0; i < 3; i++) c.answer();
  expect(c.view().pair).not.toContain("fireflies");
  expect(c.view().stars).toBeUndefined();
});

it("rebuilds the shared count after a teacher reload and retains a departed child's stars", () => {
  const ctx = { catalog: defaultCatalog, games: { zoo } };
  let state = newHostState("ABC234");
  const run = (event: HostEvent) => {
    const result = hostReduce(state, event, ctx);
    state = result.state;
    return result.effects;
  };
  for (let slot = 1; slot <= 2; slot++)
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
    seed: "class-stars",
    now: 2,
    config: {
      gameId: "zoo",
      mode: "own-level",
      skills: ["add.within10"],
      durationMs: 300000,
      settings: { course: 56, places: 1 },
      cup: { in: ["p1", "p2"], path: [] },
    },
  });
  const start = 2 + COUNTDOWN_MS;
  run({ type: "tick", now: start });
  let seq = 0;
  const move = (action: Record<string, unknown>, at: number) => {
    const table = state.round?.hosted?.tables[0];
    if (!table) throw Error("Missing seat");
    run({
      type: "action",
      slot: 1,
      now: start + at,
      msg: { type: "action", seq: ++seq, roundId: 1, tableId: table.id, action },
    });
  };
  const answer = (at: number) => {
    const table = state.round?.hosted?.tables[0];
    if (!table) throw Error("Missing seat");
    const v = zoo.view(table.state, "p1");
    move({ index: v.index, value: solve(String(v.prompt)) }, at);
  };
  answer(1000);
  answer(5000);
  answer(9000);
  move({ index: 3, boost: 1 }, 10000);
  answer(13000);
  expect(currentBoard(state, ctx)[0]?.streak).toBe(1);
  const rebuilt = restoreHost(snapshotHost(state), ctx, start + 14000);
  expect(currentBoard(rebuilt, ctx).map((r) => r.streak)).toEqual([1, 2]);
  run({
    type: "knock",
    slot: 3,
    now: start + 14500,
    hello: {
      type: "hello",
      protocol: PROTOCOL_VERSION,
      avatar: "🐼",
      nickname: "Swift Panda",
      token: "seat-3",
      levels: {},
    },
  });
  const effects = run({ type: "admit", id: "p3", now: start + 14600 });
  const board = effects.find((e) => e.type === "send" && e.to === 3 && e.msg.type === "board");
  if (!board || board.type !== "send" || board.msg.type !== "board") throw Error("Missing board");
  expect(board.msg.rows.slice(0, 2).map((r) => r.streak)).toEqual([1, 3]);
  run({ type: "decline", id: "p1", now: start + 15000 });
  expect(currentBoard(state, ctx).map((r) => r.streak)).toEqual([1, 3]);
  const oneLeft = hostReduce(state, { type: "decline", id: "p3", now: start + 15001 }, ctx).state;
  const oneResult = hostReduce(oneLeft, { type: "tick", now: start + 300000 }, ctx).state;
  expect(oneResult.lastResults?.results.map((r) => [r.bestStreak, r.fastestRightMs])).toEqual([
    [1, 3],
  ]);
  run({ type: "tick", now: start + 300000 });
  expect(state.lastResults?.results.map((r) => [r.bestStreak, r.fastestRightMs])).toEqual([
    [1, 3],
    [0, null],
  ]);
  const restored = restoreHost(snapshotHost(state), ctx, start + 300001);
  expect(restored.lastResults?.results.map((r) => [r.bestStreak, r.fastestRightMs])).toEqual([
    [1, 3],
    [0, null],
  ]);
  run({
    type: "start",
    seed: "next-round",
    now: start + 310000,
    config: {
      gameId: "zoo",
      mode: "own-level",
      skills: ["add.within10"],
      durationMs: 300000,
      settings: { course: 56, places: 1, starBase: 1, starSeats: 3 },
      cup: { in: ["p2", "p3"], path: [2] },
    },
  });
  expect(currentBoard(state, ctx).map((r) => r.streak)).toEqual([1, 3]);
});
