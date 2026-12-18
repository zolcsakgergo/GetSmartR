import { rngFromString } from "@getsmartr/core";
import * as z from "zod/mini";
import type { GameDriver } from "./driver.ts";

type Scale = { factor: number; addend: number; target: number; solution: number };
type State = {
  seed: string;
  grade: number;
  round: number;
  scale: Scale;
  guess: number | null;
  attempts: number;
  balanced: number;
  points: number;
  wrong: number;
};

function makeScale(seed: string, grade: number, round: number): Scale {
  const rng = rngFromString(`${seed}|balance|${grade}|${round}`);
  const factor = grade >= 6 ? rng.int(2, grade >= 8 ? 5 : 3) : 1;
  const solution = rng.int(1, grade <= 2 ? 10 : grade <= 5 ? 30 : 15);
  const addend = rng.int(1, grade <= 2 ? 10 : 20);
  return { factor, addend, target: factor * solution + addend, solution };
}

export const driver: GameDriver = {
  id: "balance",
  kind: "solo",
  seats: { min: 1, max: 1 },
  actionSchema: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("try"), value: z.int().check(z.gte(-999), z.lte(999)) }),
    z.object({ kind: z.literal("next") }),
  ]),
  init: ({ seed, settings, seats, mode }) => {
    const grade = Math.max(1, Math.min(8, Math.floor(Number(settings.grade) || 1)));
    const gameSeed = mode === "same-questions" ? seed : `${seed}|${seats[0]?.id ?? "solo"}`;
    return {
      seed: gameSeed,
      grade,
      round: 0,
      scale: makeScale(gameSeed, grade, 0),
      guess: null,
      attempts: 0,
      balanced: 0,
      points: 0,
      wrong: 0,
    } satisfies State;
  },
  act: (raw, _seat, action) => {
    const s = raw as State;
    if (s.round >= 10) return s;
    if (action.kind === "next" && s.guess === s.scale.solution) {
      const round = s.round + 1;
      return { ...s, round, scale: makeScale(s.seed, s.grade, round), guess: null, attempts: 0 };
    }
    if (
      action.kind !== "try" ||
      typeof action.value !== "number" ||
      !Number.isInteger(action.value) ||
      action.value < -999 ||
      action.value > 999 ||
      s.guess === s.scale.solution
    )
      return s;
    const right = action.value === s.scale.solution;
    const attempts = s.attempts + 1;
    return {
      ...s,
      guess: action.value,
      attempts,
      balanced: s.balanced + Number(right),
      wrong: s.wrong + Number(!right),
      points: s.points + (right ? Math.max(1, 4 - attempts) : 0),
    };
  },
  view: (raw) => {
    const s = raw as State;
    return {
      round: s.round,
      factor: s.scale.factor,
      addend: s.scale.addend,
      target: s.scale.target,
      guess: s.guess,
      attempts: s.attempts,
      balanced: s.balanced,
      points: s.points,
      direction:
        s.guess === null
          ? null
          : Math.sign(s.scale.factor * s.guess + s.scale.addend - s.scale.target),
      done: s.round >= 10,
    };
  },
  result: (raw) => {
    const s = raw as State;
    return {
      score: s.balanced,
      unit: "scales",
      tiebreak: { value: s.points, order: "higher" },
      right: s.balanced,
      wrong: s.wrong,
      finished: s.round >= 10,
      learner: null,
    };
  },
  finished: (raw) => (raw as State).round >= 10,
};
