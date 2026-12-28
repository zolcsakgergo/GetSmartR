import type { Rng } from "./prng.ts";
import type { AnswerSpec, Question, QuestionBody } from "./types.ts";

export type Params = Record<string, unknown>;

/** What a generator returns; `unit` and `prefix` are shown beside the answer box. */
export interface Generated {
  body: QuestionBody & Pick<Question, "signed">;
  answer: AnswerSpec;
  unit?: string;
  prefix?: string;
}
export type Generator = (rng: Rng, p: Params) => Generated;

export const num = (p: Params, key: string, fallback?: number): number => {
  const v = p[key];
  if (typeof v === "number") return v;
  if (fallback !== undefined) return fallback;
  throw new Error(`Level parameter ${key} is missing`);
};

export const list = (p: Params, key: string): number[] => {
  const v = p[key];
  if (!Array.isArray(v) || v.length === 0) throw new Error(`Level parameter ${key} is missing`);
  return v as number[];
};

export const strList = (p: Params, key: string): string[] => {
  const v = p[key];
  if (!Array.isArray(v) || v.length === 0) throw new Error(`Level parameter ${key} is missing`);
  return v as string[];
};

export const numberAnswer = (value: number): AnswerSpec => ({ kind: "number", value });

/** Rejection sampling; every catalog level is checked by tests to succeed well inside the bound. */
export function sample<T>(attempts: number, make: () => T, accept: (v: T) => boolean): T {
  for (let i = 0; i < attempts; i++) {
    const v = make();
    if (accept(v)) return v;
  }
  throw new Error("Generator could not satisfy its level constraints");
}
