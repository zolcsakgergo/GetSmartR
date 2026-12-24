import { generateQuestion, type Rng, rngFromString } from "@getsmartr/core";
import * as z from "zod/mini";
import { type GameDriver, GULP, type GulpFish, gulpX, type HostedInit } from "./driver.ts";

/** How fast the fish swim at each setting, against the medium speed. */
const SPEEDS = { slow: 0.7, medium: 1, fast: 1.5 } as const;
/** How far past either side of the water a fish swims before another takes its row. */
const GONE = 0.11;
const LANES = 6;
/** Sums drawn for a child's sea at the start of a round; the numbers to eat and the fish come from these. */
const DRAWS = 240;
const SIGN = { add: "+", sub: "−", mul: "×", div: "÷" } as const;

/** A fish as the host holds it: `v` is what its sum makes, which is never in a view. */
type Fish = GulpFish & { v: number };

/** The child's sums at their own level, listed under what each makes. */
function sums(input: HostedInit, deck: string): Map<number, string[]> {
  const { catalog, mode, seats, skills, levels } = input;
  const own = mode === "same-questions" ? levels : seats[0]?.levels;
  const found = new Map<number, string[]>();
  for (let n = 0; n < DRAWS; n++) {
    const skill = skills[n % skills.length];
    if (!skill) break;
    const q = generateQuestion(catalog, deck, skill, own?.[skill] ?? levels[skill] ?? 0, n);
    if (
      !(q.op === "add" || q.op === "sub" || q.op === "mul" || q.op === "div") ||
      q.answer.kind !== "number"
    )
      throw new RangeError("Big Gulp needs arithmetic");
    const text = `${q.a} ${SIGN[q.op]} ${q.b}`;
    const list = found.get(q.answer.value) ?? [];
    if (!list.includes(text)) found.set(q.answer.value, [...list, text]);
  }
  if (found.size < 2) throw new RangeError("Big Gulp needs arithmetic");
  return found;
}

/** The next number to eat: one that two different sums make, where the level has such a number, and a new one. */
function target(pool: Map<number, string[]>, rng: Rng, before: number | null): number {
  const all = [...pool].filter(([v]) => v !== before);
  const two = all.filter(([, texts]) => texts.length > 1);
  return rng.pick(two.length ? two : all)[0];
}

type Sea = { pool: Map<number, string[]>; deck: string; k: number; target: number };

/**
 * Fish number `id` of a child's sea, beside the fish in `others`. It makes the number while fewer than two of them do,
 * and now and then besides; otherwise it makes a number close by.
 */
function spawn(
  sea: Sea,
  id: number,
  lane: number,
  born: number,
  others: readonly Fish[],
  across: boolean,
): Fish {
  const rng = rngFromString(`${sea.deck}|fish|${id}`);
  const shown = new Set(others.map((f) => f.text));
  const matching = others.filter((f) => f.v === sea.target).length;
  let v = sea.target;
  if (!(matching < 2 || rng.next() < 0.3)) {
    const rest = [...sea.pool.keys()].filter((n) => n !== sea.target);
    const close = rest.filter((n) => Math.abs(n - sea.target) <= 4);
    v = rng.pick(close.length ? close : rest);
  }
  const texts = sea.pool.get(v) as string[];
  const fresh = texts.filter((t) => !shown.has(t));
  const dir = rng.next() < 0.5 ? 1 : -1;
  return {
    id,
    v,
    text: rng.pick(fresh.length ? fresh : texts),
    lane,
    dir,
    // The first six of a number are spread over the water; a newcomer swims in from a side.
    x0: across ? 0.12 + 0.76 * rng.next() : dir > 0 ? -0.1 : 1.1,
    born,
    speed: (0.05 + 0.03 * rng.next()) * sea.k,
    kind: rng.int(0, 4),
  };
}

/** Six new fish, one in each row, numbered from `from`. */
function school(sea: Sea, from: number, born: number): Fish[] {
  const fish: Fish[] = [];
  for (let lane = 0; lane < LANES; lane++)
    fish.push(spawn(sea, from + lane, lane, born, fish, true));
  return fish;
}

function start(input: HostedInit) {
  const seat = input.seats[0];
  if (!seat) throw new RangeError("Big Gulp needs a child");
  const deck = input.mode === "same-questions" ? input.seed : `${input.seed}|${seat.id}`;
  const pool = sums(input, deck);
  const speed = input.settings.swim;
  const k = SPEEDS[speed === "slow" || speed === "fast" ? speed : "medium"];
  const rng = rngFromString(`${deck}|number|0`);
  const sea: Sea = { pool, deck, k, target: target(pool, rng, null) };
  return {
    sea,
    fish: school(sea, 0, 0),
    /** The number of the next fish. */
    next: LANES,
    /** Numbers eaten so far in this run of `GULP.run`. */
    run: 0,
    /** How many numbers the child has been given after the first. */
    turn: 0,
    score: 0,
    /** Wrong fish in a row, which lengthen the dizziness. */
    miss: 0,
    dizzyUntil: 0,
    wrong: 0,
    last: null as { id: number; text: string; value: number; ok: boolean } | null,
  };
}
export type GulpState = ReturnType<typeof start>;

/** When a fish has swum out of the water, in ms into the round. */
const leaves = (f: Fish) => f.born + (1000 * (f.dir > 0 ? 1 + GONE - f.x0 : f.x0 + GONE)) / f.speed;

/** The state with every fish gone by `at` replaced, earliest first; the same object when none has gone. */
function advance(state: GulpState, at: number): GulpState {
  let s = state;
  for (;;) {
    const gone = s.fish.reduce((a, b) => (leaves(b) < leaves(a) ? b : a));
    const when = leaves(gone);
    if (!(when <= at)) return s;
    const others = s.fish.filter((f) => f !== gone);
    const next = spawn(s.sea, s.next, gone.lane, Math.round(when), others, false);
    s = { ...s, next: s.next + 1, fish: s.fish.map((f) => (f === gone ? next : f)) };
  }
}

/** A child's tap on a fish at `a.at` ms into the round; the same state comes back when it is not allowed then. */
function eat(raw: GulpState, a: Record<string, unknown>): GulpState {
  const at = Number(a.at);
  const s = advance(raw, at);
  const bit = s.fish.find((f) => f.id === a.id);
  if (!bit || at < s.dizzyUntil || Math.abs(gulpX(bit, at) - 0.5) > 0.5 + GONE) return raw;
  const ok = bit.v === s.sea.target;
  const last = { id: bit.id, text: bit.text, value: bit.v, ok };
  const others = s.fish.filter((f) => f !== bit);
  const swapped = (sea: Sea) => {
    const next = spawn(sea, s.next, bit.lane, at, others, false);
    return { next: s.next + 1, fish: s.fish.map((f) => (f === bit ? next : f)) };
  };
  if (!ok)
    return {
      ...s,
      ...swapped(s.sea),
      miss: s.miss + 1,
      dizzyUntil: at + Math.min(8000, 2000 + 2000 * s.miss),
      wrong: s.wrong + 1,
      last,
    };
  const eaten = { ...s, score: s.score + 1, miss: 0, last };
  if (s.run + 1 < GULP.run) return { ...eaten, ...swapped(s.sea), run: s.run + 1 };
  const turn = s.turn + 1;
  const rng = rngFromString(`${s.sea.deck}|number|${turn}`);
  const sea = { ...s.sea, target: target(s.sea.pool, rng, s.sea.target) };
  return { ...eaten, sea, turn, run: 0, fish: school(sea, s.next, at), next: s.next + LANES };
}

const sizeOf = (eaten: number) => GULP.sizes.filter((n) => eaten >= n).length - 1;

export const driver: GameDriver = {
  id: "gulp",
  kind: "solo",
  seats: { min: 1, max: 1 },
  actionSchema: z.object({ id: z.int() }),
  init: start,
  stamp: (_state, a, _tables, at) => ({ ...a, at: at ?? 0 }),
  act: (s, _seat, a) => eat(s as GulpState, a),
  tick: (s, at) => advance(s as GulpState, at),
  view(raw) {
    const s = raw as GulpState;
    return {
      n: s.sea.target,
      run: s.run,
      score: s.score,
      size: sizeOf(s.score),
      // Named one by one: what a sum makes stays with the host.
      fish: s.fish.map(({ v: _, ...f }) => f),
      dizzyUntil: s.dizzyUntil,
      wrong: s.wrong,
      last: s.last,
    };
  },
  // The round's clock ends the game.
  finished: () => false,
  result(raw) {
    const s = raw as GulpState;
    return {
      score: s.score,
      unit: "points",
      right: s.score,
      wrong: s.wrong,
      learner: null,
      finished: false,
      tiebreak: null,
    };
  },
};
