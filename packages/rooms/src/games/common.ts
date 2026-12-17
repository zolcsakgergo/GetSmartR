import { type AnswerSpec, type Question, withoutHiddenOperand } from "@getsmartr/core";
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
    ...withoutHiddenOperand(rest),
    answerKind: answer.kind,
    ...(answer.kind === "choice" ? { choices: answer.options } : {}),
  };
}

/** Whether the host chose the printed cards of a game instead of generated ones. */
export const wantsPrinted = (settings: Record<string, string | number | boolean>): boolean =>
  settings.source === "printed";

/** The cards of a printed deck whose id starts with `prefix`, in printed order. */
export function cardsWith<T extends { id: string }>(deck: unknown, prefix: string): T[] {
  if (!Array.isArray(deck)) throw new RangeError("The printed deck is missing");
  const cards = (deck as T[]).filter((c) => c.id.startsWith(prefix));
  if (cards.length === 0) throw new RangeError(`No printed cards for ${prefix}`);
  return cards;
}
