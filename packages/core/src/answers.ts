import type { Rng } from "./prng.ts";
import type { AnswerSpec, AnswerValue, Locale, Question } from "./types.ts";

/** Whether a submitted value is right. Wrong shapes are simply wrong, never errors. */
export function checkAnswer(answer: AnswerSpec, value: AnswerValue): boolean {
  switch (answer.kind) {
    case "number":
      return typeof value === "number" && value === answer.value;
    case "choice":
      return typeof value === "number" && value === answer.correct;
    case "truefalse":
      return typeof value === "boolean" && value === answer.value;
    case "fraction": {
      if (value === null || typeof value !== "object" || Array.isArray(value) || !("n" in value))
        return false;
      const { n, d } = value as { n: number; d: number };
      if (
        !Number.isSafeInteger(n) ||
        !Number.isSafeInteger(d) ||
        d === 0 ||
        !Number.isSafeInteger(answer.n) ||
        !Number.isSafeInteger(answer.d) ||
        answer.d === 0
      )
        return false;
      return BigInt(n) * BigInt(answer.d) === BigInt(answer.n) * BigInt(d);
    }
    case "code":
      return typeof value === "string" && value === answer.digits;
    case "ordering":
      return (
        Array.isArray(value) &&
        value.length === answer.order.length &&
        value.every((v, i) => v === answer.order[i])
      );
  }
}

/** Printed cards and Hungarian keyboards give the true minus sign (U+2212); it reads as the hyphen-minus. */
const minusToHyphen = (text: string): string => text.replaceAll("\u2212", "-");

const INTEGER = /^-?\d+$/;
const DECIMAL = /^-?\d+[.,]\d+$/;

/**
 * Reads a typed number. Both 3,5 and 3.5 are decimals. English also accepts 1,000 as a thousand;
 * Hungarian groups digits with spaces and so reads 1,000 as 1.0. Anything with other text is rejected.
 */
export function parseNumber(text: string, locale: Locale): number | null {
  let t = minusToHyphen(text.trim());
  if (locale === "hu") t = t.replace(/(?<=\d)[\s  ](?=\d{3}\b)/g, "");
  if (locale === "en" && /^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) t = t.replace(/,/g, "");
  if (INTEGER.test(t)) return Number(t);
  if (DECIMAL.test(t)) return Number(t.replace(",", "."));
  return null;
}

/** Reads "3/4" or "-3/4" into a fraction. The sign belongs to the numerator; the denominator is positive. */
export function parseFraction(text: string): { n: number; d: number } | null {
  const m = /^\s*(-?)\s*(\d+)\s*\/\s*(\d+)\s*$/.exec(minusToHyphen(text));
  if (!m) return null;
  const n = Number(m[2]);
  const d = Number(m[3]);
  return d === 0 ? null : { n: m[1] ? -n : n, d };
}

/** Reads a vault code: digits only, as text, so leading zeros survive. Spaces around it are ignored. */
export function parseCode(text: string): string | null {
  const t = text.trim();
  return /^\d+$/.test(t) ? t : null;
}

/** Turns typed text into a value for the answer kind, or null when it cannot be read. */
export function parseAnswer(
  text: string,
  kind: AnswerSpec["kind"],
  locale: Locale,
): AnswerValue | null {
  switch (kind) {
    case "number":
    case "choice":
      return parseNumber(text, locale);
    case "fraction":
      return parseFraction(text);
    case "code":
      return parseCode(text);
    case "truefalse":
      return null;
    case "ordering": {
      const parts = text.split(/[\s;]+/).filter(Boolean);
      const values = parts.map((p) => parseNumber(p, locale));
      return values.length > 0 && values.every((v) => v !== null) ? (values as number[]) : null;
    }
  }
}

/**
 * Turns a numeric question into choice-of-four. Wrong options come from common mistakes, in this order:
 * forgotten carry or borrow, the wrong operation, off by one, off by ten.
 */
export function toChoiceQuestion(question: Question, rng: Rng): Question {
  if (question.answer.kind !== "number") return question;
  const correct = question.answer.value;
  const candidates: number[] = [];
  switch (question.op) {
    case "add":
      candidates.push(
        hasCarryError(question.a, question.b) ? correct - 10 : correct,
        Math.abs(question.a - question.b),
      );
      break;
    case "sub":
      candidates.push(
        question.a % 10 < question.b % 10 ? correct + 10 : correct,
        question.a + question.b,
      );
      break;
    case "mul":
      candidates.push(question.a + question.b);
      break;
    case "div":
      candidates.push(question.a - question.b, question.a * question.b);
      break;
    case "missing":
      candidates.push(question.total, question.left + question.right);
      break;
    case "expr":
    case "equation":
    case "measure":
    case "printed":
      candidates.push(-correct);
      break;
    case "compare":
      return question;
  }
  candidates.push(correct + 1, correct - 1, correct + 10, correct - 10, correct + 2, correct - 2);
  const wrong: number[] = [];
  for (const c of candidates) {
    if ((c >= 0 || correct < 0) && c !== correct && !wrong.includes(c)) wrong.push(c);
    if (wrong.length === 3) break;
  }
  const options = rng.shuffle([correct, ...wrong]);
  return {
    ...question,
    answer: { kind: "choice", options: options.map(String), correct: options.indexOf(correct) },
  };
}

const hasCarryError = (a: number, b: number): boolean => (a % 10) + (b % 10) >= 10;

/**
 * A question with the number the asker must find taken out: a missing-number question carries both operands, and the
 * one in the hole is the answer. Everything else a kid is shown stays.
 */
export function withoutHiddenOperand<T extends { op: string }>(q: T): T {
  const m = q as unknown as { op: string; hole?: "left" | "right" };
  if (m.op !== "missing" || !m.hole) return q;
  const { [m.hole]: _hidden, ...rest } = m as Record<string, unknown>;
  return rest as unknown as T;
}
