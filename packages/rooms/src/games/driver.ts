import type { Catalog, Learner, RoomMode } from "@getsmartr/core";
import type * as z from "zod/mini";
import type { Levels } from "../levels.ts";
import type { RoundSettings, Tiebreak, Unit } from "../protocol.ts";

/**
 * A hosted game as the host sees it: one state per table, advanced only by actions the host accepts. Every
 * driver lives in its own file and is loaded on first use, so a room that never plays Conquest never downloads it.
 */

export interface SeatInfo {
  id: string;
  /** The kid's own level per skill. */
  levels: Levels;
  learner: Learner;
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

export interface GameDriver {
  id: string;
  kind: "solo" | "table";
  /** How many kids may sit at one table. */
  seats: { min: number; max: number };
  /** Checks an action's shape before the game's own rules judge it. */
  actionSchema: z.ZodMiniType;
  /** The printed packs a host may choose, when the game has more than one. */
  packs?: readonly string[];
  /** The skills this game rates when they differ from the round's chosen ones. */
  rated?: readonly string[];
  /** A move only the host may make for a seat (such as an HQ check); a kid's own action is never this. */
  hostAction?: Record<string, unknown>;
  init(input: HostedInit): unknown;
  /** Returns the same state object when the action is not legal, so the host can tell a refusal from a move. */
  act(state: unknown, seat: string, action: Record<string, unknown>, elapsedMs: number): unknown;
  /** What this kid may see: the table's public state and their own private part, with no answers in it. */
  view(state: unknown, seat: string): Record<string, unknown>;
  /** Table games: the seats the table is waiting on now, empty once the game is over. The turn timer reads it. */
  waiting?(state: unknown): string[];
  /** Table games: the action the host plays for a seat that ran out of time, or null when there is nothing to pass. */
  pass?(state: unknown, seat: string): Record<string, unknown> | null;
  /** `observed` is what the host itself saw, which no kid's own clock may overrule. */
  result(state: unknown, seat: string, observed?: { finishMs: number | null }): SeatResult;
  finished(state: unknown): boolean;
}
