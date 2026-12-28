import { type Locale, t } from "@getsmartr/core";

let current: Locale = "en";

export const lang = (): Locale => current;
export function setLang(next: Locale): void {
  current = next;
  document.documentElement.lang = next;
}

const later: Record<Locale, Record<string, string>> = { en: {}, hu: {} };
/** Adds words that arrive after the page, such as a game's own; they are looked up before the catalog. */
export function addStrings(en: Record<string, string>, hu: Record<string, string>): void {
  Object.assign(later.en, en);
  Object.assign(later.hu, hu);
}

/**
 * A UI string in the page language, with {name} placeholders filled in. A missing key throws, so a typo shows up at once.
 * {s} is the English plural ending: gone when `n` is 1. Hungarian counts in the singular, so its strings have none.
 */
export function ui(key: string, vars: Record<string, string | number> = {}): string {
  return (later[current][key] ?? t(current, `ui.${key}`)).replace(/\{(\w+)\}/g, (_, k: string) =>
    String(vars[k] ?? (k === "s" && vars.n !== 1 ? k : "")),
  );
}
/** A score in its unit, such as 1 creature. */
export const scored = (n: number, unit: string): string => `${n} ${ui(`unit.${unit}`, { n })}`;
export const skillName = (id: string): string => t(current, `skill.${id}`);
export const gameName = (id: string): string => t(current, `game.${id}`);
export const modeName = (mode: "own-level" | "same-questions"): string =>
  t(current, mode === "own-level" ? "mode.ownLevel" : "mode.sameQuestions");
export const browserLang = (): Locale =>
  navigator.language.toLowerCase().startsWith("hu") ? "hu" : "en";

/** A screen's own words, in the language chosen. */
export const word = (en: string, hu: string) => (lang() === "en" ? en : hu);

export const zooFinalRule = () =>
  word(
    "First finalist home wins. If time runs out, the finalist furthest along wins.",
    "Az a döntős nyer, aki elsőként célba ér. Ha lejár az idő, az nyer, aki a legmesszebb jutott.",
  );
export const zooDrawRule = () =>
  word(
    "A draw decided the tied places at the start.",
    "A rajtnál holtversenyben állók helyéről sorsolás döntött.",
  );
