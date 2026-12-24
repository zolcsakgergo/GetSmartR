import { type Catalog, generateQuestion } from "@getsmartr/core";
import type { HostedInit } from "./driver.ts";

const SIGN = { add: "+", sub: "−", mul: "×", div: "÷" } as const;
export type Fact = { text: string; solution: number };

/** Draw `index` of the deck for a skill at a level. */
export function sumCard(
  catalog: Catalog,
  deck: string,
  skill: string,
  level: number,
  index: number,
): Fact {
  const q = generateQuestion(catalog, deck, skill, level, index);
  if (
    !(q.op === "add" || q.op === "sub" || q.op === "mul" || q.op === "div") ||
    q.answer.kind !== "number"
  )
    throw new RangeError("A sea game needs arithmetic");
  return { text: `${q.a} ${SIGN[q.op]} ${q.b}`, solution: q.answer.value };
}

/** Sum number `n` of a sea game's child; a sum among the last few asked is passed over while the level has others. */
export function dealSum(input: HostedInit, n: number, recent: readonly string[]): Fact {
  const { catalog, mode, seats, seed, skills, levels } = input;
  const seat = seats[0];
  const skill = skills[n % skills.length];
  if (!seat || !skill) throw new RangeError("A sea game needs arithmetic");
  const own = mode === "same-questions" ? levels : seat.levels;
  const deck = mode === "same-questions" ? seed : `${seed}|${seat.id}`;
  let fact: Fact | undefined;
  for (let draw = 0; draw < 20; draw++) {
    const level = own[skill] ?? levels[skill] ?? 0;
    fact = sumCard(catalog, deck, skill, level, n + draw * 10_000);
    if (!recent.includes(fact.text)) break;
  }
  return fact as Fact;
}
