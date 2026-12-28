import type { Expr } from "./expr.ts";

export type Locale = "en" | "hu";

export type AnswerSpec =
  | { kind: "number"; value: number }
  | { kind: "choice"; options: string[]; correct: number }
  | { kind: "truefalse"; value: boolean }
  | { kind: "fraction"; n: number; d: number }
  | { kind: "ordering"; order: number[] }
  /** Digits kept as text so 059093 keeps its leading zero. */
  | { kind: "code"; digits: string };

/** What a player submits. Choice answers are the chosen option's index. */
export type AnswerValue = number | boolean | string | { n: number; d: number } | readonly number[];

export type QuestionBody =
  /** A card printed on paper, shown as its printed text; the answer is the printed answer. */
  | { op: "printed"; id: string; text: Record<Locale, string> }
  | { op: "compare"; a: number; b: number }
  | { op: "add"; a: number; b: number }
  | { op: "sub"; a: number; b: number }
  | { op: "mul"; a: number; b: number }
  | { op: "div"; a: number; b: number }
  /** Any number expression: negatives, brackets, powers, half of, double, a/b of N. */
  | { op: "expr"; expr: Expr }
  /** A linear equation in x; the answer is x. */
  | { op: "equation"; left: Expr; right: Expr }
  /** A measure problem. Square and rectangle give a perimeter, the angle kinds an angle. */
  | { op: "measure"; kind: MeasureKind; a: number; b?: number }
  /** left sign right = total, with one of left/right hidden. */
  | {
      op: "missing";
      sign: "+" | "-";
      left: number;
      right: number;
      total: number;
      hole: "left" | "right";
    };

export type MeasureKind =
  "squarePerimeter" | "rectanglePerimeter" | "triangleAngle" | "straightAngle" | "metresToCm";

export type Question = QuestionBody & {
  skillId: string;
  level: number;
  index: number;
  timeLimitMs: number;
  answer: AnswerSpec;
  /**
   * The answer here can be below zero, so the number pad offers a minus. Set for every question of such a level or
   * printed deck, never only where the answer is negative: the key would give the sign away.
   */
  signed?: boolean;
  /** A future answer box displays the unit separately, so children type only the number. */
  unit?: string;
  /** A future answer box displays this prefix separately, such as "x =". */
  prefix?: string;
};

export interface LevelSpec {
  /** Difficulty on the same logit scale as the learner's theta. */
  beta: number;
  timeLimitMs: number;
  params: Record<string, unknown>;
}

export interface SkillSpec {
  id: string;
  gen: string;
  grades: number[];
  prerequisites: string[];
  warmup: boolean;
  levels: LevelSpec[];
}

export interface Catalog {
  version: number;
  skills: SkillSpec[];
  byId: Map<string, SkillSpec>;
  /** Rebuilds a round begun before the lower mixed-step levels stopped at zero, whose sums may pass it at any level. */
  belowZero?: boolean;
}
