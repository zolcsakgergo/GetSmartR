import { checkAnswer } from "./answers.ts";
import { getSkill } from "./catalog.ts";
import { generateQuestion } from "./generators.ts";
import type { AnswerValue, Catalog, Question } from "./types.ts";

/** The knot is this many notches from the middle when a team has won the rope. */
export const TUG_NOTCHES = 10;
/** One notch is half a right answer of lead per member, so a team of 13 is not behind a team of 14. */
const NOTCH_PER_ANSWER = 2;
/** The bell: a round the host does not size lasts this long. */
export const TUG_BELL_MS = 180_000;

export interface TugMember {
  id: string;
  /** The kid's own level per skill. */
  levels: Record<string, number>;
}

export interface TugSide {
  id: string;
  members: TugMember[];
}

export interface TugConfig {
  catalog: Catalog;
  seed: string;
  skills: string[];
  mode: "own-level" | "same-questions";
  /** The levels everyone plays in same-questions mode, and the fallback for a skill a kid has no level for. */
  levels: Record<string, number>;
  /** Two sides: a team, or a single kid. */
  sides: TugSide[];
}

export interface TugState {
  readonly config: TugConfig;
  readonly side: Readonly<Record<string, number>>;
  readonly asked: Readonly<Record<string, number>>;
  readonly right: Readonly<Record<string, number>>;
  readonly wrong: Readonly<Record<string, number>>;
}

export type TugAction = { kind: "answer"; value: AnswerValue };

export function initTug(config: TugConfig): TugState {
  if (config.sides.length !== 2) throw new RangeError("Tug of War has two sides");
  if (config.sides.some((s) => s.members.length === 0))
    throw new RangeError("Every side of Tug of War needs a member");
  const members = config.sides.flatMap((s, i) => s.members.map((m) => [m.id, i] as const));
  const zero = Object.fromEntries(members.map(([id]) => [id, 0]));
  return {
    config,
    side: Object.fromEntries(members),
    asked: zero,
    right: zero,
    wrong: zero,
  };
}

/** The question this member is on: a stream at their own level, or the shared one in same-questions mode. */
export function tugQuestion(s: TugState, member: string): Question | null {
  const me = s.config.sides.flatMap((x) => x.members).find((m) => m.id === member);
  if (!me || tugKnot(s) === null) return null;
  const { catalog, skills, mode, levels, seed } = s.config;
  const index = s.asked[member] ?? 0;
  const skill = skills[index % skills.length];
  if (skill === undefined) return null;
  const top = getSkill(catalog, skill).levels.length - 1;
  const own = mode === "own-level" ? me.levels[skill] : undefined;
  const level = Math.max(0, Math.min(top, own ?? levels[skill] ?? 0));
  return generateQuestion(
    catalog,
    mode === "own-level" ? `${seed}|${member}` : seed,
    skill,
    level,
    index,
  );
}

/** Right answers per member: the pull of a side. */
export function tugPull(s: TugState, side: number): number {
  const members = s.config.sides[side]?.members ?? [];
  const sum = members.reduce((n, m) => n + (s.right[m.id] ?? 0), 0);
  return members.length === 0 ? 0 : sum / members.length;
}

/** Where the knot sits: positive when the first side leads, from -10 to 10. */
export function ropeKnot(pullFirst: number, pullSecond: number): number {
  const lead = Math.trunc((pullFirst - pullSecond) * NOTCH_PER_ANSWER);
  return Math.max(-TUG_NOTCHES, Math.min(TUG_NOTCHES, lead));
}

/** The knot, or null once a side has pulled it all the way over and the game is won. */
function tugKnot(s: TugState): number | null {
  const knot = ropeKnot(tugPull(s, 0), tugPull(s, 1));
  return Math.abs(knot) >= TUG_NOTCHES ? null : knot;
}

export const tugOver = (s: TugState): boolean => tugKnot(s) === null;

/** A right answer pulls the rope; a wrong one only moves the member on to their next question. */
export function actTug(s: TugState, member: string, action: TugAction): TugState {
  const q = tugQuestion(s, member);
  if (!q || action.kind !== "answer") return s;
  const right = checkAnswer(q.answer, action.value);
  return {
    ...s,
    asked: { ...s.asked, [member]: (s.asked[member] ?? 0) + 1 },
    right: right ? { ...s.right, [member]: (s.right[member] ?? 0) + 1 } : s.right,
    wrong: right ? s.wrong : { ...s.wrong, [member]: (s.wrong[member] ?? 0) + 1 },
  };
}

export interface TugPublic {
  /** Positive when the first side leads. */
  knot: number;
  sides: { id: string; size: number; right: number }[];
  over: boolean;
}

/** What every seat may see: the rope and each side's answers, never a question. */
export function tugPublic(s: TugState): TugPublic {
  const knot = ropeKnot(tugPull(s, 0), tugPull(s, 1));
  return {
    knot,
    over: Math.abs(knot) >= TUG_NOTCHES,
    sides: s.config.sides.map((x) => ({
      id: x.id,
      size: x.members.length,
      right: x.members.reduce((n, m) => n + (s.right[m.id] ?? 0), 0),
    })),
  };
}

/** Notches a side holds (0 when it is level or behind), and its right and wrong answers. */
export function tugResult(s: TugState, sideId: string) {
  const i = s.config.sides.findIndex((x) => x.id === sideId);
  const knot = ropeKnot(tugPull(s, 0), tugPull(s, 1));
  const members = s.config.sides[i]?.members ?? [];
  const sum = (m: Readonly<Record<string, number>>) =>
    members.reduce((n, x) => n + (m[x.id] ?? 0), 0);
  return {
    notches: Math.max(0, i === 0 ? knot : -knot),
    pull: tugPull(s, Math.max(0, i)),
    right: sum(s.right),
    wrong: sum(s.wrong),
  };
}
