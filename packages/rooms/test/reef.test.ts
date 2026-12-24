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
 * Source: the approved Reef Builder plan. A right answer earns the coral shown and the child plants it on a free spot of
 * a 4 by 3 bed. Three or more alike that touch side by side merge where the last was planted: a creature moves in and
 * the other spots come free. All four creatures living there brings a whale. A wrong answer loses that coral and shows
 * the answer; nothing planted is lost. Corals come from shuffled bags of two kinds, three of each; the all mixed setting
 * adds others. A round ends after 4 minutes or when the reef is full. It plays alone and in an arena of 2 to 40, the
 * host judging everything, each child's sums at their own level.
 */

const reef = await loadGame("reef");
type View = {
  n: number;
  prompt: string;
  coral: number;
  holding: boolean;
  cells: number[];
  score: number;
  whales: number;
  merge: { at: number; kind: number; from: number[]; whale: boolean } | null;
  full: boolean;
  last: { text: string; solution: number; ok: boolean; coral: number } | null;
};

/** What a spot holds: nothing, a coral of a kind, or that coral with its creature. */
const EMPTY = 0;
const coral = (kind: number) => kind + 1;
const home = (kind: number) => kind + 5;

function child({ seed = "bed", corals = "calm", level = 0, id = "p1", mode = "own-level" } = {}) {
  let state = reef.init({
    seats: [{ id, levels: { "add.within10": level }, learner: newLearner() }],
    seed,
    catalog: defaultCatalog,
    skills: ["add.within10"],
    mode: mode as "own-level" | "same-questions",
    levels: { "add.within10": 0 },
    settings: { corals },
  });
  const view = () => reef.view(state, id) as unknown as View;
  const act = (action: Record<string, unknown>) => {
    const next = reef.act(state, id, action, 1000);
    const taken = next !== state;
    state = next;
    return taken;
  };
  const answer = (right = true) => {
    const { n, prompt } = view();
    return act({ n, value: (solve(prompt) as number) + (right ? 0 : 1) });
  };
  const plant = (spot: number) => act({ n: view().n, spot });
  return {
    view,
    act,
    answer,
    plant,
    /** Lets corals go by with wrong answers until the wanted kind is next, then earns and plants it. */
    put(kind: number, spot: number) {
      for (let i = 0; view().coral !== kind && i < 200; i++) answer(false);
      expect(view().coral).toBe(kind);
      answer();
      expect(plant(spot)).toBe(true);
    },
    state: () => state,
  };
}

it("holds the coral a right answer earned until it is planted on a free spot", () => {
  const kid = child();
  const { coral: earned, prompt } = kid.view();
  kid.answer();
  expect(kid.view()).toMatchObject({ holding: true, coral: earned });
  expect(kid.view().cells).toEqual(Array(12).fill(EMPTY));
  // Nothing is asked while a coral waits.
  expect(kid.answer()).toBe(false);
  expect(kid.plant(6)).toBe(true);
  expect(kid.view().cells[6]).toBe(coral(earned));
  expect(kid.view()).toMatchObject({ holding: false, n: 1 });
  expect(kid.view().prompt).not.toBe(prompt);
  // A spot is planted once, and only with a coral in hand.
  expect(kid.plant(7)).toBe(false);
  kid.answer();
  expect(kid.plant(6)).toBe(false);
  expect(reef.result(kid.state(), "p1")).toMatchObject({ right: 2, wrong: 0, unit: "creatures" });
});

it("loses the coral of a wrong answer, shows the right one and keeps what is planted", () => {
  const kid = child();
  kid.put(kid.view().coral, 0);
  const before = kid.view();
  kid.answer(false);
  expect(kid.view().holding).toBe(false);
  expect(kid.view().cells).toEqual(before.cells);
  expect(kid.view().n).toBe(before.n + 1);
  expect(kid.view().last).toEqual({
    text: before.prompt,
    solution: solve(before.prompt),
    ok: false,
    coral: before.coral,
  });
});

it("takes a move only for the sum or coral on the screen", () => {
  const kid = child();
  const { n, prompt } = kid.view();
  kid.answer();
  kid.plant(0);
  expect(kid.act({ n, value: solve(prompt) })).toBe(false);
  expect(kid.act({ n, spot: 1 })).toBe(false);
});

/** The coral of each of the next `count` turns, read off the screen by letting them all go by. */
function corals(kid: ReturnType<typeof child>, count: number): number[] {
  return Array.from({ length: count }, () => {
    const next = kid.view().coral;
    kid.answer(false);
    return next;
  });
}
const tally = (bag: number[]) =>
  [0, 1, 2, 3].map((k) => bag.filter((c) => c === k).length).sort((a, b) => b - a);

it("deals shuffled bags of two kinds, three of each", () => {
  const dealt = corals(child(), 120);
  const bags = Array.from({ length: 20 }, (_, i) => dealt.slice(i * 6, i * 6 + 6));
  for (const bag of bags) expect(tally(bag)).toEqual([3, 3, 0, 0]);
  // Shuffled: the order within a bag differs from bag to bag, and every kind turns up.
  expect(new Set(bags.map((b) => b.map((k) => k === b[0]).join())).size).toBeGreaterThan(3);
  expect(new Set(dealt).size).toBe(4);
});

it("adds other kinds to the bags when the corals come all mixed", () => {
  const dealt = corals(child({ corals: "wild" }), 120);
  const bags = Array.from({ length: 20 }, (_, i) => dealt.slice(i * 6, i * 6 + 6));
  // Two kinds still come at least twice each; the other two turns are any kind.
  for (const bag of bags) expect(tally(bag)[1]).toBeGreaterThanOrEqual(2);
  expect(bags.some((b) => tally(b)[2] !== 0)).toBe(true);
});

it.each([
  ["anemones", 0],
  ["sea grass", 1],
  ["sponges", 2],
  ["shells", 3],
])("moves a creature into three %s in a row, where the last was planted", (_, kind) => {
  const kid = child();
  kid.put(kind, 4);
  kid.put(kind, 5);
  expect(kid.view().score).toBe(0);
  kid.put(kind, 6);
  const cells = Array(12).fill(EMPTY);
  cells[6] = home(kind);
  expect(kid.view().cells).toEqual(cells);
  expect(kid.view()).toMatchObject({
    score: 1,
    merge: { at: 6, kind, from: [4, 5], whale: false },
  });
});

it("merges more than three that touch, around a corner too", () => {
  const kid = child();
  for (const spot of [0, 2, 5]) kid.put(1, spot);
  kid.put(1, 1);
  const cells = Array(12).fill(EMPTY);
  cells[1] = home(1);
  expect(kid.view().cells).toEqual(cells);
  expect(kid.view().score).toBe(1);
});

it("does not merge corals that only meet at a corner or across the edge of the bed", () => {
  const kid = child();
  // 3 ends the back row and 4 starts the middle one; 4 and 9 meet at a corner.
  for (const spot of [2, 3, 4, 9]) kid.put(2, spot);
  expect(kid.view().score).toBe(0);
  expect(kid.view().cells.filter((c) => c === coral(2))).toHaveLength(4);
});

it("leaves a coral with its creature out of later merges", () => {
  const kid = child();
  for (const spot of [0, 1, 2]) kid.put(0, spot);
  kid.put(0, 1);
  kid.put(0, 3);
  expect(kid.view().score).toBe(1);
  expect(kid.view().cells.slice(0, 4)).toEqual([EMPTY, coral(0), home(0), coral(0)]);
});

it("brings a whale when all four creatures live in the reef", () => {
  const kid = child();
  const move = (kind: number, spots: number[]) => {
    for (const spot of spots) kid.put(kind, spot);
  };
  move(0, [1, 2, 0]);
  move(1, [2, 3, 1]);
  move(2, [3, 7, 2]);
  expect(kid.view()).toMatchObject({ score: 3, whales: 0 });
  move(3, [7, 6, 3]);
  expect(kid.view()).toMatchObject({ score: 4, whales: 1, merge: { whale: true } });
  // A second clownfish brings no second whale.
  move(0, [4, 5, 8]);
  expect(kid.view()).toMatchObject({ score: 5, whales: 1, merge: { whale: false } });
});

it("ends a child's game when the reef is full", () => {
  const kid = child();
  // Neighbours never match, so nothing merges and every spot stays taken.
  const bed = [0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1];
  for (const [spot, kind] of bed.entries()) {
    expect(reef.finished(kid.state())).toBe(false);
    kid.put(kind, spot);
  }
  expect(kid.view().full).toBe(true);
  expect(reef.finished(kid.state())).toBe(true);
  expect(kid.answer()).toBe(false);
  expect(reef.result(kid.state(), "p1")).toMatchObject({ finished: true, score: 0 });
});

it("asks sums at the child's own level", () => {
  const sums = (level: number) => {
    const kid = child({ level });
    return Array.from({ length: 40 }, () => {
      const s = solve(kid.view().prompt) as number;
      kid.answer(false);
      return s;
    });
  };
  // add.within10 stops at 6 on its first level and at 10 on its second.
  expect(Math.max(...sums(0))).toBeLessThanOrEqual(6);
  expect(Math.max(...sums(1))).toBeGreaterThan(6);
});

it("gives a same-questions class the same sums and the same corals", () => {
  const run = (id: string) => {
    const kid = child({ id, mode: "same-questions" });
    return Array.from({ length: 12 }, () => {
      const { prompt, coral } = kid.view();
      kid.answer(false);
      return `${prompt} ${coral}`;
    });
  };
  expect(run("p2")).toEqual(run("p1"));
});

it("runs a class of 40, the host keeping each child's reef through a reload", () => {
  const ctx = { catalog: defaultCatalog, games: { reef } };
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
    seed: "class-reef",
    now: 2,
    config: { gameId: "reef", mode: "own-level", skills: ["add.within10"], durationMs: 240_000 },
  });
  const start = 2 + COUNTDOWN_MS;
  const table = (slot: number) => {
    const t = s.round?.hosted?.tables.find((t) => t.seats.includes(`p${slot}`));
    if (!t) throw Error("Missing seat");
    return t;
  };
  const view = (slot: number) => reef.view(table(slot).state, `p${slot}`) as unknown as View;
  const seqs: Record<number, number> = {};
  const send = (slot: number, at: number, action: Record<string, unknown>) => {
    seqs[slot] = (seqs[slot] ?? 0) + 1;
    run({
      type: "action",
      slot,
      now: start + at,
      msg: { type: "action", seq: seqs[slot], roundId: 1, tableId: table(slot).id, action },
    });
  };
  /** The test's own count, from the corals it sends where: every planting takes a spot, every merge frees some. */
  const mine = Array.from({ length: 41 }, () => ({ right: 0, creatures: 0 }));
  run({ type: "tick", now: start });
  for (let at = 0; at < 240_000; at += 500) {
    run({ type: "tick", now: start + at });
    for (let slot = 1; slot <= 40; slot++) {
      // Child n acts every 1 to 4 s.
      if (at % (1000 + (slot % 4) * 1000) !== 0) continue;
      const v = view(slot);
      // Every other child stops at nine spots, so some reefs are still open when the time runs out.
      if (v.full || (slot % 2 === 0 && v.cells.filter(Boolean).length >= 9)) continue;
      const k = mine[slot] as (typeof mine)[number];
      if (v.holding) {
        const free = v.cells.flatMap((c, i) => (c ? [] : [i]));
        send(slot, at, { n: v.n, spot: free[(slot + v.n) % free.length] });
        const after = view(slot);
        if (after.merge) k.creatures++;
        expect(after.cells.filter((c) => c > 4)).toHaveLength(k.creatures);
      } else {
        const right = (v.n + slot) % 9 !== 0;
        if (right) k.right++;
        send(slot, at, { n: v.n, value: (solve(v.prompt) as number) + (right ? 0 : 1) });
      }
    }
    // A host reloaded mid-round rebuilds every reef from the saved moves.
    if (at === 100_000) {
      const rebuilt = restoreHost(snapshotHost(s), ctx, start + at);
      expect(currentBoard(rebuilt, ctx)).toEqual(currentBoard(s, ctx));
      for (const t of rebuilt.round?.hosted?.tables ?? [])
        expect(reef.view(t.state, t.seats[0] as string)).toEqual(
          view(Number(t.seats[0]?.slice(1))),
        );
    }
  }
  expect(mine.some((k) => k.creatures > 1)).toBe(true);
  const filled = Array.from({ length: 40 }, (_, i) => view(i + 1).full);
  expect(filled).toContain(true);
  expect(filled).toContain(false);
  run({ type: "tick", now: start + 242_000 });
  const rows = s.lastResults?.results ?? [];
  expect(rows).toHaveLength(40);
  for (let slot = 1; slot <= 40; slot++)
    expect(rows.find((r) => r.id === `p${slot}`)).toMatchObject({
      score: mine[slot]?.creatures,
      right: mine[slot]?.right,
      unit: "creatures",
    });
  expect(rows[0]?.score).toBe(Math.max(...mine.map((k) => k.creatures)));
});
