import namesJson from "@getsmartr/content/names.json" with { type: "json" };
import type { Locale } from "@getsmartr/core";
import { randomBelow } from "./codes.ts";

interface NameLists {
  adjectives: string[];
  animals: string[];
}
const LISTS = namesJson as Record<Locale, NameLists>;

export const AVATARS = [
  "🦦",
  "🐼",
  "🦊",
  "🦉",
  "🐬",
  "🐧",
  "🐨",
  "🐯",
  "🐰",
  "🐢",
  "🦅",
  "🐺",
  "🦔",
  "🐳",
  "🦁",
  "🐸",
];

const pick = <T>(items: readonly T[]): T => items[randomBelow(items.length)] as T;

/** A fresh "Brave Otter". The reroll button calls this again. Never contains anything typed by a person. */
export function generateName(locale: Locale): string {
  const list = LISTS[locale];
  return `${pick(list.adjectives)} ${pick(list.animals)}`;
}

export const generateAvatar = (): string => pick(AVATARS);

/** What the reroll button shows: a new name and a new avatar. */
export const rollIdentity = (locale: Locale): { nickname: string; avatar: string } => ({
  nickname: generateName(locale),
  avatar: generateAvatar(),
});

/**
 * True for "Adjective Animal" from either language's lists, optionally followed by " 2".." 99" which the host
 * adds when two kids roll the same name. The host refuses anything else, so a modified client cannot put a
 * real name on the board.
 */
export function isGeneratedName(name: string): boolean {
  const m = /^(\S+) (\S+?)(?: ([2-9]|[1-9][0-9]))?$/u.exec(name);
  if (!m) return false;
  const [, adjective, animal] = m;
  return (["en", "hu"] as const).some(
    (l) =>
      LISTS[l].adjectives.includes(adjective as string) &&
      LISTS[l].animals.includes(animal as string),
  );
}

export function isAvatar(value: string): boolean {
  return AVATARS.includes(value);
}

/** Makes `wanted` unique among `taken` by adding " 2", " 3", and so on. */
export function uniqueName(wanted: string, taken: ReadonlySet<string>): string {
  if (!taken.has(wanted)) return wanted;
  for (let n = 2; n < 100; n++) if (!taken.has(`${wanted} ${n}`)) return `${wanted} ${n}`;
  return wanted;
}
