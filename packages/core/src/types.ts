export type Locale = "en" | "hu";

export type AnswerSpec =
  | { kind: "number"; value: number }
  | { kind: "choice"; options: string[]; correct: number }
  | { kind: "truefalse"; value: boolean }
  | { kind: "fraction"; n: number; d: number }
  | { kind: "ordering"; order: number[] };

/** What a player submits. Choice answers are the chosen option's index. */
export type AnswerValue = number | boolean | { n: number; d: number } | readonly number[];

export type QuestionBody =
  | { op: "compare"; a: number; b: number }
  | { op: "add"; a: number; b: number }
  | { op: "sub"; a: number; b: number }
  | { op: "mul"; a: number; b: number }
  | { op: "div"; a: number; b: number }
  /** left sign right = total, with one of left/right hidden. */
  | {
      op: "missing";
      sign: "+" | "-";
      left: number;
      right: number;
      total: number;
      hole: "left" | "right";
    };

export type Question = QuestionBody & {
  skillId: string;
  level: number;
  index: number;
  timeLimitMs: number;
  answer: AnswerSpec;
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
}
