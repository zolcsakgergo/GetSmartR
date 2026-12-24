import { rngFromString } from "@getsmartr/core";
import * as z from "zod/mini";
import type { GameDriver, HostedInit } from "./driver.ts";
import { dealSum, type Fact } from "./sea-sums.ts";

/** The bed is 4 spots wide and 3 rows deep, numbered along the rows from the back. */
export const COLUMNS = 4;
export const SPOTS = 12;
/** Anemone, sea grass, sponge and shell, in the order their creatures are shown. */
export const KINDS = 4;

/** A spot: 0 empty, 1 to 4 a coral of kind 0 to 3, 5 to 8 that coral with its creature living in it. */
export const coralAt = (cell: number) => (cell ? (cell - 1) % KINDS : -1);
export const lives = (cell: number) => cell > KINDS;

/** The spots that share a side with `i`. */
const beside = (i: number) =>
  [
    i % COLUMNS ? i - 1 : -1,
    i % COLUMNS < COLUMNS - 1 ? i + 1 : -1,
    i - COLUMNS,
    i + COLUMNS,
  ].filter((j) => j >= 0 && j < SPOTS);

/** The corals alike that touch `i` side by side, `i` among them. A coral with a creature in it is left alone. */
function touching(cells: readonly number[], i: number): number[] {
  const group = [i];
  // The list grows as it is walked, so the walk ends when no neighbour is left to join.
  for (const at of group)
    for (const j of beside(at)) if (cells[j] === cells[i] && !group.includes(j)) group.push(j);
  return group;
}

/**
 * Coral number `n` of a deck. Corals come from shuffled bags of six: two kinds, three of each, or with all mixed two of
 * each and two of any kind.
 */
function coral(deck: string, n: number, mixed: boolean): number {
  const rng = rngFromString(`${deck}|bag|${Math.floor(n / 6)}`);
  const a = rng.int(0, KINDS - 1);
  const b = (a + rng.int(1, KINDS - 1)) % KINDS;
  const bag = mixed
    ? [a, a, b, b, rng.int(0, KINDS - 1), rng.int(0, KINDS - 1)]
    : [a, a, a, b, b, b];
  return rng.shuffle(bag)[n % 6] as number;
}

/** In a same-questions arena every child gets the same sums, so the same corals too. */
const deck = ({ mode, seed, seats }: HostedInit) =>
  mode === "same-questions" ? seed : `${seed}|${seats[0]?.id}`;

/** The merge a planting made: where, what, the spots it freed and whether a whale came for it. */
export type Merge = { at: number; kind: number; from: number[]; whale: boolean };

function start(input: HostedInit) {
  const fact = dealSum(input, 0, []);
  return {
    input,
    /** Sums answered and done with; each one uses up one coral, so it numbers the coral too. */
    n: 0,
    fact,
    recent: [fact.text],
    /** A right answer's coral waits here to be planted, and nothing is asked until it is. */
    holding: false,
    cells: Array<number>(SPOTS).fill(0),
    /** Creatures that have moved in. */
    score: 0,
    /** Whales that came, one for each full set of the four creatures living here at once. */
    whales: 0,
    merge: null as Merge | null,
    right: 0,
    wrong: 0,
    last: null as (Fact & { ok: boolean; coral: number }) | null,
  };
}
export type ReefState = ReturnType<typeof start>;

const full = (s: ReefState) => s.cells.every(Boolean);
const mixed = (s: ReefState) => s.input.settings.corals === "wild";
const held = (s: ReefState) => coral(deck(s.input), s.n, mixed(s));

/** The next sum, after the current one and its coral are done with. */
function turn(s: ReefState): ReefState {
  const n = s.n + 1;
  const fact = dealSum(s.input, n, s.recent);
  return { ...s, n, fact, recent: [...s.recent.slice(-5), fact.text], holding: false };
}

function answer(s: ReefState, value: unknown): ReefState {
  const ok = value === s.fact.solution;
  const last = { ...s.fact, ok, coral: held(s) };
  // A wrong answer loses the coral it was asked for and nothing that is planted.
  return ok
    ? { ...s, holding: true, right: s.right + 1, last, merge: null }
    : turn({ ...s, wrong: s.wrong + 1, last, merge: null });
}

function plant(s: ReefState, at: number): ReefState {
  if (s.cells[at] !== 0) return s;
  const kind = held(s);
  const cells = [...s.cells];
  cells[at] = kind + 1;
  const group = touching(cells, at);
  if (group.length < 3) return turn({ ...s, cells, merge: null });
  // Where the last coral went, the creature moves in; the other spots come free.
  for (const j of group) cells[j] = 0;
  cells[at] = kind + 1 + KINDS;
  const sets = Math.min(
    ...Array.from(
      { length: KINDS },
      (_, k) => cells.filter((c) => lives(c) && coralAt(c) === k).length,
    ),
  );
  const whale = sets > s.whales;
  return turn({
    ...s,
    cells,
    score: s.score + 1,
    whales: Math.max(sets, s.whales),
    merge: { at, kind, from: group.filter((j) => j !== at).sort((a, b) => a - b), whale },
  });
}

/** A child's move; the same state comes back when it is not allowed. */
function step(s: ReefState, a: Record<string, unknown>): ReefState {
  if (a.n !== s.n || full(s)) return s;
  if (s.holding) return typeof a.spot === "number" ? plant(s, a.spot) : s;
  return a.value === undefined ? s : answer(s, a.value);
}

export const driver: GameDriver = {
  id: "reef",
  kind: "solo",
  seats: { min: 1, max: 1 },
  actionSchema: z.object({
    n: z.int(),
    value: z.optional(z.int()),
    spot: z.optional(z.int().check(z.gte(0), z.lte(SPOTS - 1))),
  }),
  init: start,
  act: (s, _seat, a) => step(s as ReefState, a),
  view(raw) {
    const s = raw as ReefState;
    return {
      n: s.n,
      prompt: s.fact.text,
      coral: held(s),
      holding: s.holding,
      cells: s.cells,
      score: s.score,
      whales: s.whales,
      merge: s.merge,
      full: full(s),
      last: s.last,
    };
  },
  finished: (s) => full(s as ReefState),
  result(raw) {
    const s = raw as ReefState;
    return {
      score: s.score,
      unit: "creatures",
      right: s.right,
      wrong: s.wrong,
      learner: null,
      finished: full(s),
      tiebreak: null,
    };
  },
};
