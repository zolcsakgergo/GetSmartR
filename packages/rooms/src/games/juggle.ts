import * as z from "zod/mini";
import type { GameDriver, HostedInit } from "./driver.ts";
import { type Fact, sumCard } from "./sea-sums.ts";

/** How long a ball takes to sink from the top at each speed, before any throw. */
const SINK_MS = { slow: 32_000, medium: 25_000, fast: 18_000 } as const;
/** Each throw makes balls sink this much sooner, down to `FASTEST` of the starting time. */
const QUICKER = 0.008;
const FASTEST = 0.6;
const INK_MS = 1500;
const MOST = 6;
/** Balls take the middle of the water first. */
const LANES = [2, 3, 1, 4, 0, 5];
/** Where the three balls of the start are, 1 being the top. */
const START = [0.95, 0.75, 0.55];
/**
 * An answer that reaches the host this soon after its ball landed was right when it was typed: it costs no ink, so a
 * slow connection is not punished.
 */
const LATE_MS = 1000;

type Ball = {
  id: number;
  lane: number;
  /** Height at the state's `at`: 1 at the top, 0 where it lands. */
  h: number;
  text: string;
  solution: number;
  /** The ink showed this ball's answer, so throwing it pays nothing. */
  shown: boolean;
};

type State = {
  input: HostedInit;
  /** Host time since the round's start at which the heights hold. */
  at: number;
  balls: Ball[];
  /** Sums dealt so far, which numbers the next. */
  made: number;
  throws: number;
  inkUntil: number;
  score: number;
  right: number;
  wrong: number;
  best: number;
  /** The child's latest answer: what was typed, and the sum it threw or, after a miss, the one now shown. */
  move: (Fact & { value: number; ok: boolean; got: number; lane: number }) | null;
  /** Balls the crab has carried off, and the latest few of them. */
  taken: number;
  gone: (Fact & { id: number; lane: number; at: number })[];
};
export type JuggleState = State;

const sinkMs = (s: State) => {
  const speed = s.input.settings.sink;
  const full = SINK_MS[speed === "slow" || speed === "fast" ? speed : "medium"];
  return full * Math.max(FASTEST, 1 - s.throws * QUICKER);
};

/**
 * A sum whose answer no ball in the air has. A small level runs out of different answers before six balls do, and
 * then the next level up is used.
 */
function deal(input: HostedInit, n: number, air: readonly Ball[], thrown?: string): Fact {
  const { catalog, mode, seats, seed, skills, levels } = input;
  const seat = seats[0];
  if (!seat || !skills.length) throw new RangeError("Octo Juggle needs arithmetic");
  const own = mode === "same-questions" ? levels : seat.levels;
  const deck = mode === "same-questions" ? seed : `${seed}|${seat.id}`;
  let sum: Fact | undefined;
  for (let up = 0; up < 3; up++)
    for (let draw = 0; draw < 24; draw++) {
      const skill = skills[(n + draw) % skills.length] as string;
      const top = (catalog.byId.get(skill)?.levels.length ?? 1) - 1;
      const level = Math.min(top, (own[skill] ?? levels[skill] ?? 0) + up);
      sum = sumCard(catalog, deck, skill, level, n + draw * 1000 + up * 100_000);
      const { text, solution } = sum;
      if (text !== thrown && !air.some((b) => b.solution === solution)) return sum;
    }
  return sum as Fact;
}

/** One more ball, at height `h`, in a free lane; `thrown` is the sum just answered, which it may not repeat. */
function add(s: State, h: number, thrown?: string): State {
  const lane = LANES.find((l) => !s.balls.some((b) => b.lane === l));
  if (lane === undefined) return s;
  const ball = { id: s.made, lane, h, shown: false, ...deal(s.input, s.made, s.balls, thrown) };
  const balls = [...s.balls, ball];
  return { ...s, balls, made: s.made + 1, best: Math.max(s.best, balls.length) };
}

function start(input: HostedInit): State {
  let s: State = {
    input,
    at: 0,
    balls: [],
    made: 0,
    throws: 0,
    inkUntil: 0,
    score: 0,
    right: 0,
    wrong: 0,
    best: 0,
    move: null,
    taken: 0,
    gone: [],
  };
  for (const h of START) s = add(s, h);
  return s;
}

/** Every ball `ms` lower. */
const sunk = (s: State, ms: number): State => ({
  ...s,
  at: s.at + ms,
  balls: s.balls.map((b) => ({ ...b, h: b.h - ms / sinkMs(s) })),
});

/**
 * The state with every ball that has landed by `at` carried off. When none has, the same object comes back, so the
 * host sends nothing: a child's screen lets the balls sink by itself.
 */
function drop(state: State, at: number): State {
  let s = state;
  for (;;) {
    const low = s.balls.reduce((a, b) => (b.h < a.h ? b : a));
    const lands = s.at + low.h * sinkMs(s);
    if (lands > at) return s;
    s = sunk(s, lands - s.at);
    s = {
      ...s,
      balls: s.balls.filter((b) => b.id !== low.id),
      taken: s.taken + 1,
      gone: [
        ...s.gone.slice(-5),
        { id: low.id, lane: low.lane, text: low.text, solution: low.solution, at: lands },
      ],
    };
    if (!s.balls.length) s = add(s, 1);
  }
}

/** A child's answer at `a.at` ms into the round; the same state comes back when it is not taken. */
function step(raw: State, a: Record<string, unknown>): State {
  const at = Math.max(raw.at, Number(a.at));
  const value = a.value as number;
  if (at < raw.inkUntil) return raw;
  const dropped = drop(raw, at);
  const s = sunk(dropped, at - dropped.at);
  const low = [...s.balls].sort((x, y) => x.h - y.h);
  const ball = low.find((b) => b.solution === value);
  if (!ball) {
    if (s.gone.some((g) => g.solution === value && at - g.at < LATE_MS)) return raw;
    const worst = low[0] as Ball;
    return {
      ...s,
      wrong: s.wrong + 1,
      inkUntil: at + INK_MS,
      balls: s.balls.map((b) => (b.id === worst.id ? { ...b, shown: true } : b)),
      move: {
        text: worst.text,
        solution: worst.solution,
        value,
        ok: false,
        got: 0,
        lane: worst.lane,
      },
    };
  }
  const got = ball.shown ? 0 : s.balls.length;
  const others = s.balls.filter((b) => b.id !== ball.id);
  const next = { ...ball, h: 1, shown: false, ...deal(s.input, s.made, others, ball.text) };
  const thrown: State = {
    ...s,
    balls: s.balls.map((b) => (b.id === ball.id ? next : b)),
    made: s.made + 1,
    throws: s.throws + 1,
    score: s.score + got,
    right: s.right + 1,
    move: { text: ball.text, solution: ball.solution, value, ok: true, got, lane: ball.lane },
  };
  return thrown.throws % 3 === 0 && thrown.balls.length < MOST ? add(thrown, 1, ball.text) : thrown;
}

export const driver: GameDriver = {
  id: "juggle",
  kind: "solo",
  seats: { min: 1, max: 1 },
  actionSchema: z.object({ value: z.int() }),
  init: start,
  stamp: (_state, a, _tables, at) => ({ ...a, at: at ?? 0 }),
  act: (s, _seat, a) => step(s as State, a),
  tick: (s, at) => drop(s as State, at),
  view(raw) {
    const s = raw as State;
    return {
      at: s.at,
      sink: sinkMs(s),
      ink: s.inkUntil,
      balls: s.balls.map(({ id, lane, h, text, solution, shown }) => ({
        id,
        lane,
        h,
        text,
        ...(shown ? { solution } : {}),
      })),
      score: s.score,
      best: s.best,
      right: s.right,
      wrong: s.wrong,
      move: s.move,
      taken: s.taken,
      gone: s.gone.map(({ id, lane, text, solution }) => ({ id, lane, text, solution })),
    };
  },
  // The round's clock ends the game.
  finished: () => false,
  result(raw) {
    const s = raw as State;
    return {
      score: s.score,
      unit: "points",
      right: s.right,
      wrong: s.wrong,
      learner: null,
      finished: false,
      tiebreak: null,
    };
  },
};
