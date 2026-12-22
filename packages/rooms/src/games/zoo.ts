import { generateQuestion } from "@getsmartr/core";
import * as z from "zod/mini";
import type { GameDriver, HostedInit } from "./driver.ts";
import { ZOO_COURSE as COURSE } from "./zoo-course.ts";

/** The pause between a child's cards, which is left out of the child's answer time. */
const GAP_MS = 3000;
type Fact = { text: string; solution: number; limitMs: number; again?: true };
/** `fresh` counts new cards only, so same-questions children meet the same ones however many return. */
function deal(input: HostedInit, fresh: number): Fact {
  const { catalog, skills, levels, mode, seats, seed } = input;
  const skill = skills[fresh % skills.length];
  const seat = seats[0];
  if (!skill || !seat) throw new RangeError("Zoo Escape needs a seat and arithmetic skills");
  const same = mode === "same-questions";
  const q = generateQuestion(
    catalog,
    same ? seed : `${seed}|${seat.id}`,
    skill,
    (same ? levels : seat.levels)[skill] ?? levels[skill] ?? 0,
    fresh,
  );
  if (
    !(q.op === "add" || q.op === "sub" || q.op === "mul" || q.op === "div") ||
    q.answer.kind !== "number"
  )
    throw new RangeError("Expected an arithmetic fact");
  return {
    text: `${q.a} ${{ add: "+", sub: "−", mul: "×", div: "÷" }[q.op]} ${q.b}`,
    solution: q.answer.value,
    limitMs: q.timeLimitMs,
  };
}
function start(input: HostedInit) {
  return {
    input,
    legacy: !!input.legacy,
    pos: 0,
    index: 0,
    fresh: 0,
    fact: deal(input, 0),
    /** Missed sums waiting to return, each with the card number it is due at, soonest first. */
    back: [] as { at: number; fact: Fact }[],
    last: null as Fact | null,
    right: 0,
    wrong: 0,
    ok: false,
    /** Paces the last answer earned before the finish line cut it short; 0 after a miss or a rescue. */
    boost: 0,
  };
}
type State = ReturnType<typeof start>;
/** Missed sums not yet solved, the one on the card included. Three of them and the buggy holds the child. */
const unsolved = (s: State) => s.back.length + Number(!!s.fact.again);
/*
 * A round saved by the earlier game (ten boosts to escape, caught at the third miss) keeps its rules and its view,
 * so a host that reloads across a deploy replays the same cards to the same score.
 */
const over = (s: State) => (s.legacy ? s.pos === 10 || s.back.length === 3 : s.pos === COURSE);
function legacyAct(s: State, value: number): State {
  const index = s.index + 1;
  const ok = value === s.fact.solution;
  return {
    ...s,
    pos: s.pos + Number(ok),
    index,
    fact: deal(s.input, index),
    back: ok ? s.back : [...s.back, { at: index, fact: s.fact }],
    last: s.fact,
    right: s.right + Number(ok),
    wrong: s.wrong + Number(!ok),
    ok,
  };
}
export const driver: GameDriver = {
  id: "zoo",
  kind: "solo",
  version: 2,
  timed: true,
  seats: { min: 1, max: 1 },
  actionSchema: z.object({ index: z.int(), value: z.int() }),
  init: start,
  act(raw, _seat, a, elapsedMs) {
    const s = raw as State;
    if (a.index !== s.index || over(s)) return s;
    if (s.legacy) return legacyAct(s, a.value as number);
    // The next card is not open until the pause has passed.
    if (s.index && elapsedMs < GAP_MS) return s;
    const f = s.fact;
    const ok = a.value === f.solution;
    const index = s.index + 1;
    const held = unsolved(s) >= 3;
    // Every card but the first appears after the pause, which is not the child's thinking time.
    const took = elapsedMs - (s.index ? GAP_MS : 0);
    const boost =
      !ok || held ? 0 : Math.max(1, Math.min(3, 3 - Math.floor((3 * took) / f.limitMs)));
    // A miss returns after two other cards. The right answer that ends a hold clears every miss.
    let back = s.back;
    if (!ok) back = [...back, { at: index + 2, fact: { ...f, again: true as const } }];
    else if (held) back = [];
    const due = back[0] && back[0].at <= index ? back[0].fact : null;
    const fresh = due ? s.fresh : s.fresh + 1;
    return {
      ...s,
      pos: Math.min(COURSE, s.pos + boost),
      index,
      fresh,
      fact: due ?? deal(s.input, fresh),
      back: due ? back.slice(1) : back,
      last: f,
      right: s.right + Number(ok),
      wrong: s.wrong + Number(!ok),
      ok,
      boost,
    };
  },
  view(raw) {
    const s = raw as State;
    const prompt = over(s) ? "" : s.fact.text;
    if (s.legacy)
      return {
        score: s.pos,
        index: s.index,
        prompt,
        missed: s.back.map((b) => b.fact),
        last: s.last,
        right: s.ok,
      };
    return {
      version: 2,
      // A page from before the deploy reads these two: an empty list and no boosts keep it answering cards.
      score: 0,
      missed: [],
      paces: s.pos,
      course: COURSE,
      gapMs: GAP_MS,
      index: s.index,
      prompt,
      limitMs: s.fact.limitMs,
      unsolved: unsolved(s),
      last: s.last && { text: s.last.text, solution: s.last.solution, again: !!s.last.again },
      right: s.ok,
      boost: s.boost,
    };
  },
  finished(raw) {
    return over(raw as State);
  },
  result(raw, _id, obs) {
    const s = raw as State;
    const home = s.pos === (s.legacy ? 10 : COURSE);
    return {
      score: s.pos,
      unit: "boosts",
      right: s.right,
      wrong: s.wrong,
      learner: null,
      finished: over(s),
      tiebreak: home && obs?.finishMs != null ? { value: obs.finishMs, order: "lower" } : null,
    };
  },
};
