import { bin, type Expr, evalExpr, group, num as lit, neg, pow, X } from "./expr.ts";
import { type Generator, num } from "./genutil.ts";

const answer = (expr: Expr) => {
  const value = evalExpr(expr);
  return value.d === 1
    ? { kind: "number" as const, value: value.n }
    : { kind: "fraction" as const, n: value.n, d: value.d };
};

export const exprGenerators: Record<string, Generator> = {
  "expr.steps"(rng, p) {
    const max = num(p, "max", 10);
    const min = num(p, "min", 1);
    const steps = num(p, "steps", 2);
    const signed = p.negatives === true || p.belowZero === true;
    let expr: Expr = lit(rng.int(min, max));
    if (p.powers === true) expr = pow(lit(rng.int(2, Math.min(max, 10))), 2);
    for (let i = 0; i < steps; i++) {
      const n = rng.int(Math.max(1, min), max);
      const operand = lit(n);
      const op = rng.pick(["+", "-", "*", "/"] as const);
      const left = p.brackets === true && i > 0 ? group(expr) : expr;
      expr =
        op === "/"
          ? bin("/", group(bin("*", left, operand)), operand)
          : op === "-" && !signed && evalExpr(expr).n < n
            ? bin("-", operand, left)
            : bin(op, left, operand);
    }
    if (p.negatives === true && rng.next() < 0.5) expr = neg(group(expr));
    return { body: { op: "expr", expr, signed }, answer: answer(expr) };
  },
  "expr.target"(rng, p) {
    const target = num(p, "target", rng.int(1, 20));
    const max = num(p, "max", 10);
    const offset = rng.int(1, max);
    const base = rng.int(2, 8);
    const difference = target - base * base;
    const expr =
      max <= 10
        ? bin("+", lit(target - offset), lit(offset))
        : max <= 20
          ? bin("-", group(bin("+", lit(target), lit(offset))), lit(offset))
          : difference < 0
            ? bin("-", pow(lit(base), 2), lit(-difference))
            : bin("+", pow(lit(base), 2), lit(difference));
    return { body: { op: "expr", expr }, answer: answer(expr) };
  },
  "equation.linear"(rng, p) {
    const max = num(p, "max", 10);
    const solution = rng.int(1, max);
    const coefficient = rng.int(2, max);
    const constant = rng.int(1, max);
    const left = bin("+", bin("*", lit(coefficient), X, true), lit(constant));
    return {
      body: { op: "equation", left, right: lit(coefficient * solution + constant) },
      answer: { kind: "number", value: solution },
      prefix: "x =",
    };
  },
  "fraction.of"(rng, p) {
    const d = rng.int(2, num(p, "maxDenominator", 8));
    const n = rng.int(1, d - 1);
    const expr: Expr = { t: "fracOf", n, d, e: lit(d * rng.int(1, 10)) };
    return { body: { op: "expr", expr }, answer: answer(expr) };
  },
  "mental.halfdouble"(rng, p) {
    const value = rng.int(1, num(p, "max", 20));
    const expr: Expr =
      rng.next() < 0.5 ? { t: "half", e: lit(value * 2) } : { t: "double", e: lit(value) };
    return { body: { op: "expr", expr }, answer: answer(expr) };
  },
  measure(rng, p) {
    const kind = rng.pick([
      "squarePerimeter",
      "rectanglePerimeter",
      "triangleAngle",
      "straightAngle",
      "metresToCm",
    ] as const);
    const max = num(p, "max", 20);
    const a = rng.int(1, max);
    const b = rng.int(1, max);
    const value =
      kind === "squarePerimeter"
        ? 4 * a
        : kind === "rectanglePerimeter"
          ? 2 * (a + b)
          : kind === "triangleAngle"
            ? 180 - a - b
            : kind === "straightAngle"
              ? 180 - a
              : 100 * a;
    return {
      body: { op: "measure", kind, a, b },
      answer: { kind: "number", value },
      unit: kind === "triangleAngle" || kind === "straightAngle" ? "°" : "cm",
    };
  },
};
