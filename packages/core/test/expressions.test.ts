import packs from "@getsmartr/content/packs.json";
import { describe, expect, it } from "vitest";
import {
  bin,
  checkAnswer,
  defaultCatalog,
  evalExpr,
  exprText,
  generateQuestion,
  group,
  neg,
  num,
  parseAnswer,
  pow,
  questionText,
  solveLinear,
  X,
} from "../src/index.ts";

describe("GETS-5 printed maths and approved engine extension", () => {
  it("works the printed expression and equation exactly", () => {
    const expression = bin("*", group(bin("-", pow(num(10), 3), pow(num(9), 2))), neg(num(10)));
    expect(evalExpr(expression)).toEqual({ n: -9190, d: 1 });
    expect(exprText(expression, "en")).toBe("(10³ − 9²) × (−10)");
    expect(exprText(expression, "hu")).toBe("(10³ − 9²) · (−10)");
    const left = bin(
      "-",
      bin("*", num(10), group(bin("+", bin("*", num(11), X, true), num(3))), true),
      bin("*", num(9), X, true),
    );
    expect(solveLinear(left, num(1141))).toEqual({ n: 11, d: 1 });
    expect(exprText(left, "en")).toBe("10(11x + 3) − 9x");
    expect(evalExpr(bin("+", num(7), num(4)))).toEqual({ n: 11, d: 1 });
    expect(evalExpr(bin("/", num(-3), num(4)))).toEqual({ n: -3, d: 4 });
  });
  it("reads signed fractions and digit codes without accepting units or x", () => {
    expect(parseAnswer("−3/4", "fraction", "en")).toEqual({ n: -3, d: 4 });
    expect(checkAnswer({ kind: "fraction", n: -3, d: 4 }, { n: -6, d: 8 })).toBe(true);
    expect(parseAnswer("059093", "code", "en")).toBe("059093");
    expect(checkAnswer({ kind: "code", digits: "059093" }, "59093")).toBe(false);
    expect(parseAnswer("−10 cm", "number", "en")).toBeNull();
    expect(parseAnswer("x = 11", "number", "en")).toBeNull();
    expect(parseAnswer("−10", "number", "hu")).toBe(-10);
  });
  it("generates each approved kind deterministically, with the answer-box hints", () => {
    for (const id of [
      "expr.steps",
      "expr.target",
      "equation.linear",
      "fraction.of",
      "mental.halfdouble",
      "measure",
    ]) {
      for (let level = 0; level < 5; level++) {
        const q = generateQuestion(
          defaultCatalog,
          "class-7",
          id,
          level,
          0,
          id === "expr.target" ? { target: 11 } : {},
        );
        expect(
          generateQuestion(
            defaultCatalog,
            "class-7",
            id,
            level,
            0,
            id === "expr.target" ? { target: 11 } : {},
          ),
        ).toEqual(q);
        expect(questionText(q, "en")).not.toBe("");
        expect(questionText(q, "hu")).not.toBe("");
        if (id === "expr.target") expect(q.answer).toEqual({ kind: "number", value: 11 });
        if (id === "equation.linear") expect(q.prefix).toBe("x =");
        if (id === "measure") expect(["cm", "°"]).toContain(q.unit);
      }
    }
  });
  it("honours an explicit operand range for generated expressions", () => {
    const q = generateQuestion(defaultCatalog, "class-7", "expr.steps", 0, 0, {
      min: 7,
      max: 7,
      steps: 1,
    });
    expect(["7 + 7 = ?", "7 − 7 = ?", "7 × 7 = ?", "(7 × 7) ÷ 7 = ?"]).toContain(
      questionText(q, "en"),
    );
  });
  it("works generated examples in both languages", () => {
    const cases = [
      ["expr.steps", "((12 + 13) × 27) ÷ 27 = ?", "((12 + 13) · 27) : 27 = ?", 25],
      ["expr.target", "5² − 14 = ?", "5² − 14 = ?", 11],
      ["equation.linear", "4x + 2 = 18", "4x + 2 = 18", 4],
      ["fraction.of", "2/3 of 15 = ?", "15 2/3 része = ?", 10],
      ["mental.halfdouble", "Half of 24 = ?", "24 fele = ?", 12],
      [
        "measure",
        "A square has side 8 cm. What is its perimeter?",
        "Egy négyzet oldala 8 cm. Mennyi a kerülete?",
        32,
      ],
    ] as const;
    for (const [id, en, hu, result] of cases) {
      const q = generateQuestion(
        defaultCatalog,
        "class-7",
        id,
        2,
        0,
        id === "expr.target" ? { target: 11 } : {},
      );
      expect(questionText(q, "en")).toBe(en);
      expect(questionText(q, "hu")).toBe(hu);
      expect(q.answer).toEqual({ kind: "number", value: result });
    }
  });
  it("maps the printed packs to existing skill levels", () => {
    for (const [game, count] of [
      ["fortune", 15],
      ["conquest", 20],
      ["detectives", 6],
      ["tricks", 12],
      ["archipelago", 3],
    ] as const) {
      expect(packs.packs.filter((p) => p.game === game)).toHaveLength(count);
    }
    for (const pack of packs.packs)
      for (const preset of pack.presets) {
        expect(defaultCatalog.byId.get(preset.skill)?.levels[preset.level]).toBeDefined();
      }
  });
});
