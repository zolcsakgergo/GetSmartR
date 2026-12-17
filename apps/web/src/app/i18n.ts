import { type Locale, t } from "@getsmartr/core";

let current: Locale = "en";

export const lang = (): Locale => current;
export function setLang(next: Locale): void {
  current = next;
  document.documentElement.lang = next;
}

/** A UI string in the page language, with {name} placeholders filled in. A missing key throws, so a typo shows up at once. */
export function ui(key: string, vars: Record<string, string | number> = {}): string {
  return t(current, `ui.${key}`).replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ""));
}
export const skillName = (id: string): string => t(current, `skill.${id}`);
export const gameName = (id: string): string => t(current, `game.${id}`);
export const modeName = (mode: "own-level" | "same-questions"): string =>
  t(current, mode === "own-level" ? "mode.ownLevel" : "mode.sameQuestions");
export const browserLang = (): Locale =>
  navigator.language.toLowerCase().startsWith("hu") ? "hu" : "en";
