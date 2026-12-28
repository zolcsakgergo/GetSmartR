// Source: stopping the lower mixed-step levels at zero had to leave a round already running with the same sums. Every sum
// written out here is what the page before that change asked for the same seed.
import { defaultCatalog, questionText, type TugState, tugQuestion } from "@getsmartr/core";
import { expect, it } from "vitest";
import {
  COUNTDOWN_MS,
  type HostContext,
  type HostEvent,
  type HostSnapshot,
  hostReduce,
  loadGame,
  newHostState,
  newPlayerState,
  PROTOCOL_VERSION,
  playerReduce,
  type RoundConfig,
  restoreHost,
  snapshotHost,
} from "../src/index.ts";

const NOW = 100_000;
const SPRINT: RoundConfig = {
  gameId: "sprint",
  skills: ["expr.steps"],
  mode: "same-questions",
  levels: { "expr.steps": 2 },
  durationMs: 60_000,
};

/** What a host's tab holds for a round of two children, as JSON like the tab's own. */
function saved(ctx: HostContext, config: RoundConfig, seed: string): HostSnapshot {
  const hello = (token: string) => ({
    type: "hello" as const,
    protocol: PROTOCOL_VERSION,
    nickname: `Brave ${token}`,
    avatar: "🦦",
    levels: {},
    token,
  });
  const events: HostEvent[] = [
    { type: "knock", slot: 1, hello: hello("Otter"), now: NOW },
    { type: "knock", slot: 2, hello: hello("Panda"), now: NOW },
    { type: "admitAll", now: NOW },
    { type: "start", config, seed, now: NOW },
    { type: "tick", now: NOW + COUNTDOWN_MS },
  ];
  const state = events.reduce((s, e) => hostReduce(s, e, ctx).state, newHostState("ABC234"));
  return JSON.parse(JSON.stringify(snapshotHost(state)));
}

it.each([
  ["an earlier page", undefined, [110, 16]],
  ["this page", 2, [110, 22]],
])("regrades a Sprint saved by %s on the sums its children were asked", (_page, sums, answers) => {
  const ctx = { catalog: defaultCatalog };
  const snap = saved(ctx, SPRINT, "seed-21");
  const round = snap.state.round as NonNullable<HostSnapshot["state"]["round"]>;
  expect(round.config.sums).toBe(2);
  if (!sums) delete round.config.sums;
  // Both begin with ((5 × 22) × 20) ÷ 20. Then came (24 − 27) + 19, where a round begun now asks (27 − 24) + 19.
  round.log.p1 = answers.map((value, index) => ({ index, value, elapsedMs: 3000 }));
  expect(restoreHost(snap, ctx, NOW).round?.games.p1).toMatchObject({ right: 2, wrong: 0 });
});

it("replays a Tug of War saved by an earlier page on the sums its children were asked", async () => {
  const ctx = { catalog: defaultCatalog, games: { tug: await loadGame("tug") } };
  const settings = { play: "teams", teams: 2 };
  const snap = saved(ctx, { ...SPRINT, gameId: "tug", settings }, "seed-39");
  const round = snap.state.round as NonNullable<HostSnapshot["state"]["round"]>;
  delete round.config.sums;
  // (26 − 20) + 8, then ((7 − 11) × 8) ÷ 8 answered 4, the nearest a child without a minus could type.
  const log = [14, 4].map((value) => ({
    seat: "p1",
    action: { kind: "answer", value },
    elapsedMs: 3000,
  }));
  Object.assign(round.hosted?.tables[0] ?? {}, { log });
  const state = restoreHost(snap, ctx, NOW).round?.hosted?.tables[0]?.state as TugState;
  expect([state.right.p1, state.wrong.p1]).toEqual([1, 1]);
  expect(questionText(tugQuestion(state, "p2") as never, "en")).toBe("(26 − 20) + 8 = ?");
});

it.each([
  ["an earlier page", {}, "(7 − 23) + 28 = ?"],
  ["this page", { sums: 2 }, "(23 − 7) + 28 = ?"],
])("asks a child the same sums as a host on %s", (_host, sums, asked) => {
  const ctx = { catalog: defaultCatalog };
  const kid = playerReduce(
    {
      ...newPlayerState({ nickname: "Otter", avatar: "🦦", token: "t", levels: {} }),
      phase: "lobby",
      id: "p1",
    },
    {
      type: "host",
      now: 0,
      msg: {
        type: "roundStart",
        roundId: 1,
        gameId: "sprint",
        skills: ["expr.steps"],
        mode: "same-questions",
        seed: "seed-11",
        startAt: 0,
        durationMs: 60_000,
        levels: { "expr.steps": 2 },
        playerLevels: { p1: {} },
        ...sums,
      },
    },
    ctx,
  ).state;
  const started = playerReduce(kid, { type: "tick", now: 1 }, ctx).state;
  expect(questionText(started.round?.question as never, "en")).toBe(asked);
});
