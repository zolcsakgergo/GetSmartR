import { checkAnswer } from "./answers.ts";
import { getSkill } from "./catalog.ts";
import type { gameRegistry } from "./game-registry.ts";
import { generateQuestion } from "./generators.ts";
import { DEFAULT_POINTS, type PointsConfig, type PointsResult, scoreAnswer } from "./points.ts";
import { applyAnswer, type Learner, pickLevel, ratingOf } from "./rating.ts";
import type { AnswerValue, Catalog, Question } from "./types.ts";

export type LegacyGameId = "sprint" | "race" | "survival";
export type GameId = keyof typeof gameRegistry;
/** own-level: each kid gets questions at their own level. same-questions: everyone gets the host's levels. */
export type RoomMode = "own-level" | "same-questions";

export interface GameConfig {
  gameId: LegacyGameId;
  catalog: Catalog;
  seed: string;
  playerId: string;
  mode: RoomMode;
  skillIds: string[];
  /** Levels used in same-questions mode and as the Survival starting point there. Default: level 0. */
  levels?: Record<string, number>;
  learner: Learner;
  points?: PointsConfig;
  /** Sprint length. */
  durationMs?: number;
  /** Race to N right answers. */
  target?: number;
  lives?: number;
  /** Survival: the level rises after this many right answers. */
  levelEvery?: number;
}

export interface AnswerRecord {
  index: number;
  skillId: string;
  level: number;
  right: boolean;
  elapsedMs: number;
  points: number;
}

export interface GameState {
  readonly config: GameConfig;
  readonly index: number;
  /** Time used so far: answer times plus wrong-answer pauses. */
  readonly clockMs: number;
  readonly score: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly right: number;
  readonly wrong: number;
  readonly lives: number;
  readonly fastestRightMs: number | null;
  readonly learner: Learner;
  readonly startLearner: Learner;
  readonly startLevels: Record<string, number>;
  readonly answers: readonly AnswerRecord[];
}

export type Next = { done: false; question: Question } | { done: true };

export interface Outcome {
  right: boolean;
  points: PointsResult;
}

export interface GameResult {
  gameId: LegacyGameId;
  playerId: string;
  score: number;
  right: number;
  wrong: number;
  bestStreak: number;
  fastestRightMs: number | null;
  elapsedMs: number;
  /** Race to N: true when the target was reached. Other games: true when the game ended on its own rule. */
  finished: boolean;
  livesLeft: number | null;
  learner: Learner;
}

/** The minigame contract: a pure reducer, so a host can replay any kid's answers and agree with them. */
export interface Minigame {
  id: LegacyGameId;
  init(config: GameConfig): GameState;
  next(state: GameState): Next;
  /** Returns the next state and the outcome; a late or mismatched answer changes nothing (outcome null). */
  answer(
    state: GameState,
    question: Question,
    value: AnswerValue,
    elapsedMs: number,
  ): { state: GameState; outcome: Outcome | null };
  result(state: GameState): GameResult;
}

/** The round rules a game config may leave out. Exported so the help screen quotes the rules the games play by. */
export const MINIGAME_DEFAULTS = { durationMs: 60_000, target: 10, lives: 3, levelEvery: 3 };

function startLevelsFor(config: GameConfig): Record<string, number> {
  const out: Record<string, number> = {};
  for (const id of config.skillIds) {
    const skill = getSkill(config.catalog, id);
    const fixed = config.levels?.[id] ?? 0;
    out[id] =
      config.mode === "own-level" ? pickLevel(skill, ratingOf(config.learner, id).theta) : fixed;
  }
  return out;
}

function currentLevel(state: GameState, skillId: string): number {
  const { config } = state;
  const skill = getSkill(config.catalog, skillId);
  const top = skill.levels.length - 1;
  if (config.gameId === "survival") {
    const every = config.levelEvery ?? MINIGAME_DEFAULTS.levelEvery;
    const progress = config.mode === "same-questions" ? state.index : state.right;
    return Math.min(top, (state.startLevels[skillId] ?? 0) + Math.floor(progress / every));
  }
  if (config.mode === "own-level") return pickLevel(skill, ratingOf(state.learner, skillId).theta);
  return state.startLevels[skillId] ?? 0;
}

/** Own-level questions also depend on the player, so two kids at the same level still get different ones. */
const seedFor = (config: GameConfig): string =>
  config.mode === "own-level" ? `${config.seed}:${config.playerId}` : config.seed;

function isOver(state: GameState): boolean {
  const { config } = state;
  switch (config.gameId) {
    case "sprint":
      return state.clockMs >= (config.durationMs ?? MINIGAME_DEFAULTS.durationMs);
    case "race":
      return state.right >= (config.target ?? MINIGAME_DEFAULTS.target);
    case "survival":
      return state.lives <= 0;
  }
}

function make(id: LegacyGameId): Minigame {
  const game: Minigame = {
    id,
    init(config) {
      if (config.gameId !== id) throw new Error(`Config is for ${config.gameId}, not ${id}`);
      if (config.skillIds.length === 0) throw new RangeError("A game needs at least one skill");
      return {
        config,
        index: 0,
        clockMs: 0,
        score: 0,
        streak: 0,
        bestStreak: 0,
        right: 0,
        wrong: 0,
        lives: config.lives ?? MINIGAME_DEFAULTS.lives,
        fastestRightMs: null,
        learner: config.learner,
        startLearner: config.learner,
        startLevels: startLevelsFor(config),
        answers: [],
      };
    },
    next(state) {
      if (isOver(state)) return { done: true };
      const skillId = state.config.skillIds[state.index % state.config.skillIds.length] as string;
      const level = currentLevel(state, skillId);
      return {
        done: false,
        question: generateQuestion(
          state.config.catalog,
          seedFor(state.config),
          skillId,
          level,
          state.index,
        ),
      };
    },
    answer(state, question, value, elapsedMs) {
      const expected = game.next(state);
      if (expected.done) return { state, outcome: null };
      const q = expected.question;
      if (
        q.index !== question.index ||
        q.skillId !== question.skillId ||
        q.level !== question.level
      ) {
        return { state, outcome: null };
      }
      const right = checkAnswer(q.answer, value);
      const points = scoreAnswer(
        { right, elapsedMs, timeLimitMs: q.timeLimitMs, streakBefore: state.streak },
        state.config.points ?? DEFAULT_POINTS,
      );
      const streak = points.streak;
      const next: GameState = {
        ...state,
        index: state.index + 1,
        clockMs: state.clockMs + elapsedMs + points.pauseMs,
        score: state.score + points.total,
        streak,
        bestStreak: Math.max(state.bestStreak, streak),
        right: state.right + (right ? 1 : 0),
        wrong: state.wrong + (right ? 0 : 1),
        lives: id === "survival" && !right ? state.lives - 1 : state.lives,
        fastestRightMs:
          right && (state.fastestRightMs === null || elapsedMs < state.fastestRightMs)
            ? elapsedMs
            : state.fastestRightMs,
        learner: applyAnswer(state.learner, state.config.catalog, {
          skillId: q.skillId,
          level: q.level,
          right,
          elapsedMs,
          timeLimitMs: q.timeLimitMs,
        }),
        answers: [
          ...state.answers,
          {
            index: q.index,
            skillId: q.skillId,
            level: q.level,
            right,
            elapsedMs,
            points: points.total,
          },
        ],
      };
      return { state: next, outcome: { right, points } };
    },
    result(state) {
      return {
        gameId: id,
        playerId: state.config.playerId,
        score: state.score,
        right: state.right,
        wrong: state.wrong,
        bestStreak: state.bestStreak,
        fastestRightMs: state.fastestRightMs,
        elapsedMs: state.clockMs,
        finished: isOver(state),
        livesLeft: id === "survival" ? state.lives : null,
        learner: state.learner,
      };
    },
  };
  return game;
}

export const sprint: Minigame = make("sprint");
export const race: Minigame = make("race");
export const survival: Minigame = make("survival");
export const minigames: Record<LegacyGameId, Minigame> = { sprint, race, survival };
