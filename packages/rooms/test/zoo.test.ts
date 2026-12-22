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
 * returns after two other cards; an answered or unopened card takes no answer; a round saved before the update
 * replays under the earlier rules (docs/deploying.md: keep frames compatible across one deploy); at three unsolved the buggy holds the child until their next right answer, which
 * earns nothing and clears the misses; the host times each child's card separately; misses stay private.
 */

const zoo = await loadGame("zoo");
type View = {
  paces: number;
  index: number;
  prompt: string;
  limitMs: number;
  unsolved: number;
  boost: number;
};
/** The pause after an answer, before the next card opens. */
const PAUSE = 3_000;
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
  expect(c.answer(true, 3_000)).toMatchObject({ boost: 3, paces: 3 });
  expect(c.answer(true, 4_000)).toMatchObject({ boost: 2, paces: 5 });
  expect(c.answer(true, 9_000)).toMatchObject({ boost: 1, paces: 6 });
  expect(c.answer(true, 100_000)).toMatchObject({ boost: 1, paces: 7 });
});

it("refuses an answer to a card that has already been answered, or one that is not open yet", () => {
  const c = child();
  c.answer(true);
  const second = c.state();
  expect(zoo.act(second, "p1", { index: 0, value: 1 }, 5_000)).toBe(second);
  expect(zoo.act(second, "p1", { index: 1, value: 1 }, PAUSE - 1)).toBe(second);
});

it("brings a missed sum back after two other cards, and solving it clears it", () => {
  const c = child();
  const missed = c.view().prompt;
  expect(c.answer(false)).toMatchObject({ paces: 0, unsolved: 1, last: { text: missed } });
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
  expect(c.answer(true)).toMatchObject({ paces: 0, boost: 0, unsolved: 0, right: true });
  // Nothing missed comes back afterwards.
  for (let i = 0; i < 4; i++) expect(c.answer(true).unsolved).toBe(0);
  expect(c.view().paces).toBe(12);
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
  expect(c.answer(true).paces).toBe(24);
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
  const score = (slot: number) => currentBoard(s, ctx).find((r) => r.id === `p${slot}`)?.score ?? 0;
  answer(1, 1_000);
  // A classmate's answer does not restart anyone else's card: p2's has been up for 5 of its 10 seconds.
  answer(2, 5_000);
  expect([score(1), score(2)]).toEqual([3, 2]);
  // p2's next card appeared 3 seconds after their own answer, whatever p1 did meanwhile.
  answer(1, 8_900);
  answer(2, 9_000);
  expect(score(2)).toBe(5);
  answer(5, 9_100, false);
  // A repeated frame carries a number the host has dealt with, so it moves nothing.
  const before = s;
  const table = s.round?.hosted?.tables.find((t) => t.seats.includes("p5"));
  run({
    type: "action",
    slot: 5,
    now: start + 15_000,
    msg: {
      type: "action",
      seq: seqs[5] as number,
      roundId: 1,
      tableId: table?.id ?? "",
      action: { index: 1, value: 1 },
    },
  });
  expect(s).toEqual(before);
  const rebuilt = restoreHost(snapshotHost(s), ctx, start + 9_200);
  expect(currentBoard(rebuilt, ctx)).toEqual(currentBoard(s, ctx));
  // p3 and p6 reach the waterfall at the same moment, p2 much later.
  for (let i = 0; i < 12 && score(3) < 24; i++) {
    answer(3, 20_000 + i * 4_000);
    answer(6, 20_000 + i * 4_000);
  }
  for (let i = 0; i < 24 && score(2) < 24; i++) answer(2, 100_000 + i * 4_000);
  const home = Number(
    s.round?.hosted?.tables.find((t) => t.seats.includes("p2"))?.finishMs ?? Number.NaN,
  );
  // At the bell the host stops counting.
  answer(4, 180_000);
  expect(score(4)).toBe(0);
  run({ type: "tick", now: start + 180_000 });
  const rows = s.lastResults?.results ?? [];
  expect(rows).toHaveLength(40);
  const row = (id: string) => rows.find((r) => r.id === id);
  expect(row("p3")?.tiebreak).toEqual(row("p6")?.tiebreak);
  expect([row("p3")?.rank, row("p6")?.rank, row("p2")?.rank]).toEqual([1, 1, 3]);
  // p2's last card opened after the pause, with 5 paces run and 19 to go at 1 pace a late answer.
  expect(row("p2")?.tiebreak).toEqual({ value: home, order: "lower" });
  expect(home).toBeGreaterThan(100_000);
  expect(row("p1")).toMatchObject({ rank: 4, score: 5 });
  for (const r of rows) {
    expect(r).not.toHaveProperty("wrong");
    expect(r).not.toHaveProperty("unsolved");
  }
});

it("replays a round begun before the update under the old rules, for old and new pages alike", () => {
  const ctx = { catalog: defaultCatalog, games: { zoo } };
  let s = newHostState("ABC234");
  const run = (e: HostEvent) => {
    s = hostReduce(s, e, ctx).state;
  };
  run({
    type: "knock",
    slot: 1,
    now: 0,
    hello: {
      type: "hello",
      protocol: PROTOCOL_VERSION,
      avatar: "🐼",
      nickname: "Swift Panda",
      token: "seat-1",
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
  run({ type: "tick", now: 2 + COUNTDOWN_MS });
  // What the earlier host saved: no version, and a log of answers with no pause between them.
  const saved = snapshotHost(s);
  const hosted = saved.state.round?.hosted;
  const table = hosted?.tables[0];
  if (!hosted || !table) throw Error("Missing table");
  delete hosted.version;
  table.log = [0, 1, 2].map((index) => ({
    seat: "p1",
    action: { index, value: -1 },
    elapsedMs: 500,
  }));
  const rebuilt = restoreHost(saved, ctx, 20_000);
  const state = rebuilt.round?.hosted?.tables[0]?.state;
  const view = zoo.view(state, "p1");
  // The earlier view's own shape: caught at the third miss, with no card left.
  expect(view).toMatchObject({ score: 0, index: 3, prompt: "" });
  expect(view.missed).toHaveLength(3);
  expect(view).not.toHaveProperty("version");
  expect(zoo.finished(state)).toBe(true);
});

it("gives a page from before the update a view it can still play", () => {
  const view = zoo.view(child().state(), "p1");
  expect(view).toMatchObject({ version: 2, score: 0, missed: [], index: 0 });
  expect(view.prompt).toMatch(/^\d+ \+ \d+$/);
});
