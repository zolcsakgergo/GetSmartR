import type { AnswerSpec, Question } from "@getsmartr/core";
import * as z from "zod/mini";

const int = (min: number, max: number) => z.int().check(z.gte(min), z.lte(max));

/** What a kid may send as an answer: the same shapes the engine's answer kinds accept. */
export const answerValue = z.union([
  z.number().check(z.gte(-1e9), z.lte(1e9)),
  z.boolean(),
  z.string().check(z.maxLength(16)),
  z.object({ n: int(-1e6, 1e6), d: int(-1e6, 1e6) }),
  z.array(int(-1e6, 1e6)).check(z.maxLength(12)),
]);

export const tileIndex = int(0, 48);

/** A question as a kid may see it: everything except the answer, with a choice question's options kept. */
export function hideQuestion(q: Question): Record<string, unknown> {
  const { answer, ...rest } = q;
  return {
    ...rest,
    answerKind: answer.kind,
    ...(answer.kind === "choice" ? { choices: answer.options } : {}),
  };
}

/** An answer the engine will certainly mark wrong, for the host to play when a seat runs out of time. */
export function wrongAnswer(
  spec: AnswerSpec,
): number | boolean | string | { n: number; d: number } | number[] {
  switch (spec.kind) {
    case "number":
      return spec.value + 1;
    case "choice":
      return (spec.correct + 1) % spec.options.length;
    case "truefalse":
      return !spec.value;
    case "fraction":
      return { n: spec.n + 1, d: spec.d };
    case "ordering":
      return [-1];
    case "code":
      return "x";
  }
}
