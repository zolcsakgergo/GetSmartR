import { generateQuestion } from "@getsmartr/core";
import * as z from "zod/mini";
import type { GameDriver, HostedInit } from "./driver.ts";

type Fact = { text: string; solution: number };
function deal(input: HostedInit, index: number): Fact {
  const { catalog, skills, levels, mode, seats, seed } = input;
  const skill = skills[index % skills.length];
  const seat = seats[0];
  if (!skill || !seat) throw new RangeError("Zoo Escape needs a seat and arithmetic skills");
  const same = mode === "same-questions";
  const q = generateQuestion(
    catalog,
    same ? seed : `${seed}|${seat.id}`,
    skill,
    (same ? levels : seat.levels)[skill] ?? levels[skill] ?? 0,
    index,
  );
  if (
    !(q.op === "add" || q.op === "sub" || q.op === "mul" || q.op === "div") ||
    q.answer.kind !== "number"
  )
    throw new RangeError("Expected an arithmetic fact");
  return {
    text: `${q.a} ${{ add: "+", sub: "−", mul: "×", div: "÷" }[q.op]} ${q.b}`,
    solution: q.answer.value,
  };
}
function start(input: HostedInit) {
  return {
    input,
    score: 0,
    index: 0,
    fact: deal(input, 0),
    missed: [] as Fact[],
    last: null as Fact | null,
    right: false,
  };
}
type State = ReturnType<typeof start>;
const over = (s: State) => s.score === 10 || s.missed.length === 3;
export const driver: GameDriver = {
  id: "zoo",
  kind: "solo",
  seats: { min: 1, max: 1 },
  actionSchema: z.object({ index: z.int(), value: z.int() }),
  init: start,
  act(raw, _seat, a) {
    const s = raw as State;
    if (a.index !== s.index || over(s)) return s;
    const right = a.value === s.fact.solution;
    const index = s.index + 1;
    return {
      ...s,
      score: s.score + Number(right),
      index,
      missed: right ? s.missed : [...s.missed, s.fact],
      last: s.fact,
      right,
      fact: deal(s.input, index),
    };
  },
  view(raw) {
    const s = raw as State;
    return {
      score: s.score,
      index: s.index,
      prompt: over(s) ? "" : s.fact.text,
      missed: s.missed,
      last: s.last,
      right: s.right,
    };
  },
  finished(raw) {
    return over(raw as State);
  },
  result(raw, _id, obs) {
    const s = raw as State;
    return {
      score: s.score,
      unit: "boosts",
      right: s.score,
      wrong: s.missed.length,
      learner: null,
      finished: over(s),
      tiebreak:
        s.score === 10 && obs?.finishMs != null ? { value: obs.finishMs, order: "lower" } : null,
    };
  },
};
