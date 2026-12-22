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

/**
 * Source: the approved class-race plan and the answers to it: one race for the whole class over 24 paces; a card's
 * own time limit split in thirds for 3, 2 and then 1 paces with no timeout; 3 seconds between cards; a missed sum
 * returns after two other cards; at three unsolved the buggy holds the child until their next right answer, which
 * earns nothing and clears the misses; the host times each child's card separately; misses stay private.
 */

const zoo = await loadGame("zoo");
type View = {
  score: number;
  index: number;
  prompt: string;
  limitMs: number;
  unsolved: number;
  boost: number;
};
/** `add.within10` at its first level gives each card 10 seconds. */
function child(mode: "own-level" | "same-questions" = "own-level", id = "p1") {
  let state = zoo.init({
    seats: [{ id, levels: { "add.within10": 0 }, learner: newLearner() }],
    seed: "class-race",
    catalog: defaultCatalog,
    skills: ["add.within10"],
    mode,
    levels: { "add.within10": 0 },
    settings: {},
  });
  const view = () => zoo.view(state, id) as unknown as View;
  const sum = () =>
    view()
      .prompt.split(" + ")
      .reduce((n, x) => n + Number(x), 0);
  /** `thinking` is the time the card was on screen; the host's figure also holds the pause before it. */
  const answer = (right: boolean, thinking = 1000) => {
    const { index } = view();
    const pause = index ? 3000 : 0;
    state = zoo.act(state, id, { index, value: right ? sum() : -1 }, pause + thinking);
    return view();
  };
  return { view, answer, state: () => state };
}

it("runs 3, 2 or 1 paces by the third of the card's time, and never times a card out", () => {
  const c = child();
  expect(c.view().limitMs).toBe(10_000);
  expect(c.answer(true, 3_000)).toMatchObject({ boost: 3, score: 3 });
  expect(c.answer(true, 4_000)).toMatchObject({ boost: 2, score: 5 });
  expect(c.answer(true, 9_000)).toMatchObject({ boost: 1, score: 6 });
  expect(c.answer(true, 100_000)).toMatchObject({ boost: 1, score: 7 });
});

it("brings a missed sum back after two other cards, and solving it clears it", () => {
  const c = child();
  const missed = c.view().prompt;
  expect(c.answer(false)).toMatchObject({ score: 0, unsolved: 1, last: { text: missed } });
  c.answer(true);
  const second = c.answer(true);
  expect(second.prompt).toBe(missed);
  expect(second.unsolved).toBe(1);
  expect(c.answer(true)).toMatchObject({ unsolved: 0, boost: 3, last: { again: true } });
});

it("holds the child at three unsolved sums until a right answer, which earns nothing and clears them", () => {
  const c = child();
  c.answer(false);
  c.answer(false);
  expect(c.answer(false).unsolved).toBe(3);
  // The first miss is back on the card; missing it again counts no sum twice.
  expect(c.answer(false).unsolved).toBe(3);
  expect(c.answer(true)).toMatchObject({ score: 0, boost: 0, unsolved: 0, right: true });
  // Nothing missed comes back afterwards.
  for (let i = 0; i < 4; i++) expect(c.answer(true).unsolved).toBe(0);
  expect(c.view().score).toBe(12);
});

it("gives same-questions children the same new cards however many of theirs return", () => {
  const cards = (answers: boolean[]) => {
    const c = child("same-questions", answers[0] ? "p1" : "p2");
    const seen = [c.view().prompt];
    for (const right of answers) seen.push(c.answer(right).prompt);
    return seen;
  };
  const steady = cards([true, true, true, true, true]);
  const missed = cards([false, true, true, true, true]);
  expect(missed[3]).toBe(missed[0]);
  expect([...missed.slice(0, 3), ...missed.slice(4)]).toEqual(steady.slice(0, 5));
});

it("stops at the waterfall after 24 paces and ranks the child by the host's finish time", () => {
  const c = child();
  for (let i = 0; i < 7; i++) c.answer(true);
  expect(c.answer(true).score).toBe(24);
  const home = c.state();
  expect(zoo.finished(home)).toBe(true);
  expect(zoo.act(home, "p1", { index: 8, value: 1 }, 5000)).toBe(home);
  expect(zoo.result(home, "p1", { finishMs: 41_000 })).toMatchObject({
    score: 24,
    finished: true,
    tiebreak: { value: 41_000, order: "lower" },
  });
});

it("races a class of 40 in one order, timing each child's own card and keeping misses off the board", async () => {
  const ctx = { catalog: defaultCatalog, games: { zoo } };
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
  const seqs: Record<number, number> = {};
  const answer = (slot: number, at: number, right = true) => {
    const t = s.round?.hosted?.tables.find((t) => t.seats.includes(`p${slot}`));
    if (!t) throw Error("Missing seat");
    const v = zoo.view(t.state, `p${slot}`);
    const [a, b] = String(v.prompt).split(" + ").map(Number);
    seqs[slot] = (seqs[slot] ?? 0) + 1;
    run({
      type: "action",
      slot,
      now: start + at,
      msg: {
        type: "action",
        seq: seqs[slot],
        roundId: 1,
        tableId: t.id,
        action: { index: Number(v.index), value: right ? (a ?? 0) + (b ?? 0) : -1 },
      },
    });
  };
  const score = (slot: number) => currentBoard(s, ctx).find((r) => r.id === `p${slot}`)?.score;
  answer(1, 1_000);
  // A classmate's answer does not restart anyone else's card: p2's has been up for 5 of its 10 seconds.
  answer(2, 5_000);
  expect([score(1), score(2)]).toEqual([3, 2]);
  // p2's next card appeared 3 seconds after their own answer, whatever p1 did meanwhile.
  answer(1, 8_900);
  answer(2, 9_000);
  expect(score(2)).toBe(5);
  answer(5, 9_100, false);
  const rebuilt = restoreHost(snapshotHost(s), ctx, start + 9_200);
  expect(currentBoard(rebuilt, ctx)).toEqual(currentBoard(s, ctx));
  // p3 and p6 reach the waterfall at the same moment, p2 much later.
  for (let at = 20_000; (score(3) ?? 0) < 24; at += 4_000) {
    answer(3, at);
    answer(6, at);
  }
  while ((score(2) ?? 0) < 24) answer(2, 100_000);
  run({ type: "tick", now: start + 180_000 });
  const rows = s.lastResults?.results ?? [];
  expect(rows).toHaveLength(40);
  const row = (id: string) => rows.find((r) => r.id === id);
  expect(row("p3")?.tiebreak).toEqual(row("p6")?.tiebreak);
  expect([row("p3")?.rank, row("p6")?.rank, row("p2")?.rank]).toEqual([1, 1, 3]);
  expect(row("p2")?.tiebreak).toEqual({ value: 100_000, order: "lower" });
  expect(row("p1")).toMatchObject({ rank: 4, score: 5 });
  for (const r of rows) {
    expect(r).not.toHaveProperty("wrong");
    expect(r).not.toHaveProperty("unsolved");
  }
});
