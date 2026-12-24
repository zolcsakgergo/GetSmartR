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
} from "../src/index.ts";
import { solve } from "./zoo-cards.ts";

/**
 * Source: the approved Octo Juggle plan. Up to six balls each carry a sum with a different answer and sink in 25 s
 * (slow 32, fast 18), quicker as throws add up, never under 60% of that. Typing any ball's answer throws it back up
 * with a new sum and pays 1 point per ball in the air. Start with 3 balls; every third throw adds one. A landed ball
 * is carried off by a crab; the last one is replaced. A wrong answer is ink for 1.5 s and the lowest ball shows its
 * answer, which then saves it for no points. The host judges and times everything, each child's sums at their own
 * level, for a class of 2 to 40.
 */

const juggle = await loadGame("juggle");
type Ball = { id: number; lane: number; h: number; text: string; solution?: number };
type View = {
  at: number;
  sink: number;
  ink: number;
  balls: Ball[];
  score: number;
  best: number;
  taken: number;
  move: { text: string; solution: number; value: number; ok: boolean; got: number } | null;
  gone: { id: number; text: string; solution: number }[];
};

function child({
  seed = "reef",
  sink = "medium",
  level = 0,
  skills = ["add.within20.nocarry"],
} = {}) {
  let state = juggle.init({
    seats: [
      {
        id: "p1",
        levels: Object.fromEntries(skills.map((s) => [s, level])),
        learner: newLearner(),
      },
    ],
    seed,
    catalog: defaultCatalog,
    skills,
    mode: "own-level",
    levels: {},
    settings: { sink },
  });
  const view = () => juggle.view(state, "p1") as unknown as View;
  const send = (value: number, at: number) => {
    const move = juggle.stamp?.(state, { value }, [], at) as Record<string, unknown>;
    const next = juggle.act(state, "p1", move, 1000);
    const taken = next !== state;
    state = next;
    return taken;
  };
  const sum = (b: Ball) => solve(b.text) as number;
  const lowest = () => view().balls.reduce((a, b) => (b.h < a.h ? b : a));
  return {
    view,
    send,
    sum,
    lowest,
    /** Throws the lowest ball, which is the one a careful child answers. */
    answer: (at: number) => send(sum(lowest()), at),
    /** A number no ball in the air makes. */
    miss: (at: number) => send(999, at),
    tick: (at: number) => {
      state = juggle.tick?.(state, at) ?? state;
      return view();
    },
    state: () => state,
  };
}

/** When the first ball of a fresh game is carried off, watched in 10 ms steps. */
function firstLanding(kid: ReturnType<typeof child>, from = 0) {
  for (let at = from; at < from + 60_000; at += 10) if (kid.tick(at).taken > 0) return at;
  throw new Error("Nothing landed");
}

it("starts with 3 balls, each with a different answer", () => {
  for (let i = 0; i < 50; i++) {
    const kid = child({ seed: `three-${i}`, skills: ["add.within10"] });
    expect(kid.view().balls).toHaveLength(3);
    expect(new Set(kid.view().balls.map(kid.sum)).size).toBe(3);
  }
});

it("pays 1 point for each ball in the air, gives the thrown ball a new sum and adds a ball every third throw", () => {
  const kid = child();
  const scores: number[] = [];
  const counts: number[] = [];
  for (let i = 1; i <= 14; i++) {
    const thrown = kid.lowest();
    expect(kid.answer(i * 100)).toBe(true);
    const after = kid.view().balls.find((b) => b.id === thrown.id) as Ball;
    expect(after.h).toBe(1);
    expect(after.text).not.toBe(thrown.text);
    scores.push(kid.view().score);
    counts.push(kid.view().balls.length);
  }
  // 3 points a throw with 3 balls, 4 with 4, 5 with 5, then 6 for ever.
  expect(scores).toEqual([3, 6, 9, 13, 17, 21, 26, 31, 36, 42, 48, 54, 60, 66]);
  expect(counts).toEqual([3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 6, 6, 6, 6]);
  expect(juggle.result(kid.state(), "p1")).toMatchObject({ score: 66, unit: "points", right: 14 });
});

it("keeps every ball's answer different through a long game, even where a level has only five", () => {
  const kid = child({ skills: ["add.within10"] });
  for (let i = 1; i <= 120; i++) {
    kid.answer(i * 100);
    const balls = kid.view().balls;
    expect(new Set(balls.map(kid.sum)).size).toBe(balls.length);
  }
});

it("never brings the sum just answered straight back, on the thrown ball or on the one a third throw adds", () => {
  for (let i = 0; i < 300; i++) {
    const kid = child({ seed: `again-${i}`, skills: ["add.within10"] });
    for (let n = 1; n <= 9; n++) {
      const { text } = kid.lowest();
      kid.answer(n * 100);
      expect(kid.view().balls.map((b) => b.text)).not.toContain(text);
    }
  }
});

it.each([
  ["slow", 32_000],
  ["medium", 25_000],
  ["fast", 18_000],
])("sinks a ball from the top in the %s time, quicker as throws add up", (sink, full) => {
  const kid = child({ sink });
  expect(kid.view().sink).toBe(full);
  // The first ball starts just under the top.
  const landed = firstLanding(child({ sink }));
  expect(landed).toBeGreaterThanOrEqual(0.55 * full);
  expect(landed).toBeLessThanOrEqual(0.55 * full + 10);
  for (let i = 1; i <= 10; i++) kid.answer(i * 10);
  expect(kid.view().sink).toBe(full * 0.92);
  for (let i = 11; i <= 80; i++) kid.answer(i * 10);
  expect(kid.view().sink).toBe(full * 0.6);
});

it("lets the crab carry off a landed ball and replaces only the last one", () => {
  const kid = child();
  const first = kid.lowest();
  const at = firstLanding(kid);
  expect(kid.view().balls).toHaveLength(2);
  expect(kid.view().gone).toEqual([
    { id: first.id, lane: first.lane, text: first.text, solution: kid.sum(first) },
  ]);
  firstLanding(kid, at);
  // The other two land in turn; the air is never empty.
  const after = kid.tick(at + 25_000);
  expect(after.taken).toBe(3);
  expect(after.balls).toHaveLength(1);
  expect(kid.tick(at + 100_000).balls).toHaveLength(1);
  expect(kid.view().score).toBe(0);
});

it("inks a wrong answer for 1.5 s and lets the lowest ball show its answer, which saves it for no points", () => {
  const kid = child();
  const low = kid.lowest();
  const right = kid.sum(low);
  expect(kid.view().balls.some((b) => b.solution !== undefined)).toBe(false);
  expect(kid.miss(1000)).toBe(true);
  expect(kid.view()).toMatchObject({ ink: 2500, score: 0 });
  expect(kid.view().move).toMatchObject({ ok: false, value: 999, text: low.text, solution: right });
  // Only that ball's answer is sent.
  expect(kid.view().balls.filter((b) => b.solution !== undefined)).toMatchObject([
    { id: low.id, solution: right },
  ]);
  expect(kid.send(right, 2490)).toBe(false);
  expect(kid.send(right, 2500)).toBe(true);
  expect(kid.view().score).toBe(0);
  expect(kid.view().move).toMatchObject({ ok: true, got: 0 });
  expect(kid.view().balls.find((b) => b.id === low.id)).toMatchObject({ h: 1 });
  // The next ball pays again.
  kid.answer(3000);
  expect(kid.view().score).toBe(3);
});

it("gives no ink for an answer that arrives just after its ball landed", () => {
  const kid = child({ seed: "late" });
  const answer = kid.sum(kid.lowest());
  const landed = firstLanding(child({ seed: "late" }));
  expect(kid.send(answer, landed + 500)).toBe(false);
  expect(kid.tick(landed + 500)).toMatchObject({ ink: 0, taken: 1, score: 0 });
  // A second later it is a wrong answer like any other.
  expect(kid.send(answer, landed + 1500)).toBe(true);
  expect(kid.view().ink).toBe(landed + 3000);
});

it("changes nothing between landings, so the host has nothing to send", () => {
  const kid = child();
  const before = kid.state();
  kid.tick(5000);
  expect(kid.state()).toBe(before);
});

it("asks sums at the child's own level", () => {
  const sums = (level: number) => {
    const kid = child({ level });
    return Array.from({ length: 40 }, (_, i) => {
      const s = kid.sum(kid.lowest());
      kid.answer(100 + i);
      return s;
    });
  };
  // add.within20.nocarry stops at 15 on its first level and at 20 on its second.
  expect(Math.max(...sums(0))).toBeLessThanOrEqual(15);
  expect(Math.max(...sums(1))).toBeGreaterThan(15);
});

it("runs a class of 40, the host keeping each child's balls and points through a reload", () => {
  const ctx = { catalog: defaultCatalog, games: { juggle } };
  let s = newHostState("ABC234");
  const sends: { to: unknown }[] = [];
  const run = (e: HostEvent) => {
    const step = hostReduce(s, e, ctx);
    s = step.state;
    for (const f of step.effects) if (f.type === "send" && f.msg.type === "view") sends.push(f);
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
    seed: "class-reef",
    now: 2,
    config: {
      gameId: "juggle",
      mode: "own-level",
      skills: ["add.within20.nocarry"],
      durationMs: 120_000,
    },
  });
  const start = 2 + COUNTDOWN_MS;
  const table = (slot: number) => {
    const t = s.round?.hosted?.tables.find((t) => t.seats.includes(`p${slot}`));
    if (!t) throw Error("Missing seat");
    return t;
  };
  const view = (slot: number) => juggle.view(table(slot).state, `p${slot}`) as unknown as View;
  const seqs: Record<number, number> = {};
  /** The test's own count of each child's points, from the balls in the air as it answers. */
  const points: number[] = Array.from({ length: 41 }, () => 0);
  for (let at = 0; at < 120_000; at += 250) {
    run({ type: "tick", now: start + at });
    for (let slot = 1; slot <= 40; slot++) {
      // Child n answers every 1 to 8 s, so the slow ones lose balls; one child never answers.
      if (slot === 40 || at === 0 || at % (1000 * (1 + (slot % 8))) !== 0) continue;
      const v = view(slot);
      const low = v.balls.reduce((a, b) => (b.h < a.h ? b : a));
      seqs[slot] = (seqs[slot] ?? 0) + 1;
      // A correct answer pays the balls in the air, nothing for one whose answer the ink showed, and is not taken while
      // the ink is up.
      const wrong = (at / 250 + slot) % 9 === 0;
      run({
        type: "action",
        slot,
        now: start + at,
        msg: {
          type: "action",
          seq: seqs[slot] as number,
          roundId: 1,
          tableId: table(slot).id,
          action: { value: wrong ? 999 : (solve(low.text) as number) },
        },
      });
      if (!wrong && at >= v.ink && low.solution === undefined)
        points[slot] = (points[slot] as number) + v.balls.length;
      const now = view(slot);
      expect(now.balls.length).toBeGreaterThan(0);
      expect(now.balls.length).toBeLessThanOrEqual(6);
    }
    if (at === 60_000) {
      const rebuilt = restoreHost(snapshotHost(s), ctx, start + at);
      expect(currentBoard(rebuilt, ctx)).toEqual(currentBoard(s, ctx));
      const later = hostReduce(rebuilt, { type: "tick", now: start + at }, ctx).state;
      for (const t of later.round?.hosted?.tables ?? [])
        expect(juggle.view(t.state, t.seats[0] as string)).toEqual(
          view(Number(t.seats[0]?.slice(1))),
        );
    }
  }
  // The child who never answered lost two balls and keeps the replacement of the third.
  expect(view(40).balls).toHaveLength(1);
  expect(view(40).taken).toBeGreaterThan(3);
  // The host's messages stay far under the relay's 100 a second: moves and landings, never the sinking itself.
  expect(sends.length / 120).toBeLessThan(40);
  run({ type: "tick", now: start + 122_000 });
  const rows = s.lastResults?.results ?? [];
  expect(rows).toHaveLength(40);
  for (let slot = 1; slot <= 40; slot++)
    expect(rows.find((r) => r.id === `p${slot}`)?.score).toBe(points[slot] as number);
  expect(Math.max(...points)).toBeGreaterThan(50);
});
