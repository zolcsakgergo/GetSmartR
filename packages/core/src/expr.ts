import type { Locale } from "./types.ts";

/** An exact rational with a positive denominator, always in lowest terms. */
export interface Frac {
  n: number;
  d: number;
}

export type Expr =
  | { t: "num"; v: number }
  /** The unknown of a linear equation. */
  | { t: "x" }
  | { t: "neg"; e: Expr }
  /** Brackets the author wrote, kept even where precedence would not need them: (24 − 6) − 6. */
  | { t: "group"; e: Expr }
  /** `implicit` writes 3x and 12(x + 9) without a sign. */
  | { t: "bin"; op: "+" | "-" | "*" | "/"; l: Expr; r: Expr; implicit?: boolean }
  | { t: "pow"; base: Expr; exp: number }
  | { t: "half"; e: Expr }
  | { t: "double"; e: Expr }
  /** n/d of e, as in "3/4 of 20". */
  | { t: "fracOf"; n: number; d: number; e: Expr };

export const num = (v: number): Expr => ({ t: "num", v });
export const neg = (e: Expr): Expr => ({ t: "neg", e });
export const group = (e: Expr): Expr => ({ t: "group", e });
export const bin = (op: "+" | "-" | "*" | "/", l: Expr, r: Expr, implicit = false): Expr =>
  implicit ? { t: "bin", op, l, r, implicit } : { t: "bin", op, l, r };
export const pow = (base: Expr, exp: number): Expr => ({ t: "pow", base, exp });
export const X: Expr = { t: "x" };

const gcd = (a: number, b: number): number => (b === 0 ? Math.abs(a) : gcd(b, a % b));

function safe(value: number): number {
  if (!Number.isSafeInteger(value)) throw new RangeError("Expression is too large to be exact");
  return value;
}

export function frac(n: number, d = 1): Frac {
  safe(n);
  safe(d);
  if (d === 0) throw new RangeError("Division by zero");
  const g = gcd(n, d) || 1;
  const sign = d < 0 ? -1 : 1;
  return { n: safe((sign * n) / g), d: safe((sign * d) / g) };
}

const fadd = (a: Frac, b: Frac): Frac => frac(safe(a.n * b.d) + safe(b.n * a.d), safe(a.d * b.d));
const fsub = (a: Frac, b: Frac): Frac => fadd(a, { n: -b.n, d: b.d });
const fmul = (a: Frac, b: Frac): Frac => frac(safe(a.n * b.n), safe(a.d * b.d));
const fdiv = (a: Frac, b: Frac): Frac => frac(safe(a.n * b.d), safe(a.d * b.n));
const fpow = (a: Frac, exp: number): Frac => {
  if (!Number.isInteger(exp) || exp < 0) throw new RangeError("Exponents are whole numbers");
  let out = frac(1);
  for (let i = 0; i < exp; i++) out = fmul(out, a);
  return out;
};

export const isWhole = (f: Frac): boolean => f.d === 1;

/** The value when the x coefficient cancels to zero; rejects division by zero and overflow. */
export function evalExpr(e: Expr): Frac {
  const lin = evalLinear(e);
  if (lin.a.n !== 0) throw new Error("Expression contains x");
  return lin.b;
}

/** a·x + b, the only shape an equation side may take. */
export interface Linear {
  a: Frac;
  b: Frac;
}

const ZERO = frac(0);

const lconst = (b: Frac): Linear => ({ a: ZERO, b });
const isConst = (l: Linear): boolean => l.a.n === 0;

/** Evaluates an expression that may contain x, as long as x is never multiplied by x or divided by. */
export function evalLinear(e: Expr): Linear {
  switch (e.t) {
    case "num":
      return lconst(frac(e.v));
    case "x":
      return { a: frac(1), b: ZERO };
    case "group":
      return evalLinear(e.e);
    case "neg": {
      const l = evalLinear(e.e);
      return { a: frac(-l.a.n, l.a.d), b: frac(-l.b.n, l.b.d) };
    }
    case "half":
      return scale(evalLinear(e.e), frac(1, 2));
    case "double":
      return scale(evalLinear(e.e), frac(2));
    case "fracOf":
      return scale(evalLinear(e.e), frac(e.n, e.d));
    case "pow": {
      const base = evalLinear(e.base);
      if (!isConst(base)) {
        if (e.exp === 1) return base;
        if (e.exp === 0) return lconst(frac(1));
        throw new Error("x may not be raised to a power");
      }
      return lconst(fpow(base.b, e.exp));
    }
    case "bin": {
      const l = evalLinear(e.l);
      const r = evalLinear(e.r);
      switch (e.op) {
        case "+":
          return { a: fadd(l.a, r.a), b: fadd(l.b, r.b) };
        case "-":
          return { a: fsub(l.a, r.a), b: fsub(l.b, r.b) };
        case "*":
          if (isConst(l)) return scale(r, l.b);
          if (isConst(r)) return scale(l, r.b);
          throw new Error("x may not be multiplied by x");
        case "/":
          if (!isConst(r)) throw new Error("x may not be a divisor");
          return scale(l, frac(r.b.d, r.b.n));
      }
    }
  }
}

function scale(l: Linear, k: Frac): Linear {
  return { a: fmul(l.a, k), b: fmul(l.b, k) };
}

/** The x that makes both sides equal, or null when x cancels out (no single solution). */
export function solveLinear(left: Expr, right: Expr): Frac | null {
  const l = evalLinear(left);
  const r = evalLinear(right);
  const a = fsub(l.a, r.a);
  if (a.n === 0) return null;
  return fdiv(fsub(r.b, l.b), a);
}

const PREC = { "+": 1, "-": 1, "*": 2, "/": 2 } as const;

/** Binding strength of the outermost operator, used to decide where brackets are needed. */
function prec(e: Expr): number {
  switch (e.t) {
    case "bin":
      return e.implicit ? 3 : PREC[e.op];
    case "neg":
      return 3;
    case "half":
    case "double":
    case "fracOf":
      return 0;
    default:
      return 5;
  }
}

const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹";

const superscript = (n: number): string =>
  String(n)
    .split("")
    .map((c) => SUPERSCRIPT[Number(c)])
    .join("");

export interface RenderWords {
  half: (x: string) => string;
  double: (x: string) => string;
  fracOf: (n: number, d: number, x: string) => string;
}

const SIGNS = {
  en: { "*": "×", "/": "÷" },
  hu: { "*": "·", "/": ":" },
} as const;

/**
 * Writes an expression the way the printed cards do: × ÷ − in English, · : − in Hungarian, brackets only
 * where precedence needs them or the author grouped. The minus sign is always U+2212.
 */
export function renderExpr(e: Expr, locale: Locale, words: RenderWords): string {
  const go = (x: Expr): string => renderExpr(x, locale, words);
  const wrap = (x: Expr, need: boolean): string => (need ? `(${go(x)})` : go(x));
  switch (e.t) {
    case "num":
      return String(e.v).replace("-", "−");
    case "x":
      return "x";
    case "group":
      return `(${go(e.e)})`;
    case "neg":
      return `−${wrap(e.e, e.e.t === "neg" || prec(e.e) < 3)}`;
    case "pow":
      return `${wrap(e.base, (e.base.t !== "num" && e.base.t !== "x") || (e.base.t === "num" && e.base.v < 0))}${superscript(e.exp)}`;
    case "half":
      return words.half(wrap(e.e, prec(e.e) < 5));
    case "double":
      return words.double(wrap(e.e, prec(e.e) < 5));
    case "fracOf":
      return words.fracOf(e.n, e.d, wrap(e.e, prec(e.e) < 5));
    case "bin": {
      if (e.implicit)
        return `${wrap(e.l, prec(e.l) < 5)}${wrap(e.r, e.r.t !== "x" && e.r.t !== "group")}`;
      const p = PREC[e.op];
      const left = wrap(e.l, prec(e.l) < p);
      // Negative right operands read as 9 × (−10); equal precedence on the right needs brackets
      // after − and ÷ because 10 − (3 + 2) is not 10 − 3 + 2.
      const rp = prec(e.r);
      const needRight =
        e.r.t === "neg" ||
        (e.r.t === "num" && e.r.v < 0) ||
        rp < p ||
        (rp === p && (e.op === "-" || e.op === "/"));
      const sign = e.op === "+" ? "+" : e.op === "-" ? "−" : SIGNS[locale][e.op];
      return `${left} ${sign} ${wrap(e.r, needRight)}`;
    }
  }
}
