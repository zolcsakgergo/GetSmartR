import { rngFromString } from "./prng.ts";

export interface PyramidOptions {
  rows: 3 | 4 | 5;
  min: number;
  max: number;
  /** All values are integral multiples of 1 / denominator. */
  denominator: number;
  x?: boolean;
}

export interface Pyramid {
  /** Rows run from the bottom upwards; values are integer numerators. */
  values: number[][];
  given: boolean[][];
  denominator: number;
  x: number | null;
}

/** A hidden brick is safe only when repeated addition and subtraction recover the whole board. */
export function pyramidSolvable(given: boolean[][]): boolean {
  const known = given.map((row) => [...row]);
  let changed = true;
  while (changed) {
    changed = false;
    for (let r = 1; r < known.length; r++) {
      for (let c = 0; c < (known[r]?.length ?? 0); c++) {
        const top = known[r]?.[c];
        const left = known[r - 1]?.[c];
        const right = known[r - 1]?.[c + 1];
        if (Number(Boolean(top)) + Number(Boolean(left)) + Number(Boolean(right)) !== 2) continue;
        if (!top) (known[r] as boolean[])[c] = true;
        else if (!left) (known[r - 1] as boolean[])[c] = true;
        else (known[r - 1] as boolean[])[c + 1] = true;
        changed = true;
      }
    }
  }
  return known.every((row) => row.every(Boolean));
}

export function generatePyramid(seed: string, options: PyramidOptions): Pyramid {
  const { rows, min, max, denominator } = options;
  if (
    ![3, 4, 5].includes(rows) ||
    !Number.isInteger(min) ||
    !Number.isInteger(max) ||
    min > max ||
    !Number.isInteger(denominator) ||
    denominator < 1 ||
    denominator > 100
  ) {
    throw new RangeError("Invalid pyramid options");
  }
  const rng = rngFromString(seed);
  const values: number[][] = [Array.from({ length: rows }, () => rng.int(min, max))];
  while ((values.at(-1)?.length ?? 0) > 1) {
    const below = values.at(-1) as number[];
    values.push(below.slice(1).map((value, i) => value + (below[i] as number)));
  }
  const given = values.map((row) => row.map(() => true));
  const x = options.x ? rng.int(0, rows - 1) : null;
  if (x !== null) (given[0] as boolean[])[x] = false;
  const candidates = rng.shuffle(values.flatMap((row, r) => row.map((_, c) => ({ r, c }))));
  for (const { r, c } of candidates) {
    if (x !== null && (r === rows - 1 || (r === 0 && c === x))) continue;
    (given[r] as boolean[])[c] = false;
    if (!pyramidSolvable(given)) (given[r] as boolean[])[c] = true;
  }
  return { values, given, denominator, x };
}

export const PYRAMID_PUZZLES = 5;

export interface PyramidState {
  readonly seed: string;
  readonly tier: number;
  /** Puzzles finished so far; the current one is index `done`. */
  readonly done: number;
  /** Which bricks of the current puzzle are known: printed or filled in. */
  readonly known: boolean[][];
  readonly right: number;
  readonly wrong: number;
}

export type PyramidAction = { kind: "fill"; row: number; col: number; value: number };

/** The puzzle options for a difficulty tier (0 to 4) and a puzzle number: taller towers, bigger and then negative numbers, and an x from tier 3. */
export function pyramidOptions(tier: number, n: number): PyramidOptions {
  const max = 5 + 5 * tier;
  return {
    rows: Math.min(5, 3 + (n >> 1)) as 3 | 4 | 5,
    min: tier >= 2 ? -5 * tier : 0,
    max,
    denominator: 1,
    x: tier >= 3,
  };
}

export const pyramidPuzzle = (s: PyramidState): Pyramid =>
  generatePyramid(`${s.seed}|${s.done}`, pyramidOptions(s.tier, s.done));

export function initPyramid(seed: string, tier: number): PyramidState {
  const s = { seed, tier, done: 0, known: [], right: 0, wrong: 0 };
  return { ...s, known: pyramidPuzzle(s).given };
}

export const pyramidOver = (s: PyramidState): boolean => s.done >= PYRAMID_PUZZLES;

/** A right brick scores a point; a wrong one is counted and can be tried again. An illegal move returns the same state. */
export function actPyramid(s: PyramidState, a: PyramidAction): PyramidState {
  if (pyramidOver(s) || !Number.isInteger(a.value) || s.known[a.row]?.[a.col] !== false) return s;
  if (pyramidPuzzle(s).values[a.row]?.[a.col] !== a.value) return { ...s, wrong: s.wrong + 1 };
  const known = s.known.map((row, r) => row.map((k, c) => k || (r === a.row && c === a.col)));
  const next = { ...s, known, right: s.right + 1 };
  if (!known.every((row) => row.every(Boolean))) return next;
  const done = s.done + 1;
  const after = { ...next, done };
  return pyramidOver(after) ? after : { ...after, known: pyramidPuzzle(after).given };
}

/** What the player may see: known bricks only, with the x position, and no hidden value anywhere. */
export function pyramidView(s: PyramidState) {
  const over = pyramidOver(s);
  const p = pyramidPuzzle(s);
  return {
    n: Math.min(s.done + 1, PYRAMID_PUZZLES),
    of: PYRAMID_PUZZLES,
    over,
    x: over ? null : p.x,
    rows: over ? [] : p.values.map((row, r) => row.map((v, c) => (s.known[r]?.[c] ? v : null))),
  };
}
