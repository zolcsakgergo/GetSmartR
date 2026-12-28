import namesJson from "@getsmartr/content/names.json" with { type: "json" };
import type { Locale } from "@getsmartr/core";
import { randomBelow } from "./codes.ts";

interface NameLists {
  adjectives: string[];
  animals: string[];
  /** Animals no longer rolled, still accepted from a child who holds such a name. */
  retired: string[];
}
const LISTS = namesJson as Record<Locale, NameLists>;

/** In the order of each language's animals: a name's face is the one at its animal's place. */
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

/** A name on its own, for the sample screens. */
export function generateName(locale: Locale): string {
  return rollIdentity(locale).nickname;
}

/** What the reroll button shows: a fresh "Brave Otter" and the otter's face. Never contains anything typed by a person. */
export function rollIdentity(locale: Locale): { nickname: string; avatar: string } {
  const { adjectives, animals } = LISTS[locale];
  const at = randomBelow(animals.length);
  return { nickname: `${pick(adjectives)} ${animals[at]}`, avatar: AVATARS[at] as string };
}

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
      (LISTS[l].animals.includes(animal as string) || LISTS[l].retired.includes(animal as string)),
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
