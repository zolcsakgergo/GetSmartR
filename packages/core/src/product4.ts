import { rngFromString } from "./prng.ts";
import type { TableGame } from "./tablegame.ts";

/**
 * Product Four: two seats share two clips on a strip of factors. A move puts one clip on another factor, and the
 * mover names the product of the two clips by tapping its square on a 6 x 6 grid of products. A right answer
 * claims the square, a wrong one passes the turn (the clip stays where it was put). Four in a row wins.
 * Everything is on the table for both seats, so there is no private view.
 */
export const P4_SIZE = 6;
export const P4_RUN = 4;
export const P4_WIN_POINTS = 3;

export interface Product4Config {
  seats: readonly [string, string];
  seed: string;
  /** Factors -9 to 9 (without 0) instead of 1 to 9, for grades 6 to 8. */
  negatives?: boolean;
}
export interface Product4State {
  config: Product4Config;
  factors: number[];
  /** The 36 products, shuffled by the seed. */
  grid: number[];
  owner: (string | null)[];
  clips: [number, number];
  turn: string | null;
  /** Who made four in a row, when someone did. */
  line: { seat: string; squares: number[] } | null;
  finished: boolean;
  right: Record<string, number>;
  wrong: Record<string, number>;
}
export type Product4Action =
  { type: "move"; clip: 0 | 1; to: number; square: number } | { type: "pass" };
export interface Product4Legal {
  clip: 0 | 1;
  to: number;
}
export type Product4View = Omit<Product4State, "config"> & {
  seats: readonly [string, string];
  you: string;
  negatives: boolean;
  /** The moves open to the viewer: empty unless it is their turn. */
  legal: readonly Product4Legal[];
};
export interface Product4Result {
  seat: string;
  /** 3 for a win, 1 for a draw, 0 for a loss. */
  points: number;
  squares: number;
}

const DIRS = [
  [1, 0],
  [0, 1],
  [1, 1],
  [1, -1],
] as const;

function range(lo: number, hi: number): number[] {
  return Array.from({ length: hi - lo + 1 }, (_, i) => lo + i);
}

/** The squares of the longest unbroken run of `seat` through square `at`, in one direction. */
function runThrough(owner: readonly (string | null)[], at: number, seat: string): number[] {
  const row = Math.floor(at / P4_SIZE);
  const col = at % P4_SIZE;
  let best: number[] = [];
  for (const [dr, dc] of DIRS) {
    const cells = [at];
    for (const sign of [1, -1]) {
      for (let k = 1; k < P4_SIZE; k++) {
        const r = row + dr * k * sign;
        const c = col + dc * k * sign;
        if (r < 0 || r >= P4_SIZE || c < 0 || c >= P4_SIZE || owner[r * P4_SIZE + c] !== seat)
          break;
        cells.push(r * P4_SIZE + c);
      }
    }
    if (cells.length > best.length) best = cells;
  }
  return best;
}

const other = (s: Product4State, seat: string) =>
  s.config.seats[0] === seat ? s.config.seats[1] : s.config.seats[0];

const productOf = (s: Product4State, clip: 0 | 1, to: number) =>
  to * (s.clips[clip === 0 ? 1 : 0] as number);

/** Every move whose product square is still free: the clip goes to another factor. */
function moves(s: Product4State): Product4Legal[] {
  const out: Product4Legal[] = [];
  for (const clip of [0, 1] as const)
    for (const to of s.factors) {
      if (to === s.clips[clip]) continue;
      const at = s.grid.indexOf(productOf(s, clip, to));
      if (at >= 0 && s.owner[at] === null) out.push({ clip, to });
    }
  return out;
}

/** Hands the turn on. The clips are shared, so when no free square can be reached the game is over for both seats. */
function advance(s: Product4State, mover: string): Product4State {
  return s.line || moves(s).length === 0
    ? { ...s, turn: null, finished: true }
    : { ...s, turn: other(s, mover) };
}

export function product4Squares(s: Product4State, seat: string): number {
  return s.owner.filter((o) => o === seat).length;
}

/** Four in a row wins; otherwise the seat with more squares. A tie gives each one point. */
export function product4Results(s: Product4State): Product4Result[] {
  const [a, b] = s.config.seats;
  const count = [product4Squares(s, a), product4Squares(s, b)];
  const won = s.line
    ? s.line.seat === a
      ? 0
      : 1
    : count[0] === count[1]
      ? -1
      : (count[0] as number) > (count[1] as number)
        ? 0
        : 1;
  return [a, b].map((seat, i) => ({
    seat,
    squares: count[i] as number,
    points: won < 0 ? 1 : won === i ? P4_WIN_POINTS : 0,
  }));
}

export const product4: TableGame<
  Product4Config,
  Product4State,
  Product4Action,
  Product4View,
  Product4View,
  Product4Result[],
  Product4Legal
> = {
  init(config) {
    if (new Set(config.seats).size !== 2)
      throw new RangeError("Product Four takes two distinct seats");
    const rng = rngFromString(`${config.seed}|product4`);
    const factors = config.negatives ? [...range(-9, -1), ...range(1, 9)] : range(1, 9);
    const products = [...new Set(factors.flatMap((a) => factors.map((b) => a * b)))].sort(
      (x, y) => x - y,
    );
    const grid = rng.shuffle(products).slice(0, P4_SIZE ** 2);
    return {
      config,
      factors,
      grid,
      owner: grid.map(() => null),
      clips: [factors[0] as number, factors[factors.length - 1] as number],
      turn: config.seats[0],
      line: null,
      finished: false,
      right: { [config.seats[0]]: 0, [config.seats[1]]: 0 },
      wrong: { [config.seats[0]]: 0, [config.seats[1]]: 0 },
    };
  },
  legal: (s, seat) => (s.turn === seat && !s.finished ? moves(s) : []),
  act(s, seat, action) {
    if (s.finished || s.turn !== seat) return s;
    if (action.type === "pass") return advance(s, seat);
    const { clip, to, square } = action;
    if ((clip !== 0 && clip !== 1) || !s.factors.includes(to) || to === s.clips[clip]) return s;
    const at = s.grid.indexOf(productOf(s, clip, to));
    if (at < 0 || s.owner[at] !== null) return s;
    const clips: [number, number] = clip === 0 ? [to, s.clips[1]] : [s.clips[0], to];
    if (square !== at) {
      return advance(
        { ...s, clips, wrong: { ...s.wrong, [seat]: (s.wrong[seat] ?? 0) + 1 } },
        seat,
      );
    }
    const owner = s.owner.map((o, i) => (i === at ? seat : o));
    const run = runThrough(owner, at, seat);
    return advance(
      {
        ...s,
        clips,
        owner,
        right: { ...s.right, [seat]: (s.right[seat] ?? 0) + 1 },
        line: run.length >= P4_RUN ? { seat, squares: run } : null,
      },
      seat,
    );
  },
  view: (s, seat) => {
    const { config, ...rest } = s;
    return {
      ...rest,
      seats: config.seats,
      you: seat,
      negatives: config.negatives === true,
      legal: product4.legal(s, seat),
    };
  },
  publicView: (s) => product4.view(s, ""),
  result: (s) => (s.finished ? product4Results(s) : null),
};

/**
 * The computer's move for the seat whose turn it is, always with the right square: it takes a winning square, then
 * blocks the other seat's, then prefers the longest line of its own and the one that breaks the other's.
 */
export function product4Computer(s: Product4State): Product4Action {
  const seat = s.turn as string;
  const foe = other(s, seat);
  const rng = rngFromString(
    `${s.config.seed}|computer|${s.owner.filter(Boolean).length}|${s.clips.join()}`,
  );
  let best: { move: Product4Legal; square: number; value: number } | null = null;
  for (const move of moves(s)) {
    const square = s.grid.indexOf(productOf(s, move.clip, move.to));
    const mine = runThrough(
      s.owner.map((o, i) => (i === square ? seat : o)),
      square,
      seat,
    ).length;
    const theirs = runThrough(
      s.owner.map((o, i) => (i === square ? foe : o)),
      square,
      foe,
    ).length;
    const value =
      (mine >= P4_RUN ? 1000 : theirs >= P4_RUN ? 500 : mine * 10 + theirs * 8) + rng.next();
    if (!best || value > best.value) best = { move, square, value };
  }
  return best ? { type: "move", ...best.move, square: best.square } : { type: "pass" };
}
