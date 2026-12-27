import type { Catalog, Learner, RoomMode } from "@getsmartr/core";
import type * as z from "zod/mini";
import type { Levels } from "../levels.ts";
import type { RoundSettings, Tiebreak, Unit } from "../protocol.ts";

/**
 * A hosted game as the host sees it: one state per table, advanced only by actions the host accepts. Every
 * driver lives in its own file and is loaded on first use, so a room that never plays Conquest never downloads it.
 */

/**
 * Paces from the zoo gate to the waterfall, here so the class screen reads it without loading the game. In a
 * module of its own named zoo-*, the size gate would count it as the game inside the first load and refuse it.
 */
export const ZOO_COURSE = 24;
/** The 5-minute race's paces; `settings.course` names it, and a round without one runs `ZOO_COURSE`. */
export const ZOO_LONG_COURSE = 56;
/** The 5-minute race's paces before crates were cracked, which a saved round still names. */
export const ZOO_OLD_LONG_COURSE = 60;

/** The short-race rate keeps the rounded goal reachable for small classes in the offer simulation. */
export const zooStarGoal = (course: number, children: number) =>
  Math.round(Math.max(1, children) * (course === ZOO_COURSE ? 0.59 : 1.5));

/** Big Gulp: how many fish of one number bring the next, and how many eaten make a child each size. */
export const GULP = { run: 4, sizes: [0, 4, 10, 20] } as const;
/** A fish of Big Gulp: where it was at `born`, in widths of the water, and how many widths a second it swims. */
export type GulpFish = {
  id: number;
  lane: number;
  kind: number;
  dir: 1 | -1;
  x0: number;
  born: number;
  speed: number;
  text: string;
};
/** Where a fish is `at` ms into the round; the host and the screen must agree on it. */
export const gulpX = (f: GulpFish, at: number) =>
  f.x0 + f.dir * f.speed * (Math.max(0, at - f.born) / 1000);

export interface SeatInfo {
  id: string;
  /** The kid's own level per skill. */
  levels: Levels;
  learner: Learner;
}

/** Where new sums come from: a skill at a level, with the generator's parameters or the card kind fixed. */
export interface SumSource {
  skill: string;
  level: number;
  params?: Record<string, unknown>;
  /** Every card from here asks for a double or a half. */
  twice?: boolean;
}

export interface HostedInit {
  seats: SeatInfo[];
  seed: string;
  catalog: Catalog;
  skills: string[];
  mode: RoomMode;
  /** The levels every seat plays in same-questions mode. */
  levels: Levels;
  settings: RoundSettings;
  /** The printed deck of this game, loaded when the host chose printed play; absent for generated play. */
  deck?: unknown;
  /** The earlier `GameDriver.version` of a saved round that a reload is replaying. */
  legacy?: number;
  /** Solo Zoo Escape's levels, easiest first; `settings.startLevel` names the one a child begins on. */
  ladder?: readonly (readonly SumSource[])[];
  /** Team play: who is on each seat's team and at what level, for a game whose members each play for themselves. */
  teams?: { id: string; members: SeatInfo[] }[];
}

export interface SeatResult {
  score: number;
  unit: Unit;
  tiebreak: Tiebreak;
  right: number;
  wrong: number;
  finished: boolean;
  /** Solo games rate the kid; table games leave levels alone. */
  learner: Learner | null;
}

/**
 * What a game needs from a team that holds one of its seats. The team layer sits in the host: the game still sees
 * one seat and one action at a time, and the layer decides which kid's move becomes the seat's.
 */
export interface TeamRules {
  /** The most teams the game seats. */
  maxTeams: number;
  /**
   * Every member's own action is played for the seat as it comes, with the member's id as the acting seat, and no
   * ballots or choices are held. `need` is then always null.
   */
  each?: boolean;
  /**
   * What the seat needs now: `direct` is a choice its chooser makes (a risk, a difficulty, a map move), `stage` is a
   * choice that members' answers then settle (Tricks' cards), `answer` needs every member's answer, null is nothing.
   */
  need(
    state: unknown,
    seat: string,
    staged: Record<string, unknown> | null,
  ): "direct" | "stage" | "answer" | null;
  /** The chooser's staged choice, or null when the game does not allow it now. */
  stage?(
    state: unknown,
    seat: string,
    action: Record<string, unknown>,
  ): Record<string, unknown> | null;
  /** The seat's action a member's answer makes, with the staged choice joined to it; null when the action is no answer. */
  compose(
    staged: Record<string, unknown> | null,
    action: Record<string, unknown>,
  ): Record<string, unknown> | null;
  /** Whether the answer in the move from `before` to `after` was right. */
  right(before: unknown, after: unknown, seat: string): boolean;
}

export interface GameDriver {
  id: string;
  kind: "solo" | "table";
  /** How many kids may sit at one table. */
  seats: { min: number; max: number };
  /** Checks an action's shape before the game's own rules judge it. */
  actionSchema: z.ZodMiniType;
  /** The printed packs a host may choose, when the game has more than one. */
  packs?: readonly string[];
  /** Raised when saved actions or the view change meaning; a round keeps the version it began with. */
  version?: number;
  /** Each view carries `shownAt`, the host's time the seat was last moved on, for a card with its own clock. */
  timed?: boolean;
  /** The skills this game rates when they differ from the round's chosen ones. */
  rated?: readonly string[];
  /** Solo games: the state at `atMs` since the round's start, the same object while nothing has happened by then. */
  tick?(state: unknown, atMs: number): unknown;
  /** A move only the host may make for a seat (such as an HQ check); a kid's own action is never this. */
  hostAction?: Record<string, unknown>;
  init(input: HostedInit): unknown;
  /**
   * Adds what a move depends on beyond its own table, before `act` judges it and the log keeps it. Solo games
   * only: `tables` are the whole round's. `atMs` is the host's time since the round's start, absent in solo play.
   */
  stamp?(
    state: unknown,
    action: Record<string, unknown>,
    tables: readonly { state: unknown }[],
    atMs?: number,
  ): Record<string, unknown>;
  /** The round is over although tables are still playing, such as a knockout whose places are all taken. */
  closed?(tables: readonly { state: unknown }[]): boolean;
  /** Returns the same state object when the action is not legal, so the host can tell a refusal from a move. */
  act(state: unknown, seat: string, action: Record<string, unknown>, elapsedMs: number): unknown;
  /** What this kid may see: the table's public state and their own private part, with no answers in it. `member` is the kid on a team's seat. */
  view(state: unknown, seat: string, member?: string): Record<string, unknown>;
  /** Table games: the seats the table is waiting on now, empty once the game is over. The turn timer reads it. */
  waiting?(state: unknown): string[];
  /** Table games: the action the host plays for a seat that ran out of time, or null when there is nothing to pass. */
  pass?(state: unknown, seat: string): Record<string, unknown> | null;
  /** Present when teams may play the game. */
  team?: TeamRules;
  /** `observed` is what the host itself saw, which no kid's own clock may overrule. */
  result(state: unknown, seat: string, observed?: { finishMs: number | null }): SeatResult;
  finished(state: unknown): boolean;
}
