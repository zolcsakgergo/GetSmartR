import skillsStringsEn from "@getsmartr/content/strings/en.json" with { type: "json" };
import skillsStringsHu from "@getsmartr/content/strings/hu.json" with { type: "json" };
import wordEn from "@getsmartr/content/wordproblems/en.json" with { type: "json" };
import wordHu from "@getsmartr/content/wordproblems/hu.json" with { type: "json" };
import { type Expr, type RenderWords, renderExpr } from "./expr.ts";
import type { Rng } from "./prng.ts";
import type { Locale, Question } from "./types.ts";

export const strings: Record<Locale, Record<string, string>> = {
  en: skillsStringsEn,
  hu: skillsStringsHu,
};

export const wordProblemTemplates: Record<Locale, Record<string, string[]>> = {
  en: wordEn,
  hu: wordHu,
};

export function t(locale: Locale, key: string): string {
  const text = strings[locale][key];
  if (text === undefined) throw new Error(`Missing ${locale} string ${key}`);
  return text;
}

/** Hungarian writes decimals with a comma. */
export const formatNumber = (value: number, locale: Locale): string =>
  locale === "hu" ? String(value).replace(".", ",") : String(value);

const fill = (template: string, values: Record<string, string>): string =>
  template.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);

const wordsFor = (locale: Locale): RenderWords => ({
  half: (x) => fill(t(locale, "expr.half"), { x }),
  double: (x) => fill(t(locale, "expr.double"), { x }),
  fracOf: (n, d, x) => fill(t(locale, "expr.fracOf"), { n: String(n), d: String(d), x }),
});

/** An expression in the printed-card style of the language: × ÷ − in English, · : − in Hungarian. */
export const exprText = (e: Expr, locale: Locale): string =>
  renderExpr(e, locale, wordsFor(locale));

const SYMBOL = { add: "+", sub: "−", mul: "×", div: "÷" } as const;

/** The question as a plain equation, e.g. "7 + ? = 12". Wording around it comes from the UI. */
export function questionText(q: Question, locale: Locale): string {
  const n = (v: number) => formatNumber(v, locale);
  switch (q.op) {
    case "printed":
      return q.text[locale];
    case "expr":
      return `${exprText(q.expr, locale)} = ?`;
    case "equation":
      return `${exprText(q.left, locale)} = ${exprText(q.right, locale)}`;
    case "measure":
      return fill(t(locale, `measure.${q.kind}`), { a: n(q.a), b: n(q.b ?? 0) });
    case "compare":
      return `${n(q.a)} ? ${n(q.b)}`;
    case "missing": {
      const sign = q.sign === "+" ? "+" : "−";
      const left = q.hole === "left" ? "?" : n(q.left);
      const right = q.hole === "right" ? "?" : n(q.right);
      return `${left} ${sign} ${right} = ${n(q.total)}`;
    }
    default:
      return `${n(q.a)} ${SYMBOL[q.op]} ${n(q.b)} = ?`;
  }
}

/** A word problem for an arithmetic or measure question, or null for ops without templates. */
export function wordProblem(q: Question, locale: Locale, rng: Rng): string | null {
  if (
    q.op === "printed" ||
    q.op === "compare" ||
    q.op === "missing" ||
    q.op === "expr" ||
    q.op === "equation"
  ) {
    return null;
  }
  const key = q.op === "measure" ? `measure.${q.kind}` : q.op;
  const templates = wordProblemTemplates[locale][key];
  if (!templates || templates.length === 0) return null;
  const b = q.op === "measure" ? (q.b ?? 0) : q.b;
  return fill(rng.pick(templates), { a: formatNumber(q.a, locale), b: formatNumber(b, locale) });
}
