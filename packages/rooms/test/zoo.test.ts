import { defaultCatalog, generateQuestion, newLearner, questionText } from "@getsmartr/core";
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
 * Source: the approved class-race plan and the answers to it: one race for the whole class over 24 paces; a card's
 * own time limit split in thirds for 3, 2 and then 1 paces with no timeout; 3 seconds between cards; a missed sum
 * returns after two other cards; an answered or unopened card takes no answer; at three unsolved the buggy holds the
 * child until their next right answer, which earns nothing and clears the misses; the host times each child's card
 * separately; misses stay private. A later ask moved "unopened" by half a second: a move that reaches the host up to
 * 500 ms before its clock opens the card counts, as a child's page opens it by an estimate of that clock.
 * The plan's climbing maths part: two Zooms in a row raise the child's level by one within the chosen skills and a
 * miss lowers it by one; nobody's level moves in same-questions mode; no sum repeats by chance while the level has
 * unused ones; missing-number, doubling and halving cards take a typed number; solo starts at the chosen level.
 * The approved full-page race plan adds a 5-minute race of 60 paces beside the 3-minute one of 24, with shortcuts from
 * 10, 30 and 50 paces, with rounds saved before it still replaying.
 * The approved knockout plan adds stepping stones at 20 and 40 to the long race, under driver version 5: one, two or
 * three sums in a row for 2, 5 or 9 extra paces, each stone landed worth 1 and the last the rest; a miss ends the
 * run and keeps the stones landed; a round saved by version 4 keeps its shortcuts alone. Stones keep the usual three
 * seconds between sums and the return after two other cards, and come at 20 and 40 whether or not a shortcut can.
 * The approved cracked-crates plan makes that course 56 paces and replaces the shortcuts.
 */

const zoo = await loadGame("zoo");
type View = {
  paces: number;
  index: number;
  prompt: string;
  kind?: "double" | "half";
  limitMs: number;
  unsolved: number;
  boost: number;
  last: { text: string; solution: number; kind?: string } | null;
  offerMs: number;
  crateIn?: number;
  pair?: string[];
  pick?: string;
  tried?: string;
  cracked?: string[];
  shield: boolean;
  double: boolean;
  slow?: number;
  owl?: number;
  stones: boolean;
};
/** The pause after an answer, before the next card opens. */
const PAUSE = 3_000;
/** The sum a card asks, its missing number filled in. */
const sumOf = (card: string) =>
  card.includes("?") ? card.replace("?", String(solve(card))).replace(/ = \d+$/, "") : card;
/** `add.within10` gives each card 10 seconds, and sums up to 6 at its first level, up to 10 at its second. */
function child({
  mode = "own-level" as "own-level" | "same-questions",
  id = "p1",
  skills = ["add.within10"],
  ladder = undefined as { skill: string; level: number }[][] | undefined,
  startLevel = 0,
  seed = "class-race",
  /** The version of the saved round being replayed. */
  legacy = undefined as number | undefined,
  course = undefined as number | undefined,
} = {}) {
  const levels = Object.fromEntries(skills.map((k) => [k, 0]));
  let state = zoo.init({
    seats: [{ id, levels, learner: newLearner() }],
    seed,
    catalog: defaultCatalog,
    skills,
    mode,
    levels,
    settings: { ...(ladder ? { startLevel } : {}), ...(course ? { course } : {}) },
    ...(ladder ? { ladder } : {}),
    ...(legacy ? { legacy } : {}),
  });
  const view = () => zoo.view(state, id) as unknown as View;
  /** `thinking` is the time the card was on screen; the host's figure also holds the pause before it. */
  const answer = (right: boolean, thinking = 1000) => {
    const { index, prompt, offerMs } = view();
    const pause = index ? 3000 : 0;
    const value = right ? solve(prompt) : -1;
    // An offer left alone runs out before the card opens.
    state = zoo.act(state, id, { index, value }, pause + (offerMs ?? 0) + thinking);
    return view();
  };
  /** The sums of the next `n` cards, each answered rightly after `thinking`. */
  const sums = (n: number, thinking: number) =>
    Array.from({ length: n }, () => {
      const sum = sumOf(view().prompt);
      answer(true, thinking);
      return sum;
    });
  /** Any other move, sent `after` ms after the last one. */
  const send = (action: Record<string, unknown>, after = 1_000) => {
    state = zoo.act(state, id, { index: view().index, ...action }, after);
    return view();
  };
  /** Three right answers, which light a crate. */
  const light = () => {
    sums(3, STEADY);
    return view();
  };
  return { view, answer, send, sums, light, state: () => state };
}
/** Solo levels told apart by their sign. */
const LADDER = [
  [{ skill: "add.within10", level: 0 }],
  [{ skill: "times.tables2510", level: 0 }],
  [{ skill: "div.facts", level: 0 }],
];
const sign = (view: View) => view.prompt.split(" ")[1];
const total = (sum: string) => solve(sum);
/** A quick answer is one inside the first third of the card's time; a steady one inside the second. */
const QUICK = 1_000;
const STEADY = 4_000;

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
  expect(zoo.act(second, "p1", { index: 1, value: 1 }, PAUSE - 501)).toBe(second);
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
    const c = child({ mode: "same-questions", id: answers[0] ? "p1" : "p2" });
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
    const value = right ? solve(String(v.prompt)) : -1;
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
        action: { index: Number(v.index), value },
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
  // At the bell the host stops counting.
  answer(4, 180_000);
  expect(score(4)).toBe(0);
  run({ type: "tick", now: start + 180_000 });
  const rows = s.lastResults?.results ?? [];
  expect(rows).toHaveLength(40);
  const row = (id: string) => rows.find((r) => r.id === id);
  expect(row("p3")?.tiebreak).toEqual(row("p6")?.tiebreak);
  expect([row("p3")?.rank, row("p6")?.rank, row("p2")?.rank]).toEqual([1, 1, 3]);
  // p2 starts this run on 5 paces: one late answer at 100 s makes 6, then six answers of 3, 4 s apart. Once a
  // crate is on offer, so the usual card opens 8 s later and the two answers sent meanwhile are refused: 8 s more.
  expect(row("p2")?.tiebreak).toEqual({ value: 132_000, order: "lower" });
  expect(row("p1")).toMatchObject({ rank: 4, score: 5 });
  for (const r of rows) {
    expect(r).not.toHaveProperty("wrong");
    expect(r).not.toHaveProperty("unsolved");
  }
});

// docs/deploying.md: frames stay compatible across one deploy. A page loaded before the ten-boost rules went reads a
// view that names no version as theirs.
it("names a version in the view, which a page from before the update looks for", () => {
  expect(zoo.view(child().state(), "p1").version).toBe(2);
});

/**
 * Source: the approved cracked-crates plan, "a race started before the update finishes by its old rules". Those
 * rules, the earlier plan's crates and shortcuts, and the answer that crates only help whoever opens them: three
 * right answers in a row earn a crate, one item held at a time, used by the child; the leader gets a leaf shield
 * (the next miss brings no buggy), the middle a golden acorn (the next right answer counts double), the last two,
 * when three or more behind the leader, a vine swing (up to 5 paces, never past the next racer or the finish);
 * items wait while the buggy holds a child; after 30% and 63% of the course a card one level harder is on offer
 * for 2 extra paces, and with no choice in five seconds the usual card comes.
 */
type Race = View & {
  paces: number;
  gain: number;
  stones: boolean;
  run: number;
  hop: number;
  item: "" | "leaf" | "acorn" | "vine";
  hard: boolean;
};
/** The last version whose crates were free. */
const OLD = 6;
/** A child of a round saved before crates were cracked. */
const old = (
  id = "p1",
  level = 0,
  mode: "own-level" | "same-questions" = "own-level",
  settings: Record<string, number> = {},
) => racer(id, level, mode, settings, OLD);
/** How long the host waits for a choice before the usual card. */
const CHOICE = 5_000;

function racer(
  id = "p1",
  level = 0,
  mode: "own-level" | "same-questions" = "own-level",
  settings: Record<string, number> = {},
  /** The version of the saved round being replayed. */
  legacy?: number,
) {
  let state = zoo.init({
    seats: [{ id, levels: { "add.within10": level }, learner: newLearner() }],
    seed: "class-race",
    catalog: defaultCatalog,
    skills: ["add.within10"],
    mode,
    levels: { "add.within10": level },
    settings,
    ...(legacy ? { legacy } : {}),
  });
  let others: (() => unknown)[] = [];
  const view = () => zoo.view(state, id) as unknown as Race;
  /** One move as the host makes it, with the rest of the class beside it; false when refused. */
  const move = (action: Record<string, unknown>, elapsedMs: number) => {
    const tables = [{ state }, ...others.map((o) => ({ state: o() }))];
    const stamped = zoo.stamp?.(state, { index: view().index, ...action }, tables) ?? {};
    const next = zoo.act(state, id, stamped, elapsedMs);
    const moved = next !== state;
    state = next;
    return moved;
  };
  const sum = () => solve(view().prompt);
  /** A move made `ms` after the pause, which the first card does not have. */
  const at = (action: Record<string, unknown>, ms = 1_000) =>
    move(action, (view().index ? PAUSE : 0) + ms);
  /** `thinking` is the time the card was on screen; an offer left alone runs out before it. */
  const answer = (right = true, thinking = 1_000) => {
    expect(at({ value: right ? sum() : -1 }, (view().offerMs ? CHOICE : 0) + thinking)).toBe(true);
    return view();
  };
  /** Right answers: 1 pace each when slow, 3 when quick. */
  const run = (answers: number, thinking = 1_000) => {
    for (let i = 0; i < answers; i++) answer(true, thinking);
    return view();
  };
  return {
    view,
    move,
    at,
    sum,
    answer,
    run,
    state: () => state,
    among: (...field: { state: () => unknown }[]) => {
      others = field.map((o) => o.state);
    },
  };
}
const SLOW = 9_000;
/** Classmates who have already run this many paces, one racer each. */
function classmates(...paces: number[]) {
  return paces.map((n, i) => {
    const c = racer(`p${i + 2}`);
    c.run(Math.floor(n / 3));
    c.run(n % 3, SLOW);
    expect(c.view().paces).toBe(n);
    return c;
  });
}

it("earns the leader a leaf shield, whose next miss returns without bringing the buggy", () => {
  const c = old();
  c.among(...classmates(2, 3));
  expect(c.run(2, SLOW).item).toBe("");
  expect(c.run(1, SLOW).item).toBe("leaf");
  expect(c.at({ use: true })).toBe(true);
  expect(c.view().item).toBe("");
  const missed = c.view().prompt;
  expect(c.answer(false)).toMatchObject({ unsolved: 0, shield: false, last: { again: false } });
  c.run(2, SLOW);
  expect(c.view()).toMatchObject({ prompt: missed, unsolved: 0 });
  // The shield took one miss only: missed again, the sum counts.
  expect(c.answer(false).unsolved).toBe(1);
});

/**
 * Source: the accepted fix for the captain's report that the leaf shield did nothing: it covers every miss, a
 * returned sum missed again included. A round saved by version 5 replays as it was played.
 */
it.each([
  ["a round saved by version 6", 6, 0],
  ["a round saved by version 5", 5, 1],
])(
  "leaves a returned sum missed under a leaf shield unsolved as %s plays it",
  (_, legacy, unsolved) => {
    const c = racer("p1", 0, "own-level", {}, legacy);
    expect(c.run(3, SLOW).item).toBe("leaf");
    const missed = c.view().prompt;
    expect(c.answer(false).unsolved).toBe(1);
    c.run(2, SLOW);
    expect(c.view().prompt).toBe(missed);
    expect(c.at({ use: true })).toBe(true);
    expect(c.answer(false)).toMatchObject({ shield: false, unsolved });
  },
);

it("earns the middle a golden acorn, which waits out a miss and doubles the next right answer", () => {
  const c = old();
  c.among(...classmates(9, 2, 1));
  expect(c.run(3, SLOW).item).toBe("acorn");
  expect(c.at({ use: true })).toBe(true);
  expect(c.answer(false)).toMatchObject({ double: true });
  expect(c.answer(true)).toMatchObject({ boost: 3, gain: 6, paces: 9, double: false });
});

it("gives a vine swing only to the last two who are three or more behind the leader", () => {
  const item = (...paces: number[]) => {
    const c = old();
    c.among(...classmates(...paces));
    return c.run(3, SLOW).item;
  };
  // Three paces run: last, or with one behind, and 3 or more off the lead.
  expect(item(6, 7, 8)).toBe("vine");
  expect(item(6, 7, 1)).toBe("vine");
  // Only 2 behind the leader, or two classmates further back.
  expect(item(5, 5, 4)).toBe("acorn");
  expect(item(12, 2, 1)).toBe("acorn");
});

it("swings up to 5 paces, never past the next racer or the waterfall", () => {
  const swing = (paces: number[], now = paces) => {
    const c = old();
    c.among(...classmates(...paces));
    expect(c.run(3, SLOW).item).toBe("vine");
    c.among(...classmates(...now));
    const card = c.view();
    expect(c.at({ use: true })).toBe(true);
    // The card on screen stays.
    expect(c.view()).toMatchObject({ index: card.index, prompt: card.prompt, item: "" });
    return c.view().paces;
  };
  expect(swing([12, 13])).toBe(8);
  expect(swing([12, 13], [5, 13])).toBe(5);
  // With nobody ahead any more, the 5 paces end at the finish.
  expect(swing([12, 13], [1, 2])).toBe(8);
  const c = old();
  c.among(...classmates(24, 24));
  c.answer();
  c.answer();
  c.run(4, SLOW);
  c.answer(false);
  c.run(5);
  expect(c.view().item).toBe("vine");
});

it("holds one item at a time, and keeps it while the buggy holds the child", () => {
  const c = old();
  c.among(...classmates(9, 2, 1));
  expect(c.run(3, SLOW).item).toBe("acorn");
  c.among();
  // Six in a row, now in the lead: the acorn is still the item, and no shield replaces it.
  expect(c.run(3, SLOW).item).toBe("acorn");
  c.answer(false);
  c.answer(false);
  expect(c.answer(false).unsolved).toBe(3);
  expect(c.at({ use: true })).toBe(false);
  expect(c.answer(true)).toMatchObject({ unsolved: 0, item: "acorn" });
  expect(c.at({ use: true })).toBe(true);
});

it("offers a harder card after 30% of the course, worth 2 extra paces", () => {
  const c = old();
  // Quick, steady, quick: 8 paces with never two Zooms together, so the child is still on sums to 6.
  c.run(1);
  expect(c.run(1, STEADY)).toMatchObject({ paces: 5, offerMs: 0 });
  expect(c.run(1)).toMatchObject({ paces: 8, offerMs: CHOICE });
  const usual = c.view().prompt;
  // Neither an answer nor a choice counts while the card or the offer is not yet open.
  expect(c.at({ value: c.sum() }, 1_000)).toBe(false);
  expect(c.move({ fork: true }, PAUSE - 501)).toBe(false);
  expect(c.move({ fork: true }, PAUSE - 500)).toBe(true);
  // One level up from this child's: sums to 10, not to 6.
  const harder = generateQuestion(defaultCatalog, "class-race|p1", "add.within10", 1, 3);
  expect(c.view()).toMatchObject({
    prompt: questionText(harder, "en").replace(" = ?", ""),
    hard: true,
    offerMs: 0,
  });
  expect(c.view().prompt).not.toBe(usual);
  // The card opened with the choice, so it has no pause left to wait out.
  expect(c.move({ value: c.sum() }, 1_000)).toBe(true);
  expect(c.view()).toMatchObject({ boost: 3, gain: 5, paces: 13, offerMs: 0, hard: false });
  // The second comes after 63%: 15.12 paces of 24.
  expect(c.run(1)).toMatchObject({ paces: 16, offerMs: CHOICE });
  c.answer();
  expect(c.view().offerMs).toBe(0);
});

it("runs an old long race to 60 paces, with shortcuts from 10, 30 and 50 and stepping stones from 20 and 40", () => {
  const c = old("p1", 0, "own-level", { course: 60 });
  const offered: [number, boolean][] = [];
  while (c.view().paces < 60)
    if (c.answer().offerMs) offered.push([c.view().paces, c.view().stones]);
  // Three paces a card from 0: the first card boundary at or past each mark.
  expect(offered).toEqual([
    [12, false],
    [21, true],
    [30, false],
    [42, true],
    [51, false],
  ]);
  expect(zoo.finished(c.state())).toBe(true);
});

/** A child of the long race who has run to the first stepping stones, on 21 paces. */
function atTheStones() {
  const c = racer("p1", 0, "own-level", { course: 56 });
  c.run(7);
  expect(c.view()).toMatchObject({ paces: 21, offerMs: CHOICE, stones: true });
  return c;
}

it("pays 2, 5 or 9 extra paces for one, two or three stones, a pace for each and the rest on the last", () => {
  for (const [stones, gains] of [
    [1, [2]],
    [2, [1, 4]],
    [3, [1, 1, 7]],
  ] as const) {
    const c = atTheStones();
    // A shortcut's choice is not one at the river.
    expect(c.at({ fork: true })).toBe(false);
    expect(c.at({ stones })).toBe(true);
    const landed = gains.map((_, i) => {
      if (i) expect(c.move({ value: c.sum() }, PAUSE - 501)).toBe(false);
      expect(c.move({ value: c.sum() }, PAUSE + 1_000)).toBe(true);
      return c.view().gain;
    });
    expect(landed).toEqual(gains);
  }
});

// Late-tap ruling: a positive choice gets two seconds beyond the bar, but not after the usual sum was answered.
it("takes delayed stepping stones before the grace ends, but not once the usual sum is answered", () => {
  const late = atTheStones();
  expect(late.at({ stones: 2 }, CHOICE + 1_999)).toBe(true);
  expect(late.view()).toMatchObject({ run: 2, hop: 0, offerMs: 0 });

  const expired = atTheStones();
  expect(expired.at({ stones: 2 }, CHOICE + 2_000)).toBe(false);

  const answered = atTheStones();
  const { index } = answered.view();
  answered.answer();
  expect(answered.move({ index, stones: 2 }, 500)).toBe(false);
});

it("keeps the stones landed when one is missed, and ends the run", () => {
  const c = atTheStones();
  c.at({ stones: 3 });
  c.move({ value: c.sum() }, 4_000);
  c.move({ value: -1 }, PAUSE + 1_000);
  expect(c.view()).toMatchObject({ paces: 22, run: 0, hop: 0, unsolved: 1 });
  expect(c.answer()).toMatchObject({ gain: 3, paces: 25 });
});

/** The captain's choice on review: stones pay their fixed paces, and an armed acorn waits for the next ordinary sum. */
it("holds an armed acorn through a stepping stone and doubles the next ordinary right answer", () => {
  const c = old("p1", 0, "own-level", { course: 60 });
  c.among(...classmates(9, 2, 1));
  expect(c.run(3, SLOW).item).toBe("acorn");
  c.run(6);
  expect(c.view()).toMatchObject({ paces: 21, stones: true });
  // Both inside the five seconds the stones stay on offer.
  expect(c.at({ use: true }, 100)).toBe(true);
  expect(c.at({ stones: 1 }, 100)).toBe(true);
  expect(c.answer()).toMatchObject({ gain: 2, paces: 23, double: true });
  expect(c.answer()).toMatchObject({ gain: 6, paces: 29, double: false });
});

it("brings a missed sum back after two other cards even in the middle of a run of stones", () => {
  const c = racer("p1", 0, "own-level", { course: 56 });
  c.run(6);
  const missed = c.view().prompt;
  c.answer(false);
  c.answer();
  expect(c.at({ stones: 3 })).toBe(true);
  c.move({ value: c.sum() }, PAUSE + 1_000);
  expect(c.view().prompt).toBe(missed);
  c.move({ value: c.sum() }, PAUSE + 1_000);
  expect(c.view()).toMatchObject({ gain: 1, hop: 2, unsolved: 0 });
});

it("brings the stepping stones to a child whose sums are too hard for any shortcut", () => {
  const top = { "add.within100.carry": 2 };
  let state = zoo.init({
    seats: [{ id: "p1", levels: top, learner: newLearner() }],
    seed: "class-race",
    catalog: defaultCatalog,
    skills: ["add.within100.carry"],
    mode: "own-level",
    levels: top,
    settings: { course: 56 },
  });
  const view = () => zoo.view(state, "p1") as unknown as Race & { stones: boolean };
  const offered: [number, boolean][] = [];
  while (view().paces < 56) {
    const v = view();
    const action = { index: v.index, value: solve(v.prompt) };
    const move = zoo.stamp?.(state, action, [{ state }]) ?? {};
    state = zoo.act(state, "p1", move, PAUSE + (v.offerMs ? CHOICE : 0) + 1_000);
    if (view().stones) offered.push([view().paces, true]);
  }
  expect(offered).toEqual([
    [21, true],
    [42, true],
  ]);
});

it("gives a round saved before the stepping stones its shortcuts alone", () => {
  let state = zoo.init({
    seats: [{ id: "p1", levels: { "add.within10": 0 }, learner: newLearner() }],
    seed: "class-race",
    catalog: defaultCatalog,
    skills: ["add.within10"],
    mode: "own-level",
    levels: { "add.within10": 0 },
    settings: { course: 60 },
    legacy: 4,
  });
  const view = () => zoo.view(state, "p1") as unknown as Race & { stones: boolean };
  const offered: number[] = [];
  while (view().paces < 60) {
    const v = view();
    const elapsedMs = (v.index ? PAUSE : 0) + (v.offerMs ? CHOICE : 0) + 1_000;
    const action = { index: v.index, value: solve(v.prompt), field: [] };
    state = zoo.act(state, "p1", action, elapsedMs);
    if (view().offerMs) {
      expect(view().stones).toBe(false);
      offered.push(view().paces);
    }
  }
  expect(offered).toEqual([12, 30, 51]);
});

it("keeps the usual card when the child asks for it", () => {
  const c = old();
  const usual = c.run(3).prompt;
  expect(c.at({ fork: false })).toBe(true);
  expect(c.view()).toMatchObject({ prompt: usual, hard: false, offerMs: 0 });
  expect(c.move({ value: c.sum() }, 1_000)).toBe(true);
  expect(c.view()).toMatchObject({ gain: 3, paces: 12 });
});

it("opens the usual card after five seconds and does not restart its clock for a late pass", () => {
  const c = old();
  const usual = c.run(3).prompt;
  expect(c.at({ fork: false }, CHOICE)).toBe(false);
  expect(c.view().prompt).toBe(usual);
  expect(c.answer(true, 4_000)).toMatchObject({ gain: 2, paces: 11 });
});

// The chosen two-second grace also applies to a shortcut in a race saved before cracked crates.
it("honours a delayed shortcut in a saved race until the grace ends", () => {
  const late = old();
  late.run(3);
  expect(late.at({ fork: true }, CHOICE + 1_999)).toBe(true);
  expect(late.view()).toMatchObject({ hard: true, offerMs: 0 });

  const expired = old();
  expired.run(3);
  expect(expired.at({ fork: true }, CHOICE + 2_000)).toBe(false);
});

// add.within10's top is its second level; the next addition in the catalog is within 20 without carrying.
it("climbs to the next skill of the same operation at the top of a skill", () => {
  const c = old("p1", 1);
  expect(c.run(3)).toMatchObject({ paces: 9, offerMs: CHOICE });
  expect(c.at({ fork: true })).toBe(true);
  const harderCard = generateQuestion(
    defaultCatalog,
    "class-race|p1",
    "add.within20.nocarry",
    0,
    3,
  );
  expect(c.view().prompt).toBe(questionText(harderCard, "en").replace(" = ?", ""));
});

it("offers no shortcut to a child already on the hardest sums of the operation", () => {
  const top = { "add.within100.carry": 2 };
  let state = zoo.init({
    seats: [{ id: "p1", levels: top, learner: newLearner() }],
    seed: "class-race",
    catalog: defaultCatalog,
    skills: ["add.within100.carry"],
    mode: "own-level",
    levels: top,
    settings: {},
    legacy: OLD,
  });
  const view = () => zoo.view(state, "p1") as unknown as Race;
  for (let i = 0; i < 4; i++) {
    const action = { index: view().index, value: solve(view().prompt) };
    const move = zoo.stamp?.(state, action, [{ state }]) ?? {};
    state = zoo.act(state, "p1", move, (i ? PAUSE : 0) + 1_000);
  }
  expect(view()).toMatchObject({ paces: 12, offerMs: 0 });
});

// Both parts of the plan together: climbing levels with crates and shortcuts.
it("takes a shortcut's card from one level above where the child has climbed to", () => {
  const c = old();
  // Three quick answers: up from sums to 6 to sums to 10, the top of that skill.
  c.run(3);
  expect(c.at({ fork: true })).toBe(true);
  const card = generateQuestion(defaultCatalog, "class-race|p1", "add.within20.nocarry", 0, 3);
  expect(c.view().prompt).toBe(questionText(card, "en").replace(" = ?", ""));
});

it("counts a shortcut's card like any other: a miss lowers the level and the card comes back", () => {
  const c = old();
  c.run(3);
  expect(c.at({ fork: true })).toBe(true);
  const harderCard = c.view().prompt;
  c.answer(false);
  const next: number[] = [];
  for (let i = 0; i < 2; i++) {
    next.push(c.sum());
    c.answer(true, SLOW);
  }
  expect(Math.max(...next)).toBeLessThanOrEqual(6);
  expect(c.view()).toMatchObject({ prompt: harderCard, hard: false });
});

it("asks every sum of the level before a repeat, the one a shortcut replaced included", () => {
  const c = old();
  const asked: number[] = [];
  const texts: string[] = [];
  const note = () => {
    const card = sumOf(c.view().prompt);
    texts.push(card);
    asked.push(solve(card));
  };
  // Slow answers: 1 pace each and no climbing. The eighth brings the offer.
  for (let i = 0; i < 8; i++) {
    note();
    c.answer(true, SLOW);
  }
  expect(c.at({ fork: true })).toBe(true);
  while (c.view().prompt) {
    note();
    c.answer(true, SLOW);
  }
  const ofLevel = texts.filter((_, i) => (asked[i] as number) <= 6);
  expect(new Set(ofLevel.slice(0, 15)).size).toBe(15);
});

it("keeps same-questions children on the same new cards whether or not one took a shortcut", () => {
  const cards = (fork: boolean) => {
    const c = old("p1", 0, "same-questions");
    c.run(3);
    expect(c.at({ fork })).toBe(true);
    const seen: string[] = [];
    for (let i = 0; i < 12 && c.view().prompt; i++) {
      seen.push(c.view().prompt);
      c.answer(true, SLOW);
    }
    return seen;
  };
  const usual = cards(false);
  const shortcut = cards(true);
  // The first card is the shortcut's own, and every one after it is the usual child's.
  expect(shortcut[0]).not.toBe(usual[0]);
  expect(shortcut.slice(1)).toEqual(usual.slice(1, shortcut.length));
});

it("replays a round with crates and a shortcut saved before levels moved", () => {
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
    config: { gameId: "zoo", mode: "own-level", skills: ["add.within10"], durationMs: 180000 },
  });
  run({ type: "tick", now: 2 + COUNTDOWN_MS });
  const saved = snapshotHost(s);
  const hosted = saved.state.round?.hosted;
  const table = hosted?.tables[0];
  if (!hosted || !table) throw Error("Missing table");
  hosted.version = 2;
  // The moves and what they led to, as the game before this one played them: 2 + 2, 3 + 2, 5 + 1, a shortcut to
  // 8 + 1, then 5 + 1 and 3 + 3.
  const move = (action: Record<string, unknown>, elapsedMs: number) => ({
    seat: "p1",
    action: { field: [], ...action },
    elapsedMs,
  });
  table.log = [
    move({ index: 0, value: 4 }, 1000),
    move({ index: 1, value: 5 }, 4000),
    move({ index: 2, value: 6 }, 4000),
    move({ index: 3, fork: true }, 3500),
    move({ index: 3, value: 9 }, 1000),
    move({ index: 4, value: 6 }, 4000),
    move({ index: 5, value: 6 }, 9000),
  ];
  const rebuilt = restoreHost(saved, ctx, 60_000);
  const view = zoo.view(rebuilt.round?.hosted?.tables[0]?.state, "p1");
  expect(view).toMatchObject({ index: 6, paces: 20, prompt: "4 + 2", item: "leaf", offerMs: 0 });
});

it("replays a round saved before the long race on 24 paces, its sums still climbing", () => {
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
    config: { gameId: "zoo", mode: "own-level", skills: ["add.within10"], durationMs: 180000 },
  });
  run({ type: "tick", now: 2 + COUNTDOWN_MS });
  const saved = snapshotHost(s);
  const hosted = saved.state.round?.hosted;
  const table = hosted?.tables[0];
  if (!hosted || !table) throw Error("Missing table");
  hosted.version = 3;
  // 2 + 2 and 3 + ? = 5, both quick, which raise the level by one.
  table.log = [
    { seat: "p1", action: { field: [], index: 0, value: 4 }, elapsedMs: 1000 },
    { seat: "p1", action: { field: [], index: 1, value: 2 }, elapsedMs: 4000 },
  ];
  const rebuilt = restoreHost(saved, ctx, 60_000);
  const view = zoo.view(rebuilt.round?.hosted?.tables[0]?.state, "p1");
  // Sums go past 6 only a level up from where the child started.
  expect(view).toMatchObject({
    index: 2,
    paces: 6,
    course: 24,
    prompt: "3 + 6",
  });
});

it("replays answers logged before there were crates and shortcuts without either", () => {
  const c = child({ legacy: 3 });
  for (let i = 0; i < 3; i++) c.answer(true);
  expect(zoo.view(c.state(), "p1")).toMatchObject({ paces: 9, item: "", offerMs: 0 });
});

it("opens crates by place in the class, keeps the card's clock through an item and replays it all on reload", () => {
  const ctx = { catalog: defaultCatalog, games: { zoo } };
  let s = newHostState("ABC234");
  const run = (e: HostEvent) => {
    s = hostReduce(s, e, ctx).state;
  };
  const knock = (now: number) => {
    for (let slot = 1; slot <= 3; slot++)
      run({
        type: "knock",
        slot,
        now,
        hello: {
          type: "hello",
          protocol: PROTOCOL_VERSION,
          avatar: "🐼",
          nickname: "Swift Panda",
          token: `seat-${slot}`,
          levels: {},
        },
      });
  };
  knock(0);
  run({ type: "admitAll", now: 1 });
  run({
    type: "start",
    seed: "class-race",
    now: 2,
    config: { gameId: "zoo", mode: "same-questions", skills: ["add.within10"], durationMs: 180000 },
  });
  const start = 2 + COUNTDOWN_MS;
  run({ type: "tick", now: start });
  const saved = snapshotHost(s);
  const round = saved.state.round?.hosted;
  if (!round) throw Error("Missing round");
  round.version = OLD;
  s = restoreHost(saved, ctx, start);
  // A reload drops every socket; the children knock again with their seat tokens.
  knock(start);
  const table = (slot: number) => {
    const t = s.round?.hosted?.tables.find((t) => t.seats.includes(`p${slot}`));
    if (!t) throw Error("Missing seat");
    return t;
  };
  const see = (slot: number) => zoo.view(table(slot).state, `p${slot}`) as unknown as Race;
  let seq = 0;
  const send = (slot: number, at: number, action: Record<string, unknown>) =>
    run({
      type: "action",
      slot,
      now: start + at,
      msg: {
        type: "action",
        seq: ++seq,
        roundId: 1,
        tableId: table(slot).id,
        // A child's page cannot say where the others are.
        action: { index: see(slot).index, field: [24], ...action },
      },
    });
  const right = (slot: number, at: number) => {
    send(slot, at, { value: solve(see(slot).prompt) });
  };
  // p1 runs 9, p2 then earns a crate 6 behind with one classmate further back.
  for (const at of [1_000, 5_000, 9_000]) right(1, at);
  for (const at of [9_000, 21_000, 33_000]) right(2, at);
  expect([see(1).item, see(2).item]).toEqual(["leaf", "vine"]);
  // p2's card opens at 36 s; the swing at 40 s leaves its clock alone, so an answer at 42 s is a 6 second one.
  send(2, 40_000, { use: true });
  expect(see(2)).toMatchObject({ paces: 8, item: "" });
  right(2, 42_000);
  expect(see(2)).toMatchObject({ boost: 2, paces: 10 });
  const rebuilt = restoreHost(snapshotHost(s), ctx, start + 43_000);
  expect(currentBoard(rebuilt, ctx)).toEqual(currentBoard(s, ctx));
  for (const slot of [1, 2]) {
    const state = rebuilt.round?.hosted?.tables.find((t) => t.seats.includes(`p${slot}`))?.state;
    expect(zoo.view(state, `p${slot}`)).toEqual(see(slot));
  }
});

it("lights a crate on three right answers in a row and offers two boosts in turn", () => {
  const c = child({ course: 56 });
  expect(c.view()).toMatchObject({ crateIn: 3, pair: [], offerMs: 0 });
  expect(c.answer(true)).toMatchObject({ crateIn: 2, pair: [] });
  expect(c.answer(true)).toMatchObject({ crateIn: 1, pair: [] });
  expect(c.answer(true)).toMatchObject({ crateIn: 3, pair: ["leaf", "slow"], offerMs: 5_000 });
  // Left alone, the offer runs out and the usual card pays its usual paces.
  expect(c.answer(true, QUICK)).toMatchObject({ paces: 12, pair: [], crateIn: 2 });
  c.sums(1, QUICK);
  expect(c.answer(true).pair).toEqual(["owl", "acorn"]);
  expect(c.light().pair).toEqual(["fireflies", "leaf"]);
});

it("puts the lights out at a miss, so the three have to come again", () => {
  const c = child();
  c.sums(2, STEADY);
  expect(c.answer(false)).toMatchObject({ crateIn: 3 });
  c.sums(2, STEADY);
  expect(c.view().pair).toEqual([]);
  expect(c.answer(true).pair).toEqual(["leaf", "slow"]);
});

it("takes a pick up to two seconds past the eight it shows, and no pick or a skip brings the usual sum", () => {
  const offered = () => {
    const c = child({ ladder: LADDER });
    c.light();
    return c;
  };
  const passing = offered();
  expect(passing.send({ boost: 0 }, 10_000).pair).toEqual(["leaf", "slow"]);
  expect(passing.send({ boost: 3 }, 2_000).pair).toEqual(["leaf", "slow"]);
  // The approved late-tap rule: two seconds' grace past the eight. A tap held up that long keeps
  // the choice, and the harder sum's speed counts from when it arrived; a slower one is dropped.
  expect(offered().send({ boost: 1 }, 10_000).pair).toEqual(["leaf", "slow"]);
  const late = offered();
  expect(late.send({ boost: 1 }, 9_999)).toMatchObject({ pair: [], pick: "leaf" });
  expect(late.send({ value: solve(late.view().prompt) }, 1_000)).toMatchObject({
    boost: 3,
    gain: 6,
  });
  // A pass changes nothing once the usual sum is up, from a new page or one from before crates. The host restarts
  // its clock only on a move that changes something, so the same answer 12 s after the crate lit still runs the
  // same paces: 6 from the three and 2 for the speed.
  for (const pass of [undefined, { boost: 0 }, { fork: false }]) {
    const c = offered();
    const lit = c.view();
    if (pass) expect(c.send(pass, 9_999)).toEqual(lit);
    expect(c.send({ value: solve(lit.prompt) }, 12_000)).toMatchObject({ paces: 8 });
  }
  const skipped = offered();
  const usual = skipped.view().prompt;
  expect(skipped.send({ boost: 0 })).toMatchObject({ pair: [], prompt: usual, offerMs: 0 });
  expect(skipped.view().pick).toBeUndefined();
  // The card still waits for the end of the pause.
  expect(skipped.send({ value: solve(usual) }, 1_499).prompt).toBe(usual);
  expect(skipped.send({ value: solve(usual) }, 3_000).paces).toBe(9);
});

it("asks a sum a level harder for a boost, which pays 3 extra paces and starts by itself", () => {
  const c = child({ ladder: LADDER });
  c.light();
  const harder = c.send({ boost: 1 });
  expect(sign(harder)).toBe("×");
  expect(c.answer(true, QUICK)).toMatchObject({
    // 6 from the three, 3 for the speed and 3 for the harder sum.
    paces: 12,
    tried: "leaf",
    shield: true,
    crateIn: 3,
    cracked: [`${harder.prompt} = ${solve(harder.prompt)}`],
  });
});

it("counts a harder sum answered up to half a second before the pause ends", () => {
  const c = child({ ladder: LADDER });
  c.light();
  // Picked a second after the answer that lit the crate, so the card opens 2 s on.
  c.send({ boost: 1 });
  const harder = c.view().prompt;
  expect(c.send({ value: solve(harder) }, 1_499).prompt).toBe(harder);
  expect(c.send({ value: solve(harder) }, 1_500)).toMatchObject({ paces: 12, tried: "leaf" });
});

it("asks a child at an operation's hardest for bigger arithmetic than any level of it holds", () => {
  /** The sum a boost brings a child who has just lit a crate on `skill`'s top level. */
  const top = (skill: string, seed: string) => {
    const levels = { [skill]: 2 };
    let state = zoo.init({
      seats: [{ id: "p1", levels, learner: newLearner() }],
      seed,
      catalog: defaultCatalog,
      skills: [skill],
      mode: "own-level",
      levels,
      settings: {},
    });
    const view = () => zoo.view(state, "p1") as unknown as View;
    for (let i = 0; i < 3; i++) {
      const { index, prompt } = view();
      state = zoo.act(state, "p1", { index, value: solve(prompt) }, 7_000);
    }
    state = zoo.act(state, "p1", { index: view().index, boost: 1 }, 1_000);
    const [a, sign, b] = view().prompt.split(" ");
    return [Number(a), sign, Number(b)] as const;
  };
  // Levels stop at sums to 100 and at tables of 12, whose facts include × 1; many seeds reach the edges.
  for (let n = 0; n < 60; n++) {
    const [a, plus, b] = top("add.within100.carry", `top-${n}`);
    expect([plus, Math.min(a, b) >= 60, a + b <= 200]).toEqual(["+", true, true]);
    const [c, minus, d] = top("sub.within100.borrow", `top-${n}`);
    expect([minus, c > 100, d >= 60, c - d >= 41]).toEqual(["−", true, true, true]);
    const [e, times, f] = top("times.allto10", `top-${n}`);
    const [table, other] = e >= 13 ? [e, f] : [f, e];
    expect([times, table >= 13 && table <= 15, other >= 6 && other <= 9]).toEqual([
      "×",
      true,
      true,
    ]);
    const [g, over, h] = top("div.facts", `top-${n}`);
    expect([over, h >= 13 && h <= 15, g / h >= 6 && g / h <= 9]).toEqual(["÷", true, true]);
  }
  // Alone, the level above the last of the list asks the same.
  const solo = child({ ladder: LADDER, startLevel: 2 });
  solo.light();
  expect(solo.send({ boost: 1 }).prompt).toMatch(/^\d+ ÷ 1[345]$/);
});

/** A race run right to its end by a child who takes every crate: the harder sums, and the usual ones between them. */
function cracker(given: Parameters<typeof child>[0]) {
  const c = child({ course: 56, ...given });
  const harder: string[] = [];
  const usual: string[] = [];
  for (let i = 0; i < 60 && c.view().prompt; i++) {
    if (c.view().pair?.length) c.send({ boost: 1 });
    (c.view().pick ? harder : usual).push(c.view().prompt);
    c.answer(true, STEADY);
  }
  return { harder, usual, signs: harder.map((sum) => sum.split(" ")[1]).slice(0, 4) };
}
const FOUR = ["add.within10", "sub.within10", "times.tables2510", "div.facts"];

// Source: the ask that a child who answers everything right meets harder sums in more than one of the operations being
// practised over one race. A crate is lit by the 3rd, 7th, 11th... answer, so the usual cards alone never vary it.
it("asks a race's harder sums in each practised operation in turn", () => {
  for (const mode of ["own-level", "same-questions"] as const) {
    const signs = (...skills: string[]) => cracker({ mode, skills }).signs;
    const [add, sub, mul, div] = [
      "add.within100.carry",
      "sub.within100.borrow",
      "times.allto10",
      "div.facts",
    ];
    // The first is the operation of the 4th usual card.
    expect(signs(add, sub, mul, div)).toEqual(["÷", "+", "−", "×"]);
    expect(signs(add, sub, mul)).toEqual(["+", "−", "×", "+"]);
    expect(signs(add, sub)).toEqual(["−", "+", "−", "+"]);
    // Two skills of one operation are one turn.
    expect(signs(add, "add.within100.nocarry", sub)).toEqual(["+", "−", "+", "−"]);
  }
});

it("varies the harder sums of a child alone, from the next level of the list and past its last", () => {
  const ladder = [
    [
      { skill: "add.within10", level: 1 },
      { skill: "sub.within10", level: 1 },
    ],
    [
      { skill: "times.allto10", level: 2 },
      { skill: "div.facts", level: 2 },
    ],
  ];
  expect(cracker({ ladder }).signs).toEqual(["×", "÷", "×", "÷"]);
  const past = cracker({ ladder, startLevel: 1 });
  expect(past.signs).toEqual(["÷", "×", "÷", "×"]);
  // Bigger than any table: a 13, 14 or 15 in every one.
  for (const sum of past.harder) expect(sum).toMatch(/\b1[345]\b/);
});

// Without this the operation of every 4th usual card would all but leave the race of a child who takes every crate.
it("asks the usual sum straight after the harder one, right or wrong, so no operation is lost", () => {
  for (const mode of ["own-level", "same-questions"] as const)
    for (const right of [true, false]) {
      const c = child({ mode, skills: FOUR, course: 56 });
      const usual = c.light().prompt;
      expect(c.send({ boost: 1 }).prompt).not.toBe(usual);
      expect(c.answer(right, STEADY).prompt).toBe(usual);
    }
});

it("keeps same-questions children on the same new cards through crates and a vine", () => {
  const mode = "same-questions";
  const plain = child({ mode, skills: FOUR, course: 56 });
  const cards: string[] = [];
  for (let i = 0; i < 12; i++) {
    cards.push(plain.view().prompt);
    plain.answer(true, STEADY);
  }
  expect(cracker({ mode, skills: FOUR }).usual.slice(0, 12)).toEqual(cards);
  const swinging = child({ mode, skills: FOUR, course: 56 });
  const met: string[] = [];
  const missed: string[] = [];
  for (let i = 0; i < 14; i++) {
    if (swinging.view().pair?.length) swinging.send({ boost: 1 });
    const { prompt, pick } = swinging.view();
    // The third miss brings the vine, on a missed sum that has come back.
    if (i === 3) expect(pick).toBe("vine");
    if (i < 3) missed.push(prompt);
    const back = i < 3 ? -1 : missed.indexOf(prompt);
    if (back >= 0) missed.splice(back, 1);
    else if (!pick) met.push(prompt);
    swinging.answer(i > 2, STEADY);
  }
  expect(missed).toEqual([]);
  expect(met).toEqual(cards.slice(0, met.length));
});

// Project rule: a round saved before an update replays by its own rules. These are the cards version 8 dealt.
it("replays a round saved by version 8 with its harder sums in place of the usual ones", () => {
  const { harder, usual } = cracker({ skills: FOUR, legacy: 8 });
  expect(harder.slice(0, 3)).toEqual(["6 ÷ 2", "32 ÷ 4", "14 ÷ 2"]);
  expect(usual.slice(0, 9).join(", ")).toBe(
    "2 + 2, 6 − ? = 3, 6 × 10, 5 + ? = 6, 6 − 1, 2 × 10, 2 + 1, 4 − 2, 10 × 7",
  );
});

// Project rule: frames stay compatible across one deploy, and such a page has nowhere to draw the owl's hints.
it("never hands an older page the owl, whose second crate would otherwise offer it first", () => {
  const c = child({ course: 56 });
  c.light();
  c.send({ fork: false }, 4_000);
  c.light();
  expect(c.view().pair).toEqual(["owl", "acorn"]);
  expect(c.send({ fork: true }, 4_000)).toMatchObject({ pick: "acorn" });
  // Right, and the acorn is at work where the older page shows it.
  expect(c.answer(true)).toMatchObject({ double: true, owl: 0 });
});

// Project rule: frames stay compatible across one deploy. A page from before crates sends a shortcut's choice.
it("takes an older page's shortcut choice as a crate's first boost, and its own card as a pass", () => {
  const took = child({ ladder: LADDER });
  took.light();
  const usual = took.view().prompt;
  expect(took.send({ fork: true }, 4_000)).toMatchObject({ pick: "leaf" });
  expect(took.view().prompt).not.toBe(usual);
  const passed = child({ ladder: LADDER });
  passed.light();
  const kept = passed.view().prompt;
  expect(passed.send({ fork: false }, 4_000)).toMatchObject({ prompt: kept, offerMs: 0 });
  expect(passed.view().pick).toBeUndefined();
});

it("keeps the old rules through every heat of a knockout saved on the 60-pace course", () => {
  const c = child({ course: 60 });
  for (let i = 0; i < 4; i++) c.send({ value: solve(c.view().prompt), field: [] }, 4_000);
  // A shortcut at 10 paces, where the new rules would light a crate.
  expect(c.view()).toMatchObject({ paces: 11, offerMs: 5_000, stones: false });
  expect(c.view().pair).toBeUndefined();
});

it("doubles a vine's harder sum for an armed acorn, and leaves the vine's two paces single", () => {
  const c = child({ course: 56 });
  c.light();
  c.light();
  c.send({ boost: 2 });
  const before = c.answer(true, STEADY).paces;
  c.answer(false);
  c.answer(false);
  expect(c.answer(false)).toMatchObject({ double: true, pair: ["vine"] });
  c.send({ boost: 1 });
  expect(c.answer(true, QUICK)).toMatchObject({ paces: before + 8, double: false });
});

it("charges nothing for a missed harder sum, which comes back later without counting", () => {
  const c = child({ ladder: LADDER, startLevel: 1 });
  c.light();
  const harder = c.send({ boost: 1 }).prompt;
  const missed = c.answer(false);
  expect(missed).toMatchObject({ paces: 6, unsolved: 0, shield: false, crateIn: 3, cracked: [] });
  // No level is lost, and the harder sum is the third card after it.
  expect(sign(missed)).toBe("×");
  c.answer(true, STEADY);
  expect(c.answer(true, STEADY).prompt).toBe(harder);
});

it("lets the leaf shield take the next miss, with the lights left as they are", () => {
  const c = child();
  c.light();
  c.send({ boost: 1 });
  c.answer(true);
  c.sums(2, STEADY);
  expect(c.answer(false)).toMatchObject({ unsolved: 0, shield: false, crateIn: 1 });
  expect(c.answer(false)).toMatchObject({ unsolved: 1, crateIn: 3 });
});

it("counts the next 3 right answers as Zoom for the tortoise, however long they take", () => {
  const c = child();
  c.light();
  expect(c.send({ boost: 2 }).pick).toBe("slow");
  expect(c.answer(true)).toMatchObject({ slow: 3 });
  for (const left of [2, 1, 0])
    expect(c.answer(true, 9_000)).toMatchObject({ boost: 3, slow: left });
  expect(c.answer(true, 9_000)).toMatchObject({ boost: 1 });
});

it("lends the owl for 3 sums and doubles one right answer for the acorn", () => {
  const second = (boost: number) => {
    const c = child();
    c.light();
    c.light();
    c.send({ boost });
    return { c, won: c.answer(true, STEADY) };
  };
  const owl = second(1);
  expect(owl.won.owl).toBe(3);
  expect([1, 2, 3].map(() => owl.c.answer(true, STEADY).owl)).toEqual([2, 1, 0]);
  const acorn = second(2);
  expect(acorn.won.double).toBe(true);
  const before = acorn.won.paces;
  // A miss leaves the acorn waiting.
  expect(acorn.c.answer(false).double).toBe(true);
  expect(acorn.c.answer(true, QUICK)).toMatchObject({ paces: before + 6, double: false });
});

it("leaves a boost still at work out of the next crate", () => {
  const c = child({ course: 56 });
  c.light();
  c.send({ boost: 1 });
  c.answer(true);
  c.light();
  // The leaf has met no miss, so the third crate passes over it.
  expect(c.light()).toMatchObject({ shield: true, pair: ["fireflies", "slow"] });
});

it("offers the vine as the buggy takes hold, with no lights, and a harder sum swings the child free", () => {
  const caught = () => {
    const c = child({ ladder: LADDER });
    c.answer(false);
    c.answer(false);
    expect(c.view().pair).toEqual([]);
    expect(c.answer(false)).toMatchObject({ unsolved: 3, pair: ["vine"], offerMs: 5_000 });
    return c;
  };
  const freed = caught();
  expect(freed.send({ boost: 1 }).pick).toBe("vine");
  // 3 for the harder sum and the vine's 2; a held child's answer has no speed paces.
  expect(freed.answer(true, QUICK)).toMatchObject({ paces: 5, unsolved: 0, tried: "vine" });

  // Passed up, the usual card frees the child for no paces, as before, and the vine is not offered twice.
  const passed = caught();
  passed.send({ boost: 0 });
  expect(passed.answer(true, QUICK)).toMatchObject({ paces: 0, unsolved: 0, pair: [] });
});

it("keeps the child held and the returned sum waiting when the vine's harder sum is missed", () => {
  const c = child({ ladder: LADDER });
  c.answer(false);
  c.answer(false);
  c.answer(false);
  const returned = c.view().prompt;
  c.send({ boost: 1 });
  expect(c.view().prompt).not.toBe(returned);
  expect(c.answer(false)).toMatchObject({ paces: 0, unsolved: 3, pair: [], prompt: returned });
});

it("holds the stepping stones at 20 until a crate's sum is done", () => {
  const c = child({ ladder: LADDER, course: 56 });
  c.sums(3, QUICK);
  c.send({ boost: 1 });
  c.answer(true, QUICK);
  c.answer(true, 9_000);
  c.answer(true, QUICK);
  expect(c.answer(true, QUICK)).toMatchObject({
    paces: 22,
    pair: ["owl", "acorn"],
    stones: false,
  });
  expect(c.answer(true, QUICK)).toMatchObject({ paces: 25, stones: true });
});

it("offers the first and the last in a class the same boosts, and keeps them over a teacher's reload", () => {
  const ctx = { catalog: defaultCatalog, games: { zoo } };
  let s = newHostState("ABC234");
  const run = (e: HostEvent) => {
    s = hostReduce(s, e, ctx).state;
  };
  const knock = (now: number) => {
    for (let slot = 1; slot <= 2; slot++)
      run({
        type: "knock",
        slot,
        now,
        hello: {
          type: "hello",
          protocol: PROTOCOL_VERSION,
          avatar: "🐼",
          nickname: "Swift Panda",
          token: `seat-${slot}`,
          levels: {},
        },
      });
  };
  knock(0);
  run({ type: "admitAll", now: 1 });
  run({
    type: "start",
    seed: "class-race",
    now: 2,
    config: { gameId: "zoo", mode: "same-questions", skills: ["add.within10"], durationMs: 180000 },
  });
  const start = 2 + COUNTDOWN_MS;
  run({ type: "tick", now: start });
  const table = (host: typeof s, slot: number) => {
    const t = host.round?.hosted?.tables.find((t) => t.seats.includes(`p${slot}`));
    if (!t) throw Error("Missing seat");
    return t;
  };
  const see = (slot: number, host = s) =>
    zoo.view(table(host, slot).state, `p${slot}`) as unknown as View;
  let seq = 0;
  let now = start;
  /** Both children move, and the host's page is reloaded after each move. */
  const move = (slot: number, after: number, action: () => Record<string, unknown>) => {
    now += after;
    run({
      type: "action",
      slot,
      now,
      msg: {
        type: "action",
        seq: ++seq,
        roundId: 1,
        tableId: table(s, slot).id,
        action: { index: see(slot).index, ...action() },
      },
    });
    const rebuilt = restoreHost(snapshotHost(s), ctx, now);
    expect([see(1, rebuilt), see(2, rebuilt)]).toEqual([see(1), see(2)]);
  };
  const right = (slot: number, after: number) =>
    move(slot, after, () => ({ value: solve(see(slot).prompt) }));
  const lights = (slot: number, after: number) => {
    for (let i = 0; i < 3; i++) right(slot, after);
    return see(slot);
  };
  // Child 1 takes the leaf and then the owl; child 2 the tortoise and then the acorn.
  const ahead = lights(1, 4_000);
  expect(ahead.pair).toEqual(["leaf", "slow"]);
  move(1, 1_000, () => ({ boost: 1 }));
  expect(see(1).pick).toBe("leaf");
  right(1, 6_000);
  const behind = lights(2, 12_000);
  expect(behind.pair).toEqual(["leaf", "slow"]);
  expect(behind.paces).toBeLessThan(ahead.paces);
  move(2, 1_000, () => ({ boost: 2 }));
  right(2, 6_000);
  expect(lights(1, 6_000).pair).toEqual(["owl", "acorn"]);
  move(1, 1_000, () => ({ boost: 1 }));
  right(1, 6_000);
  expect(lights(2, 6_000).pair).toEqual(["owl", "acorn"]);
  move(2, 1_000, () => ({ boost: 2 }));
  right(2, 6_000);
  expect(see(1)).toMatchObject({ shield: true, owl: 3, cracked: expect.any(Array) });
  expect(see(2)).toMatchObject({ double: true });
  expect(see(1).cracked).toHaveLength(2);
});

it("raises the level by one after two quick answers in a row, and a miss lowers it by one", () => {
  const c = child({ ladder: LADDER });
  expect(sign(c.view())).toBe("+");
  expect(sign(c.answer(true, QUICK))).toBe("+");
  // A slower right answer breaks the run.
  expect(sign(c.answer(true, STEADY))).toBe("+");
  expect(sign(c.answer(true, QUICK))).toBe("+");
  expect(sign(c.answer(true, QUICK))).toBe("×");
  expect(sign(c.answer(true, QUICK))).toBe("×");
  expect(sign(c.answer(true, QUICK))).toBe("÷");
  expect(sign(c.answer(false))).toBe("×");
});

it("starts solo at the chosen level and stops at either end of the levels", () => {
  expect(sign(child({ ladder: LADDER, startLevel: 2 }).view())).toBe("÷");
  const top = child({ ladder: LADDER, startLevel: 2 });
  top.answer(true, QUICK);
  top.answer(true, QUICK);
  expect(sign(top.view())).toBe("÷");
  expect(sign(top.answer(false))).toBe("×");
  const bottom = child({ ladder: LADDER });
  expect(sign(bottom.answer(false))).toBe("+");
});

it("moves a room child's level within the chosen skill: larger sums after two Zooms, smaller after a miss", () => {
  const c = child();
  const early = c.sums(2, QUICK);
  const raised = c.sums(2, QUICK);
  // Already at the skill's second and last level: more Zooms change nothing and one miss takes it back.
  // Slow from here, so the race is still on after the miss.
  const top = c.sums(3, 9_000);
  c.answer(false);
  const lowered = c.sums(5, 9_000);
  expect(Math.max(...early.map(total))).toBeLessThanOrEqual(6);
  expect(Math.max(...raised.map(total), ...top.map(total))).toBeGreaterThan(6);
  expect(Math.max(...lowered.map(total))).toBeLessThanOrEqual(6);
});

it("keeps every level where it is in same-questions mode, however fast the child", () => {
  const c = child({ mode: "same-questions" });
  expect(Math.max(...c.sums(8, QUICK).map(total))).toBeLessThanOrEqual(6);
});

it("asks each of a level's 15 sums once before any comes round again", () => {
  for (const seed of ["a", "b", "c", "d", "e"]) {
    // Sums to 6 from two numbers of at least 1: 15 of them. Slow answers give 24 cards and no climbing.
    const sums = child({ seed }).sums(24, 9_000);
    expect(new Set(sums.slice(0, 15)).size).toBe(15);
  }
});

it("deals missing-number, double and half cards answered with a typed number", () => {
  const skills = ["add.within10", "sub.within10", "times.tables2510", "div.facts"];
  const c = child({ mode: "same-questions", skills });
  const seen = new Map<string, string>();
  for (let i = 0; i < 20; i++) {
    const { prompt, kind } = c.view();
    const next = c.answer(true, STEADY);
    expect(next.boost, prompt).toBeGreaterThan(0);
    const op = prompt.split(" ")[1];
    seen.set(`${kind ?? (prompt.includes("?") ? "missing" : "plain")} ${op}`, prompt);
    expect(next.last).toMatchObject({
      text: prompt,
      solution: solve(prompt),
      ...(kind ? { kind } : {}),
    });
    if (next.paces === 24) break;
  }
  const forms: [string, RegExp][] = [
    ["double +", /^(\d+) \+ \1$/],
    ["double ×", /^2 × \d+$/],
    ["half −", /^\d+ − \d+$/],
    ["half ÷", /^\d+ ÷ 2$/],
  ];
  for (const [form, text] of forms) if (seen.has(form)) expect(seen.get(form)).toMatch(text);
  const names = [...seen.keys()];
  for (const kind of ["plain", "missing", "double", "half"])
    expect(
      names.some((n) => n.startsWith(`${kind} `)),
      kind,
    ).toBe(true);
});

it("replays a round saved by the class race before this one with the same plain sums", () => {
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
  const saved = snapshotHost(s);
  const hosted = saved.state.round?.hosted;
  const table = hosted?.tables[0];
  if (!hosted || !table) throw Error("Missing table");
  hosted.version = 2;
  // Version 2 dealt this seed 1 + 1, 4 + 2, 4 + 1, 5 + 1, 3 + 2 and then 1 + 1 again.
  table.log = [2, 6, 5, 6, 5].map((value, index) => ({
    seat: "p1",
    action: { index, value },
    elapsedMs: 4000,
  }));
  const rebuilt = restoreHost(saved, ctx, 30_000);
  const view = zoo.view(rebuilt.round?.hosted?.tables[0]?.state, "p1");
  expect(view).toMatchObject({ index: 5, paces: 14, prompt: "1 + 1", unsolved: 0 });
});
