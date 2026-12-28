import { getSkill } from "./catalog.ts";
import { exprGenerators } from "./exprgen.ts";
import { type Generator, list, num, numberAnswer, type Params, sample } from "./genutil.ts";
import { questionRng } from "./prng.ts";
import type { Catalog, LevelSpec, Question } from "./types.ts";

/** A carry out of the units column, which is what "with carrying" asks for. */
export const hasCarry = (a: number, b: number): boolean => (a % 10) + (b % 10) >= 10;
export const hasBorrow = (a: number, b: number): boolean => a % 10 < b % 10;

/** A carry in any column: "without carrying" must also rule out 60 + 50 style tens carries. */
const carriesAnywhere = (a: number, b: number): boolean =>
  hasCarry(a, b) || (Math.floor(a / 10) % 10) + (Math.floor(b / 10) % 10) >= 10;
const borrowsAnywhere = (a: number, b: number): boolean =>
  hasBorrow(a, b) ||
  Math.floor(a / 10) % 10 < Math.floor(b / 10) % 10 ||
  Math.floor(a / 100) < Math.floor(b / 100);

const modeOk = (mode: unknown, required: boolean, anywhere: boolean): boolean =>
  mode === "required" ? required : mode === "forbidden" ? !anywhere : true;

export const COMPARE_OPTIONS = ["<", "=", ">"];

const generators: Record<string, Generator> = {
  ...exprGenerators,
  compare(rng, p) {
    const max = num(p, "max");
    const closeBy = num(p, "closeBy", max);
    const allowEqual = p.allowEqual === true;
    const [a, b] = sample(
      200,
      () => {
        const a = rng.int(0, max);
        const b = Math.max(0, Math.min(max, a + rng.int(-closeBy, closeBy)));
        return [a, b] as const;
      },
      ([a, b]) => allowEqual || a !== b,
    );
    const correct = a < b ? 0 : a === b ? 1 : 2;
    return {
      body: { op: "compare", a, b },
      answer: { kind: "choice", options: COMPARE_OPTIONS, correct },
    };
  },
  add(rng, p) {
    const sumMax = num(p, "sumMax");
    const lo = num(p, "minOperand", 1);
    const [a, b] = sample(
      500,
      () => {
        const a = rng.int(lo, sumMax - lo);
        return [a, rng.int(lo, sumMax - a)] as const;
      },
      ([a, b]) => b >= lo && modeOk(p.carry, hasCarry(a, b), carriesAnywhere(a, b)),
    );
    return { body: { op: "add", a, b }, answer: numberAnswer(a + b) };
  },
  sub(rng, p) {
    const max = num(p, "max");
    const lo = num(p, "minOperand", 1);
    const least = num(p, "minResult", 0);
    const [a, b] = sample(
      500,
      () => {
        const a = rng.int(lo + Math.max(1, least), max);
        return [a, rng.int(lo, a - least)] as const;
      },
      ([a, b]) => modeOk(p.borrow, hasBorrow(a, b), borrowsAnywhere(a, b)),
    );
    return { body: { op: "sub", a, b }, answer: numberAnswer(a - b) };
  },
  mul(rng, p) {
    const table = rng.pick(list(p, "tables"));
    const other = rng.int(num(p, "minMultiplier", 1), num(p, "maxMultiplier", 10));
    const [a, b] = rng.next() < 0.5 ? [table, other] : [other, table];
    return { body: { op: "mul", a, b }, answer: numberAnswer(a * b) };
  },
  div(rng, p) {
    const b = rng.pick(list(p, "divisors"));
    const quotient = rng.int(num(p, "minQuotient", 1), num(p, "maxQuotient", 10));
    return { body: { op: "div", a: b * quotient, b }, answer: numberAnswer(quotient) };
  },
  missing(rng, p) {
    const max = num(p, "max");
    const signs = (p.signs as ("+" | "-")[] | undefined) ?? ["+"];
    const holes = (p.holes as ("left" | "right")[] | undefined) ?? ["right"];
    const sign = rng.pick(signs);
    const hole = rng.pick(holes);
    let left: number;
    let right: number;
    let total: number;
    if (sign === "+") {
      total = rng.int(2, max);
      left = rng.int(1, total - 1);
      right = total - left;
    } else {
      left = rng.int(2, max);
      right = rng.int(1, left - 1);
      total = left - right;
    }
    return {
      body: { op: "missing", sign, left, right, total, hole },
      answer: numberAnswer(hole === "left" ? left : right),
    };
  },
};

/**
 * A harder sum for a child already on an operation's hardest: what the level's own numbers give way to. Each
 * generator reads only its own of these.
 */
export const BEYOND = {
  sumMax: 200,
  max: 200,
  minOperand: 60,
  minResult: 41,
  tables: [13, 14, 15],
  divisors: [13, 14, 15],
  minMultiplier: 6,
  maxMultiplier: 9,
  minQuotient: 6,
  maxQuotient: 9,
};

export function levelSpec(catalog: Catalog, skillId: string, level: number): LevelSpec {
  const spec = getSkill(catalog, skillId).levels[level];
  if (!spec) throw new RangeError(`Skill ${skillId} has no level ${level}`);
  return spec;
}

/** Builds question number `index` of a seed. The same arguments give the same question in every browser. */
export function generateQuestion(
  catalog: Catalog,
  seed: string,
  skillId: string,
  level: number,
  index: number,
  /** Level parameters to override for this question, such as the `target` of expr.target. */
  overrides: Params = {},
): Question {
  const skill = getSkill(catalog, skillId);
  const spec = levelSpec(catalog, skillId, level);
  const generate = generators[skill.gen];
  if (!generate) throw new Error(`Skill ${skillId} uses unknown generator ${skill.gen}`);
  const { body, answer, unit, prefix } = generate(questionRng(seed, skillId, level, index), {
    belowZero: catalog.belowZero,
    ...spec.params,
    ...overrides,
  });
  return {
    ...body,
    skillId,
    level,
    index,
    timeLimitMs: spec.timeLimitMs,
    answer,
    ...(unit === undefined ? {} : { unit }),
    ...(prefix === undefined ? {} : { prefix }),
  };
}
