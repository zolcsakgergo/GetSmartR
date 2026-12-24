import { defaultCatalog, generateQuestion } from "@getsmartr/core";
import { expect, it } from "vitest";
import { solve } from "../../../packages/rooms/test/zoo-cards.ts";
import { owlSteps } from "../src/app/zoo-owl.ts";

/**
 * Source: the approved cracked-crates plan. The wise owl shows an easier way to work a sum, going through the ten
 * (8 + 7 as 8 + 2 + 5), worked out on the child's device, and the steps equal their sum.
 */

/** A sum of the four signs, × and ÷ before + and −. */
function value(sum: string): number {
  const tokens = sum.split(" ");
  const terms = [Number(tokens[0])];
  for (let i = 1; i < tokens.length; i += 2) {
    const op = tokens[i];
    const n = Number(tokens[i + 1]);
    if (op === "×") terms[terms.length - 1] = (terms.at(-1) as number) * n;
    else if (op === "÷") terms[terms.length - 1] = (terms.at(-1) as number) / n;
    else terms.push(op === "−" ? -n : n);
  }
  return terms.reduce((a, b) => a + b, 0);
}

it("goes through the ten, and breaks a product into ones a child knows", () => {
  expect(owlSteps("8 + 7")).toBe("8 + 2 + 5");
  expect(owlSteps("13 − 5")).toBe("13 − 3 − 2");
  expect(owlSteps("34 + 25")).toBe("34 + 6 + 19");
  expect(owlSteps("6 × 7")).toBe("6 × 5 + 6 × 2");
  expect(owlSteps("7 × 4")).toBe("7 × 3 + 7");
  expect(owlSteps("42 ÷ 6")).toBe("6 × ? = 42");
  expect(owlSteps("8 + ? = 15")).toBe("15 − 8");
  // Too small to split, and still a hint: each of the owl's three sums gets one.
  expect(owlSteps("7 × 1")).toBe("× 1 changes nothing");
  expect(owlSteps("8 + 1")).toBe("8 → one step up");
  expect(owlSteps("8 − 1")).toBe("8 → one step down");
});

it("makes steps that come to their sum, for every level's sums", () => {
  const sign = { add: "+", sub: "−", mul: "×", div: "÷" } as const;
  let checked = 0;
  for (const skill of defaultCatalog.skills)
    for (let level = 0; level < skill.levels.length; level++)
      for (let n = 0; n < 60; n++) {
        const q = generateQuestion(defaultCatalog, "owl", skill.id, level, n);
        if (!(q.op === "add" || q.op === "sub" || q.op === "mul" || q.op === "div")) continue;
        const card = `${q.a} ${sign[q.op]} ${q.b}`;
        const steps = owlSteps(card);
        expect(steps, card).not.toBe("");
        // A sum too small to split is helped in words, which have nothing to add up.
        if (!/^[\d ×÷+−?=]+$/.test(steps)) continue;
        checked++;
        // A division is turned round into a product with a gap.
        if (q.op === "div") expect(steps).toBe(`${q.b} × ? = ${q.a}`);
        else expect(value(steps), `${card} as ${steps}`).toBe(solve(card));
        const total = solve(card);
        expect(value(owlSteps(`${q.a} ${sign[q.op]} ? = ${total}`)), card).toBe(q.b);
      }
  expect(checked).toBeGreaterThan(500);
});

it("words a half as two equal parts without saying what they are", () => {
  expect(owlSteps("14 − 7", "half")).toBe("? + ? = 14");
  expect(owlSteps("18 ÷ 2", "half")).toBe("? + ? = 18");
});
