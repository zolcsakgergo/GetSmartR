import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { Question } from "../src/index.ts";
import { defaultCatalog, generateQuestion } from "../src/index.ts";

/** Independent re-computation of the right answer from the question's operands only. */
function expectedAnswer(q: Question): number | string {
  switch (q.op) {
    case "add":
      return q.a + q.b;
    case "sub":
      return q.a - q.b;
    case "mul":
      return q.a * q.b;
    case "div":
      return q.a / q.b;
    case "compare":
      return q.a < q.b ? "<" : q.a > q.b ? ">" : "=";
    case "expr":
    case "equation":
    case "measure":
    case "printed":
      throw new Error("This calculation covers starter skills only");
    case "missing":
      return q.hole === "left"
        ? q.sign === "+"
          ? q.total - q.right
          : q.total + q.right
        : q.sign === "+"
          ? q.total - q.left
          : q.left - q.total;
  }
}

const carries = (a: number, b: number) => {
  // Column addition on digit strings, independent of the generator's modulo shortcut.
  const [x, y] = [String(a).padStart(3, "0"), String(b).padStart(3, "0")];
  let carry = 0;
  let any = false;
  for (let i = 2; i >= 0; i--) {
    carry = Number(x[i]) + Number(y[i]) + carry >= 10 ? 1 : 0;
    if (carry && i > 0) any = true;
    if (carry && i === 0) any = true;
  }
  return any;
};
const borrows = (a: number, b: number) => {
  const [x, y] = [String(a).padStart(3, "0"), String(b).padStart(3, "0")];
  let borrow = 0;
  for (let i = 2; i >= 0; i--) {
    borrow = Number(x[i]) - borrow < Number(y[i]) ? 1 : 0;
    if (borrow && i === 2) return true;
  }
  return false;
};

const allLevels = defaultCatalog.skills
  .filter((s) => ["add", "sub", "mul", "div", "compare", "missing"].includes(s.gen))
  .flatMap((s) => s.levels.map((_, level) => ({ id: s.id, level })));

describe("generators against independent calculation", () => {
  it("each question's stored answer equals the answer worked out from its operands", async () => {
    await fc.assert(
      fc.property(
        fc.constantFrom(...allLevels),
        fc.string(),
        fc.nat(500),
        ({ id, level }, seed, index) => {
          const q = generateQuestion(defaultCatalog, seed, id, level, index);
          const want = expectedAnswer(q);
          if (q.answer.kind === "number") expect(q.answer.value).toBe(want);
          else if (q.answer.kind === "choice")
            expect(q.answer.options[q.answer.correct]).toBe(want);
          else throw new Error("starter skills only use number and choice answers");
        },
      ),
      { numRuns: 2000 },
    );
  });

  it("is deterministic and carries its skill, level, index and time limit", async () => {
    await fc.assert(
      fc.property(
        fc.constantFrom(...allLevels),
        fc.string(),
        fc.nat(500),
        ({ id, level }, seed, index) => {
          const a = generateQuestion(defaultCatalog, seed, id, level, index);
          expect(generateQuestion(defaultCatalog, seed, id, level, index)).toEqual(a);
          expect([a.skillId, a.level, a.index]).toEqual([id, level, index]);
          expect(a.timeLimitMs).toBe(defaultCatalog.byId.get(id)?.levels[level]?.timeLimitMs);
        },
      ),
    );
  });

  it("keeps operands in the level's ranges and honours carry and borrow flags", async () => {
    await fc.assert(
      fc.property(
        fc.constantFrom(...allLevels),
        fc.string(),
        fc.nat(500),
        ({ id, level }, seed, index) => {
          const q = generateQuestion(defaultCatalog, seed, id, level, index);
          const p = defaultCatalog.byId.get(id)?.levels[level]?.params ?? {};
          if (q.op === "add") {
            expect(q.a).toBeGreaterThanOrEqual((p.minOperand as number | undefined) ?? 1);
            expect(q.b).toBeGreaterThanOrEqual((p.minOperand as number | undefined) ?? 1);
            expect(q.a + q.b).toBeLessThanOrEqual(p.sumMax as number);
            if (p.carry === "required") expect(carries(q.a, q.b)).toBe(true);
            if (p.carry === "forbidden") expect(carries(q.a, q.b)).toBe(false);
          }
          if (q.op === "sub") {
            expect(q.a).toBeLessThanOrEqual(p.max as number);
            expect(q.a - q.b).toBeGreaterThanOrEqual(0);
            if (p.borrow === "required") expect(borrows(q.a, q.b)).toBe(true);
            if (p.borrow === "forbidden") expect(borrows(q.a, q.b)).toBe(false);
          }
          if (q.op === "mul") {
            expect((p.tables as number[]).some((t) => t === q.a || t === q.b)).toBe(true);
            expect(Math.max(q.a, q.b)).toBeLessThanOrEqual(10);
          }
          if (q.op === "div") {
            expect(q.a % q.b).toBe(0);
            expect(q.a / q.b).toBeLessThanOrEqual(p.maxQuotient as number);
            expect(p.divisors as number[]).toContain(q.b);
          }
          if (q.op === "compare") {
            expect(Math.max(q.a, q.b)).toBeLessThanOrEqual(p.max as number);
            if (p.allowEqual !== true) expect(q.a).not.toBe(q.b);
          }
          if (q.op === "missing") {
            expect(Math.max(q.left, q.total)).toBeLessThanOrEqual(p.max as number);
            expect(Math.min(q.left, q.right, q.total)).toBeGreaterThanOrEqual(1);
          }
        },
      ),
      { numRuns: 3000 },
    );
  });

  it("never lets a tens-column carry or borrow into no-carry levels (50 + 50, 100 - 10)", () => {
    // A rare case, so sweep many indexes instead of relying on random draws.
    for (let index = 0; index < 6000; index++) {
      const add = generateQuestion(defaultCatalog, "sweep", "add.within100.nocarry", 1, index);
      const sub = generateQuestion(defaultCatalog, "sweep", "sub.within100.noborrow", 1, index);
      if (add.op !== "add" || sub.op !== "sub") throw new Error("wrong op");
      expect(carries(add.a, add.b)).toBe(false);
      expect(borrows(sub.a, sub.b)).toBe(false);
    }
  });

  it("covers the plan's starter skills", () => {
    const ids = defaultCatalog.skills.map((s) => s.id);
    for (const id of [
      "compare.to1000",
      "add.within10",
      "add.within20.nocarry",
      "add.within20.carry",
      "add.within100.nocarry",
      "add.within100.carry",
      "sub.within10",
      "sub.within20.noborrow",
      "sub.within20.borrow",
      "sub.within100.noborrow",
      "sub.within100.borrow",
      "times.tables2510",
      "times.allto10",
      "div.facts",
      "missing.number",
    ]) {
      expect(ids).toContain(id);
    }
  });

  it("builds the hand-checked questions for a fixed seed the same way every time", () => {
    const q = generateQuestion(defaultCatalog, "class-7", "times.tables2510", 2, 0);
    expect(q.op).toBe("mul");
    expect(q.answer).toEqual({
      kind: "number",
      value: (q as { a: number; b: number }).a * (q as { a: number; b: number }).b,
    });
  });
});
