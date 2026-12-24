import { defaultCatalog, newLearner } from "@getsmartr/core";
import { expect, it } from "vitest";
import {
  COUNTDOWN_MS,
  currentBoard,
  type GulpFish,
  gulpX,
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
 * Source: the approved Big Gulp plan. The child is told a number and eats the fish whose sums make it, with nothing to
 * type. Six fish swim, two of them matching where possible. Four eaten brings a new number. A turtle at 4 eaten, a
 * shark at 10, a whale at 20. A wrong fish puffs up, shows its real answer and leaves the child dizzy for 2 s, plus
 * 2 s for each miss in a row, up to 8. Everyone has their own sea and most eaten wins. The default speed is medium. It
 * plays alone and in an arena of 2 to 40, the host judging and timing everything, sums at each child's own level.
 */

const gulp = await loadGame("gulp");
type View = {
  n: number;
  run: number;
  score: number;
  size: number;
  fish: GulpFish[];
  dizzyUntil: number;
  wrong: number;
  last: { id: number; text: string; value: number; ok: boolean } | null;
};

const onScreen = (f: GulpFish, at: number) => gulpX(f, at) > 0 && gulpX(f, at) < 1;
const right = (v: View, f: GulpFish) => solve(f.text) === v.n;

function child({ seed = "reef", swim = "medium", level = 0, skills = ["add.within10"] } = {}) {
  let state = gulp.init({
    seats: [{ id: "p1", levels: { "add.within10": level }, learner: newLearner() }],
    seed,
    catalog: defaultCatalog,
    skills,
    mode: "own-level",
    levels: {},
    settings: { swim },
  });
  const view = () => gulp.view(state, "p1") as unknown as View;
  const tap = (id: number, at: number) => {
    const next = gulp.act(state, "p1", gulp.stamp?.(state, { id }, [], at) ?? {}, 1000);
    const taken = next !== state;
    state = next;
    return taken;
  };
  return {
    view,
    tap,
    /** Taps a fish that makes the number, or one that does not. */
    eat(at: number, ok = true) {
      const v = view();
      const f = v.fish.find((f) => right(v, f) === ok) as GulpFish;
      return tap(f.id, at);
    },
    tick(at: number) {
      state = gulp.tick?.(state, at) ?? state;
      return view();
    },
    state: () => state,
  };
}

it("starts with six fish in six rows, two or more making the number, and never says what a sum makes", () => {
  for (let i = 0; i < 30; i++) {
    const v = child({ seed: `sea-${i}` }).view();
    expect(v.fish.map((f) => f.lane).sort()).toEqual([0, 1, 2, 3, 4, 5]);
    expect(v.fish.filter((f) => right(v, f)).length).toBeGreaterThanOrEqual(2);
    expect(v.fish.some((f) => !right(v, f))).toBe(true);
    for (const f of v.fish)
      expect(Object.keys(f).sort()).toEqual(
        ["born", "dir", "id", "kind", "lane", "speed", "text", "x0"].sort(),
      );
  }
});

it("eats a matching fish, puts another in its row and brings a new number after four", () => {
  const kid = child();
  const first = kid.view().n;
  for (let i = 1; i <= 3; i++) {
    const before = kid.view();
    const f = before.fish.find((f) => right(before, f)) as GulpFish;
    expect(kid.tap(f.id, i * 100)).toBe(true);
    const v = kid.view();
    expect(v).toMatchObject({ n: first, score: i, run: i });
    expect(v.last).toEqual({ id: f.id, text: f.text, value: first, ok: true });
    expect(v.fish.map((x) => x.id)).not.toContain(f.id);
    expect(v.fish).toHaveLength(6);
    expect(v.fish.filter((x) => right(v, x)).length).toBeGreaterThanOrEqual(2);
    // The same fish is not eaten twice.
    expect(kid.tap(f.id, i * 100 + 50)).toBe(false);
  }
  kid.eat(400);
  const v = kid.view();
  expect(v).toMatchObject({ score: 4, run: 0 });
  expect(v.n).not.toBe(first);
  expect(v.fish.every((f) => f.born === 400)).toBe(true);
  expect(v.fish.filter((f) => right(v, f)).length).toBeGreaterThanOrEqual(2);
});

it("grows into a turtle at 4 eaten, a shark at 10 and a whale at 20", () => {
  const kid = child();
  const sizes: number[] = [];
  for (let i = 1; i <= 21; i++) {
    kid.eat(i * 100);
    sizes.push(kid.view().size);
  }
  expect(sizes).toEqual([0, 0, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3]);
  expect(gulp.result(kid.state(), "p1")).toMatchObject({ score: 21, unit: "points", right: 21 });
});

it("shows a wrong fish's real answer and keeps the child dizzy 2, 4, 6, 8 and then 8 seconds", () => {
  const kid = child();
  let at = 100;
  for (const seconds of [2, 4, 6, 8, 8]) {
    const v = kid.view();
    const f = v.fish.find((f) => !right(v, f)) as GulpFish;
    expect(kid.tap(f.id, at)).toBe(true);
    expect(kid.view().last).toEqual({
      id: f.id,
      text: f.text,
      value: solve(f.text),
      ok: false,
    });
    expect(kid.view()).toMatchObject({ score: 0, dizzyUntil: at + seconds * 1000 });
    // Nothing is eaten while dizzy.
    expect(kid.eat(at + seconds * 1000 - 1)).toBe(false);
    at += seconds * 1000;
  }
  expect(gulp.result(kid.state(), "p1")).toMatchObject({ right: 0, wrong: 5 });
  // A right fish ends the row of misses.
  expect(kid.eat(at)).toBe(true);
  kid.eat(at + 100, false);
  expect(kid.view().dizzyUntil).toBe(at + 2100);
});

it.each([
  ["slow", 0.035, 0.056],
  ["medium", 0.05, 0.08],
  ["fast", 0.075, 0.12],
])("swims at %s speed, %f to %f of the water a second", (swim, low, high) => {
  const speeds = Array.from({ length: 10 }, (_, i) =>
    child({ seed: `speed-${i}`, swim }).view(),
  ).flatMap((v) => v.fish.map((f) => f.speed));
  expect(Math.min(...speeds)).toBeGreaterThanOrEqual(low);
  expect(Math.max(...speeds)).toBeLessThanOrEqual(high);
});

it("replaces each fish that swims off, the same way however often the clock is read", () => {
  const often = child();
  const once = child();
  for (let at = 0; at <= 60_000; at += 250) {
    const v = often.tick(at);
    expect(v.fish.map((f) => f.lane).sort()).toEqual([0, 1, 2, 3, 4, 5]);
    for (const f of v.fish) {
      expect(gulpX(f, at)).toBeGreaterThan(-0.12);
      expect(gulpX(f, at)).toBeLessThan(1.12);
    }
  }
  expect(once.tick(60_000)).toEqual(often.view());
  expect(often.view().fish.every((f) => f.born > 0)).toBe(true);
});

it("asks sums at the child's own level", () => {
  const made = (level: number) =>
    Array.from({ length: 20 }, (_, i) => child({ seed: `level-${i}`, level }).view()).flatMap((v) =>
      v.fish.map((f) => solve(f.text)),
    );
  // add.within10 stops at 6 on its first level and at 10 on its second.
  expect(Math.max(...made(0))).toBeLessThanOrEqual(6);
  expect(Math.max(...made(1))).toBeGreaterThan(6);
});

it("makes numbers from whichever operations the host chose", () => {
  const signs = new Set<string>();
  for (let i = 0; i < 10; i++) {
    const v = child({ seed: `ops-${i}`, skills: ["times.allto10", "div.facts"] }).view();
    expect(v.fish.filter((f) => right(v, f)).length).toBeGreaterThanOrEqual(2);
    for (const f of v.fish) signs.add(f.text.split(" ")[1] as string);
  }
  expect([...signs].sort()).toEqual(["×", "÷"]);
});

it("runs a class of 40, each in a sea of their own, with the host counting what each eats", () => {
  const ctx = { catalog: defaultCatalog, games: { gulp } };
  let s = newHostState("ABC234");
  const run = (e: HostEvent) => {
    const step = hostReduce(s, e, ctx);
    s = step.state;
    return step.effects;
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
    config: { gameId: "gulp", mode: "own-level", skills: ["add.within10"], durationMs: 120_000 },
  });
  const start = 2 + COUNTDOWN_MS;
  const table = (slot: number) => {
    const t = s.round?.hosted?.tables.find((t) => t.seats.includes(`p${slot}`));
    if (!t) throw Error("Missing seat");
    return t;
  };
  const view = (slot: number) => gulp.view(table(slot).state, `p${slot}`) as unknown as View;
  run({ type: "tick", now: start });
  expect(new Set(Array.from({ length: 40 }, (_, i) => JSON.stringify(view(i + 1).fish))).size).toBe(
    40,
  );
  const seqs: Record<number, number> = {};
  /** The test's own count of what each child has eaten. */
  const mine = Array.from({ length: 41 }, () => 0);
  let passing = 0;
  for (let at = 250; at < 120_000; at += 250) {
    // A tick that moves a table sends a view to that child and to no other.
    for (const e of run({ type: "tick", now: start + at }))
      if (e.type === "send" && e.msg.type === "view") {
        expect(e.msg.tableId).toBe(table(e.to as number).id);
        passing++;
      }
    for (let slot = 1; slot <= 40; slot++) {
      // Child n taps every 1 to 4 s and now and then picks a wrong fish.
      if (at % (1000 + (slot % 4) * 1000) !== 0) continue;
      const v = view(slot);
      if (at < v.dizzyUntil) continue;
      const ok = (at / 250 + slot) % 9 !== 0;
      const f = v.fish.find((f) => onScreen(f, at) && right(v, f) === ok);
      if (!f) continue;
      const seq = (seqs[slot] ?? 0) + 1;
      seqs[slot] = seq;
      run({
        type: "action",
        slot,
        now: start + at,
        msg: {
          type: "action",
          seq,
          roundId: 1,
          tableId: table(slot).id,
          action: { id: f.id },
        },
      });
      mine[slot] = (mine[slot] ?? 0) + Number(ok);
      expect(view(slot).score).toBe(mine[slot]);
    }
    // A host reloaded mid-round rebuilds every sea from the saved taps and its own clock.
    if (at === 60_000) {
      const rebuilt = restoreHost(snapshotHost(s), ctx, start + at);
      expect(currentBoard(rebuilt, ctx)).toEqual(currentBoard(s, ctx));
      const later = hostReduce(rebuilt, { type: "tick", now: start + at }, ctx).state;
      for (const t of later.round?.hosted?.tables ?? [])
        expect(gulp.view(t.state, t.seats[0] as string)).toEqual(
          view(Number(t.seats[0]?.slice(1))),
        );
    }
  }
  expect(passing).toBeGreaterThan(40);
  expect(Math.max(...mine)).toBeGreaterThanOrEqual(20);
  run({ type: "tick", now: start + 122_000 });
  const rows = s.lastResults?.results ?? [];
  expect(rows).toHaveLength(40);
  for (let slot = 1; slot <= 40; slot++)
    expect(rows.find((r) => r.id === `p${slot}`)?.score).toBe(mine[slot]);
  expect(rows[0]?.score).toBe(Math.max(...mine));
});
