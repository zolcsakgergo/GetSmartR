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

const zoo = await loadGame("zoo");
const ctx = { catalog: defaultCatalog, games: { zoo } };

// GETS-174: a round-seeded draw resolves only the cup's zero-pace cut, without changing shared class ranks or points.
it("keeps the zero-pace draw through reload and renamed racers in live and settled rows", () => {
  let state = newHostState("ABC234");
  const run = (event: HostEvent) => {
    state = hostReduce(state, event, ctx).state;
  };
  for (let slot = 1; slot <= 6; slot++) {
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
  }
  run({ type: "admitAll", now: 1 });
  run({ type: "setStandings", standings: "placement" });
  run({
    type: "start",
    seed: "class-race",
    now: 2,
    config: {
      gameId: "zoo",
      mode: "same-questions",
      skills: ["add.within10"],
      durationMs: 300_000,
      cup: { in: ["p1", "p2", "p3", "p4", "p5", "p6"], path: [] },
      settings: { course: 56, places: 3 },
    },
  });
  const go = 2 + COUNTDOWN_MS;
  run({ type: "tick", now: go });
  const expected = ["p6", "p5", "p3", "p4", "p1", "p2"];
  expect(currentBoard(state, ctx).map((row) => row.id)).toEqual(expected);
  expect(currentBoard(state, ctx).map((row) => row.rank)).toEqual([1, 1, 1, 1, 1, 1]);
  state = restoreHost(snapshotHost(state), ctx, go + 1000);
  state = {
    ...state,
    players: Object.fromEntries(
      Object.entries(state.players).map(([id, player], i) => [
        id,
        { ...player, nickname: `Racer ${6 - i}` },
      ]),
    ),
  };
  expect(currentBoard(state, ctx).map((row) => row.id)).toEqual(expected);
  run({ type: "tick", now: go + 300_000 });
  expect(state.lastResults?.results.map((row) => row.id)).toEqual(expected);
  expect(state.lastResults?.results.map((row) => [row.rank, row.placement, row.total])).toEqual(
    Array(6).fill([1, 6, 6]),
  );
  const restored = restoreHost(snapshotHost(state), ctx, go + 301_000);
  expect(restored.lastResults?.results.map((row) => row.id)).toEqual(expected);
});

// GETS-174: a final with no movement still awards the cup by the round's draw, not by names.
it("draws the winner of an all-zero final while keeping the shared class rank", () => {
  let state = newHostState("ABC234");
  const run = (event: HostEvent) => {
    state = hostReduce(state, event, ctx).state;
  };
  for (let slot = 1; slot <= 2; slot++) {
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
  }
  run({ type: "admitAll", now: 1 });
  run({
    type: "start",
    seed: "final",
    now: 2,
    config: {
      gameId: "zoo",
      mode: "same-questions",
      skills: ["add.within10"],
      durationMs: 300_000,
      cup: { in: ["p1", "p2"], path: [] },
      settings: { course: 56, places: 1 },
    },
  });
  run({ type: "tick", now: 2 + COUNTDOWN_MS });
  run({ type: "tick", now: 2 + COUNTDOWN_MS + 300_000 });
  expect(state.lastResults?.results.map((row) => [row.id, row.rank])).toEqual([
    ["p2", 1],
    ["p1", 1],
  ]);
});
