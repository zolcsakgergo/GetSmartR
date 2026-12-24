import { generateQuestion, rngFromString } from "@getsmartr/core";
import * as z from "zod/mini";
import type { GameDriver, HostedInit } from "./driver.ts";

/** How long the shark sleeps at each speed, in seconds. */
const SLEEPS = { short: [7, 13], medium: [11, 20], long: [16, 30] } as const;
/** How long after waking the shark takes the pearls of a child who is still out; a swim home counts until then. */
const GRACE_MS = 1000;
const AWAKE_MS = 3200;
/** Past any round's end, so that no round runs out of shark. */
const PLANNED_MS = 600_000;

type Phase = "nap" | "stir" | "wake";
type Beat = [at: number, what: Phase | "loss"];

/**
 * The shark's whole round, drawn from the round's seed alone, so that every child's table meets the same shark and a
 * reloaded host meets it again. It never goes into a view: a child must not learn whether a stir is only a snore.
 */
function plan(seed: string, speed: unknown): Beat[] {
  const rng = rngFromString(`${seed}|shark`);
  const [a, b] = SLEEPS[speed === "short" || speed === "long" ? speed : "medium"];
  const sleep = () => 1000 * (a + rng.next() * (b - a));
  const beats: Beat[] = [];
  // The first nap is a little longer, so that there is time to carry something.
  let t = 1000 * (rng.int(a, b) + 3);
  while (t < PLANNED_MS) {
    beats.push([t, "stir"]);
    const real = rng.next() < 0.55;
    t += 3000 + rng.next() * 1500;
    if (real) {
      beats.push([t, "wake"], [t + GRACE_MS, "loss"], [t + AWAKE_MS, "nap"]);
      t += AWAKE_MS + sleep();
    } else {
      beats.push([t, "nap"]);
      t += 0.45 * sleep();
    }
  }
  return beats;
}

const SIGN = { add: "+", sub: "−", mul: "×", div: "÷" } as const;
type Fact = { text: string; solution: number };

/** Card number `n` of a child; a sum among the last few asked is passed over while the level has others. */
function deal(input: HostedInit, n: number, recent: readonly string[]): Fact {
  const { catalog, mode, seats, seed, skills, levels } = input;
  const seat = seats[0];
  const skill = skills[n % skills.length];
  if (!seat || !skill) throw new RangeError("Shark Nap needs arithmetic");
  const own = mode === "same-questions" ? levels : seat.levels;
  const deck = mode === "same-questions" ? seed : `${seed}|${seat.id}`;
  let fact: Fact | undefined;
  for (let draw = 0; draw < 20; draw++) {
    const level = own[skill] ?? levels[skill] ?? 0;
    const q = generateQuestion(catalog, deck, skill, level, n + draw * 10_000);
    if (
      !(q.op === "add" || q.op === "sub" || q.op === "mul" || q.op === "div") ||
      q.answer.kind !== "number"
    )
      throw new RangeError("Shark Nap needs arithmetic");
    fact = { text: `${q.a} ${SIGN[q.op]} ${q.b}`, solution: q.answer.value };
    if (!recent.includes(fact.text)) break;
  }
  return fact as Fact;
}

/** The nth pearl carried is worth n. */
const worth = (carry: number) => (carry * (carry + 1)) / 2;

function start(input: HostedInit) {
  const fact = deal(input, 0, []);
  return {
    input,
    beats: plan(input.seed, input.settings.shark),
    /** How many of the shark's beats have happened. */
    beat: 0,
    ph: "nap" as Phase,
    n: 0,
    fact,
    recent: [fact.text],
    /** Pearls carried, lost when the shark catches the child out. */
    carry: 0,
    /** Points brought home, which nothing takes away. */
    score: 0,
    out: false,
    /** Pearls the shark's latest waking took; 0 when it took none. */
    lost: 0,
    caught: 0,
    right: 0,
    wrong: 0,
    last: null as (Fact & { ok: boolean; dropped: boolean }) | null,
  };
}
export type NapState = ReturnType<typeof start>;

/** The state with every beat due by `at` applied; the same object when none is. */
function advance(state: NapState, at: number): NapState {
  let s = state;
  for (let next = s.beats[s.beat]; next && next[0] <= at; next = s.beats[s.beat]) {
    const what = next[1];
    s = { ...s, beat: s.beat + 1 };
    if (what !== "loss") s = { ...s, ph: what, lost: what === "wake" ? 0 : s.lost };
    else if (s.out)
      s = { ...s, lost: s.carry, caught: s.caught + Number(s.carry > 0), carry: 0, out: false };
  }
  return s;
}

/** A child's move at `a.at` ms into the round; the same state comes back when it is not allowed then. */
function step(raw: NapState, a: Record<string, unknown>): NapState {
  const s = advance(raw, Number(a.at));
  if (a.home) {
    if (!s.out || !s.carry) return raw;
    return { ...s, score: s.score + worth(s.carry), carry: 0, out: false };
  }
  // Nothing is answered while the shark is up.
  if (s.ph === "wake" || a.n !== s.n || a.value === undefined) return raw;
  const ok = a.value === s.fact.solution;
  const n = s.n + 1;
  const fact = deal(s.input, n, s.recent);
  return {
    ...s,
    n,
    fact,
    recent: [...s.recent.slice(-5), fact.text],
    carry: ok ? s.carry + 1 : Math.max(0, s.carry - 1),
    out: ok || s.out,
    lost: 0,
    right: s.right + Number(ok),
    wrong: s.wrong + Number(!ok),
    last: { ...s.fact, ok, dropped: !ok && s.carry > 0 },
  };
}

export const driver: GameDriver = {
  id: "nap",
  kind: "solo",
  seats: { min: 1, max: 1 },
  actionSchema: z.object({
    n: z.optional(z.int()),
    value: z.optional(z.int()),
    home: z.optional(z.boolean()),
  }),
  init: start,
  stamp: (_state, a, _tables, at) => ({ ...a, at: at ?? 0 }),
  act: (s, _seat, a) => step(s as NapState, a),
  tick: (s, at) => advance(s as NapState, at),
  view(raw) {
    const s = raw as NapState;
    return {
      ph: s.ph,
      n: s.n,
      prompt: s.fact.text,
      carry: s.carry,
      score: s.score,
      worth: worth(s.carry),
      out: s.out,
      lost: s.lost,
      caught: s.caught,
      last: s.last,
    };
  },
  // The round's clock ends the game.
  finished: () => false,
  result(raw) {
    const s = raw as NapState;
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
