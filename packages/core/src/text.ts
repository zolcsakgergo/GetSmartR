import skillsStringsEn from "@getsmartr/content/strings/en.json";
import skillsStringsHu from "@getsmartr/content/strings/hu.json";
import wordEn from "@getsmartr/content/wordproblems/en.json";
import wordHu from "@getsmartr/content/wordproblems/hu.json";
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

const SYMBOL = { add: "+", sub: "−", mul: "×", div: "÷" } as const;

/** The question as a plain equation, e.g. "7 + ? = 12". Wording around it comes from the UI. */
export function questionText(q: Question, locale: Locale): string {
  const n = (v: number) => formatNumber(v, locale);
  switch (q.op) {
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

/** A word problem for an arithmetic question, or null for ops without templates (compare, missing). */
export function wordProblem(q: Question, locale: Locale, rng: Rng): string | null {
  if (q.op === "compare" || q.op === "missing") return null;
  const templates = wordProblemTemplates[locale][q.op];
  if (!templates || templates.length === 0) return null;
  return rng
    .pick(templates)
    .replace("{a}", formatNumber(q.a, locale))
    .replace("{b}", formatNumber(q.b, locale));
}
