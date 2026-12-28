// Source: solo Tug of War asked 2 − 6 = ? of children who had no minus to type. The skill catalog turns negatives on at
// the two highest mixed-step levels only, which is where the approved plan for these sums wants them.
import { expect, it } from "vitest";
import { defaultCatalog, generateQuestion } from "../src/index.ts";

const answers = (level: number) =>
  Array.from({ length: 64 }, (_, index) => {
    const q = generateQuestion(defaultCatalog, "class-7", "expr.steps", level, index);
    if (q.answer.kind !== "number") throw new Error("Mixed steps have whole answers");
    return { value: q.answer.value, signed: q.signed };
  });

it.each([0, 1, 2])("never asks for a negative answer at mixed-step level %i", (level) => {
  for (const { value, signed } of answers(level)) {
    expect(value).toBeGreaterThanOrEqual(0);
    expect(signed).toBe(false);
  }
});

it.each([3, 4])(
  "keeps negative answers at mixed-step level %i and offers a minus on every sum there",
  (level) => {
    const all = answers(level);
    expect(all.some((a) => a.value < 0)).toBe(true);
    expect(all.some((a) => a.value > 0)).toBe(true);
    // A minus offered only where the answer is negative would give the sign away.
    expect(all.every((a) => a.signed)).toBe(true);
  },
);
