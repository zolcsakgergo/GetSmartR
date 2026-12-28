import {
  type AnswerValue,
  type Catalog,
  type GameState,
  type LegacyGameId,
  type Minigame,
  minigames,
  type Question,
  type RoomMode,
} from "@getsmartr/core";
import { catalogFor, type Levels, learnerFromLevels } from "./levels.ts";

/** A held answer: its value, the time it scored in and the time it rated in. */
export type ReplayedAnswer = { v: AnswerValue; s: number; r: number };

/** The games each kid runs in their own browser; the host replays their answers to agree. */
export const legacyGame = (id: string): Minigame => minigames[id as LegacyGameId];

/** A kid's own game as a round starts it, built the same way on the host and on the kid's page. */
export function initGame(
  catalog: Catalog,
  round: {
    gameId: string;
    mode: RoomMode;
    skills: readonly string[];
    durationMs: number;
    target?: number | undefined;
    lives?: number | undefined;
    sums?: number | undefined;
  },
  seed: string,
  playerId: string,
  levels: Levels,
  own: Levels,
): GameState {
  return legacyGame(round.gameId).init({
    gameId: round.gameId as LegacyGameId,
    catalog: catalogFor(catalog, round.sums),
    seed,
    playerId,
    mode: round.mode,
    skillIds: round.skills as string[],
    levels,
    learner: learnerFromLevels(catalog, own),
    durationMs: round.durationMs,
    ...(round.target === undefined ? {} : { target: round.target }),
    ...(round.lives === undefined ? {} : { lives: round.lives }),
  });
}

/**
 * Takes one answer into a kid's own game, as the host does and as a kid's page does again after a reload. It is
 * scored in the time the host believed and rated in the time the kid reported, which picks the next question.
 */
export function gradeAnswer(
  game: Minigame,
  state: GameState,
  question: Question,
  value: AnswerValue,
  scoredMs: number,
  ratedMs: number,
) {
  const out = game.answer(state, question, value, scoredMs);
  if (!out.outcome || ratedMs === scoredMs) return out;
  const rated = game.answer(state, question, value, ratedMs);
  return { ...out, state: { ...out.state, learner: rated.state.learner } };
}

/** Takes the answers the host holds into a fresh game, stopping at one the game cannot take. */
export function replay(state: GameState, answers: readonly ReplayedAnswer[]): GameState {
  const game = legacyGame(state.config.gameId);
  for (const { v, s, r } of answers) {
    const next = game.next(state);
    if (next.done) break;
    const out = gradeAnswer(game, state, next.question, v, s, r);
    state = out.state;
  }
  return state;
}
