import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  checkAnswer,
  defaultCatalog,
  formatNumber,
  generateQuestion,
  parseAnswer,
  parseNumber,
  rngFromString,
  toChoiceQuestion,
} from "../src/index.ts";

describe("parseNumber", () => {
  it.each([
    ["3,5", "en", 3.5],
    ["3.5", "en", 3.5],
    ["3,5", "hu", 3.5],
    ["3.5", "hu", 3.5],
    ["  42 ", "hu", 42],
    ["-7", "en", -7],
    ["1,000", "en", 1000],
    ["1,000", "hu", 1],
    ["1 000", "hu", 1000],
  ] as const)("reads %s as %s => %s", (text, locale, want) => {
    expect(parseNumber(text, locale)).toBe(want);
  });

  it.each([
    "",
    "abc",
    "3 apples",
    "3.5.2",
    "3,5,2x",
    "--3",
    "1e3",
    "3/4",
    "٣",
    "3,",
    ",5",
    "12,34,56",
  ])("rejects %j", (text) => {
    expect(parseNumber(text, "en")).toBeNull();
    expect(parseNumber(text, "hu")).toBeNull();
  });

  it("round-trips any decimal written with either separator", async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 99999 }),
        fc.integer({ min: 0, max: 99 }),
        fc.constantFrom(".", ","),
        fc.constantFrom("en", "hu"),
        (whole, frac, sep, locale) => {
          const text = `${whole}${sep}${String(frac).padStart(2, "0")}`;
          expect(parseNumber(text, locale)).toBe(
            Number(`${whole}.${String(frac).padStart(2, "0")}`),
          );
        },
      ),
    );
  });

  it("rejects text mixed into a number", async () => {
    await fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 999 }),
        fc.stringMatching(/^[a-zA-Z!?]{1,4}$/),
        (n, junk) => {
          expect(parseNumber(`${n}${junk}`, "en")).toBeNull();
          expect(parseNumber(`${junk}${n}`, "hu")).toBeNull();
        },
      ),
    );
  });
});

describe("other answer kinds", () => {
  it("accepts equivalent fractions and rejects a zero denominator", () => {
    const spec = { kind: "fraction", n: 1, d: 2 } as const;
    expect(checkAnswer(spec, { n: 2, d: 4 })).toBe(true);
    expect(checkAnswer(spec, { n: 1, d: 3 })).toBe(false);
    expect(checkAnswer(spec, { n: 1, d: 0 })).toBe(false);
    expect(parseAnswer("3 / 4", "fraction", "en")).toEqual({ n: 3, d: 4 });
    expect(parseAnswer("3/0", "fraction", "en")).toBeNull();
  });

  it("checks ordering exactly and true/false by type", () => {
    expect(checkAnswer({ kind: "ordering", order: [3, 7, 12] }, [3, 7, 12])).toBe(true);
    expect(checkAnswer({ kind: "ordering", order: [3, 7, 12] }, [7, 3, 12])).toBe(false);
    expect(parseAnswer("3 7 12", "ordering", "en")).toEqual([3, 7, 12]);
    expect(checkAnswer({ kind: "truefalse", value: true }, true)).toBe(true);
    expect(checkAnswer({ kind: "truefalse", value: true }, 1)).toBe(false);
  });

  it("treats a value of the wrong shape as wrong, not as an error", () => {
    expect(checkAnswer({ kind: "number", value: 5 }, true)).toBe(false);
    expect(checkAnswer({ kind: "number", value: 5 }, [5])).toBe(false);
  });
});

describe("formatNumber", () => {
  it("writes decimals with a comma in Hungarian only", () => {
    expect(formatNumber(3.5, "hu")).toBe("3,5");
    expect(formatNumber(3.5, "en")).toBe("3.5");
  });
});

describe("choice of four", () => {
  it("builds the hand-worked options for 7 + 5: forgotten carry 2, then 13 and 11", () => {
    const q = {
      op: "add",
      a: 7,
      b: 5,
      skillId: "add.within20.carry",
      level: 0,
      index: 0,
      timeLimitMs: 1,
      answer: { kind: "number", value: 12 },
    } as const;
    const choice = toChoiceQuestion(q, rngFromString("x"));
    if (choice.answer.kind !== "choice") throw new Error("expected a choice");
    expect([...choice.answer.options].sort()).toEqual(["11", "12", "13", "2"]);
    expect(choice.answer.options[choice.answer.correct]).toBe("12");
  });

  it("always gives four distinct options that include the right answer, for every starter number skill", async () => {
    const numeric = defaultCatalog.skills.filter((s) => s.gen !== "compare");
    await fc.assert(
      fc.property(fc.constantFrom(...numeric), fc.string(), fc.nat(200), (skill, seed, index) => {
        const level = index % skill.levels.length;
        const q = generateQuestion(defaultCatalog, seed, skill.id, level, index);
        const choice = toChoiceQuestion(q, rngFromString(seed));
        if (choice.answer.kind !== "choice" || q.answer.kind !== "number")
          throw new Error("expected choice");
        expect(new Set(choice.answer.options).size).toBe(4);
        expect(choice.answer.options[choice.answer.correct]).toBe(String(q.answer.value));
        if (["add", "sub", "mul", "div", "missing"].includes(skill.gen)) {
          expect(choice.answer.options.every((o) => Number(o) >= 0)).toBe(true);
        }
      }),
      { numRuns: 1500 },
    );
  });
});
