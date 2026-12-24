import {
  type Catalog,
  generateQuestion,
  type Question,
  withoutHiddenOperand,
} from "@getsmartr/core";
import * as z from "zod/mini";
import type { Levels } from "../levels.ts";
import type { HostedInit, SeatInfo } from "./driver.ts";

const int = (min: number, max: number) => z.int().check(z.gte(min), z.lte(max));

/** What a kid may send as an answer: the same shapes the engine's answer kinds accept. */
export const answerValue = z.union([
  z.number().check(z.gte(-1e9), z.lte(1e9)),
  z.boolean(),
  z.string().check(z.maxLength(16)),
  z.object({ n: int(-1e6, 1e6), d: int(-1e6, 1e6) }),
  z.array(int(-1e6, 1e6)).check(z.maxLength(12)),
]);

export const tileIndex = int(0, 48);

/** A question as a kid may see it: everything except the answer, with a choice question's options kept. */
export function hideQuestion(q: Question): Record<string, unknown> {
  const { answer, ...rest } = q;
  return {
    ...withoutHiddenOperand(rest),
    answerKind: answer.kind,
    ...(answer.kind === "choice" ? { choices: answer.options } : {}),
  };
}

/** The level each printed pack is made for, from `content/packs.json`, which a test checks this against. */
export const PACK_LEVELS = {
  fortune: {
    CORAL: 0,
    LIME: 0,
    SKY: 0,
    ORANGE: 1,
    TEAL: 1,
    PINK: 1,
    GOLD: 2,
    BLUE: 2,
    MINT: 2,
    VIOLET: 3,
    CRIMSON: 3,
    SLATE: 3,
    TURQUOISE: 4,
    MAGENTA: 4,
    INDIGO: 4,
  },
  conquest: {
    ORANGE: 0,
    TEAL: 0,
    PINK: 0,
    LIME: 0,
    GOLD: 1,
    BLUE: 1,
    MINT: 1,
    CORAL: 1,
    VIOLET: 2,
    CRIMSON: 2,
    INDIGO: 2,
    AMBER: 2,
    TURQUOISE: 3,
    MAGENTA: 3,
    SLATE: 3,
    EMERALD: 3,
    PLUM: 4,
    COPPER: 4,
    AZURE: 4,
    OLIVE: 4,
  },
  detectives: { RED: 1, ORANGE: 1, BLUE: 2, GREEN: 2, SILVER: 3, GOLD: 3 },
  tricks: {
    MINT: 1,
    CORAL: 1,
    SKY: 1,
    LIME: 1,
    ROSE: 2,
    OCEAN: 2,
    VIOLET: 2,
    TEAL: 2,
    AMBER: 3,
    EMERALD: 3,
    INDIGO: 3,
    CRIMSON: 3,
  },
  archipelago: { PURPLE: 1, BLUE: 2, GREEN: 3 },
} as const satisfies Record<string, Record<string, number>>;

/** The skill whose level picks a printed pack for each game. */
const PACK_SKILL = {
  fortune: "expr.steps",
  conquest: "expr.steps",
  archipelago: "expr.steps",
  detectives: "expr.target",
  tricks: "expr.target",
} as const;

/**
 * The printed pack a seat plays. Same questions gives everyone the host's pack; own level gives each kid the pack
 * made for their rating, taking the host's pack when it is made for that level.
 */
export function choosePack(
  game: keyof typeof PACK_LEVELS,
  input: Pick<HostedInit, "mode" | "settings" | "skills" | "levels">,
  seat: Pick<SeatInfo, "levels">,
): string {
  const table: Record<string, number> = PACK_LEVELS[game];
  const host = String(input.settings.pack ?? "").toUpperCase();
  if (input.mode === "same-questions" && host in table) return host;
  const levelOf = (levels: Levels, skill: string) => levels[skill] ?? input.levels[skill] ?? 0;
  const own = input.mode === "same-questions" ? input.levels : seat.levels;
  const primary = PACK_SKILL[game];
  const mean = input.skills.length
    ? input.skills.reduce((n, id) => n + levelOf(own, id), 0) / input.skills.length
    : 0;
  const level =
    own[primary] ?? (input.mode === "same-questions" ? input.levels[primary] : undefined) ?? mean;
  const offered = [...new Set(Object.values(table))];
  const nearest = offered.reduce((best, l) =>
    Math.abs(l - level) < Math.abs(best - level) ? l : best,
  );
  const names = Object.keys(table)
    .filter((n) => table[n] === nearest)
    .sort();
  return host in table && table[host] === nearest ? host : (names[0] as string);
}

/** Whether the host chose the printed cards of a game instead of generated ones. */
export const wantsPrinted = (settings: Record<string, string | number | boolean>): boolean =>
  settings.source === "printed";

/** The cards of a printed deck whose id starts with `prefix`, in printed order. */
export function cardsWith<T extends { id: string }>(deck: unknown, prefix: string): T[] {
  if (!Array.isArray(deck)) throw new RangeError("The printed deck is missing");
  const cards = (deck as T[]).filter((c) => c.id.startsWith(prefix));
  if (cards.length === 0) throw new RangeError(`No printed cards for ${prefix}`);
  return cards;
}

const SIGN = { add: "+", sub: "−", mul: "×", div: "÷" } as const;

/** A sum as the sea games show it, with its answer. */
export type Sum = { text: string; solution: number };

/** Draw `index` of the deck for a skill at a level, for a game that asks plain sums. */
export function sumCard(
  catalog: Catalog,
  deck: string,
  skill: string,
  level: number,
  index: number,
): Sum {
  const q = generateQuestion(catalog, deck, skill, level, index);
  if (
    !(q.op === "add" || q.op === "sub" || q.op === "mul" || q.op === "div") ||
    q.answer.kind !== "number"
  )
    throw new RangeError("This game needs arithmetic");
  return { text: `${q.a} ${SIGN[q.op]} ${q.b}`, solution: q.answer.value };
}
