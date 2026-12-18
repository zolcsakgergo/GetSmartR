import { checkAnswer } from "./answers.ts";
import { getSkill } from "./catalog.ts";
import {
  type ArchipelagoCard,
  type FixedRiskCard,
  fixedAnswerIsRight,
  fixedRating,
} from "./fixed-decks.ts";
import { generateQuestion } from "./generators.ts";
import type { GameConfig } from "./minigames.ts";
import { rngFromString } from "./prng.ts";
import { applyAnswer, pickLevel, ratingOf } from "./rating.ts";
import type { AnswerValue, Question } from "./types.ts";

export const CHALLENGE_SQUARES = [6, 16, 28, 42, 54] as const;
export const RISK_MOVES = [
  4, 3, 2, 1, 4, 3, 2, 1, 4, 2, -1, -2, -3, -4, -2, -4, -1, -3, -2, -1,
] as const;

export type ArchipelagoConfig = Omit<GameConfig, "gameId"> & {
  gameId: "archipelago";
  fixedDeck?: {
    ordinary: readonly ArchipelagoCard[];
    challenge: readonly ArchipelagoCard[];
    riskCards: readonly FixedRiskCard[];
  };
};

export interface ArchipelagoState {
  config: ArchipelagoConfig;
  square: number;
  turnStart: number;
  turn: number;
  die: number | null;
  risks: number;
  lastRiskCard: FixedRiskCard | null;
  lastRiskMove: number | null;
  draws: { ordinary: number; challenge: number };
  elapsedMs: number;
  learner: GameConfig["learner"];
  right: number;
  wrong: number;
}
export type ArchipelagoStep =
  | { kind: "roll" }
  | { kind: "question"; question: Question; challenge: boolean; square: number; die: number }
  | { kind: "question"; card: ArchipelagoCard; challenge: boolean; square: number; die: number }
  | { kind: "done" };
export type ArchipelagoAction = { kind: "roll" } | { kind: "answer"; value: AnswerValue };

export function initArchipelago(config: ArchipelagoConfig): ArchipelagoState {
  if (!config.skillIds.length) throw new RangeError("A game needs at least one skill");
  return {
    config,
    square: 0,
    turnStart: 0,
    turn: 0,
    die: null,
    risks: 0,
    lastRiskCard: null,
    lastRiskMove: null,
    draws: { ordinary: 0, challenge: 0 },
    elapsedMs: 0,
    learner: config.learner,
    right: 0,
    wrong: 0,
  };
}
/**
 * The `index`th draw from a printed pile. A used-up pile is shuffled again from the seed, as the generated risk deck
 * is, so a long game never runs out of cards.
 */
function fromPile<T>(pile: readonly T[], index: number, seed: string, kind: string): T | undefined {
  if (pile.length === 0) return undefined;
  const lap = Math.floor(index / pile.length);
  const order =
    lap === 0 ? pile : rngFromString(`${seed}:archipelago:${kind}:${lap}`).shuffle([...pile]);
  return order[index % pile.length];
}

export function nextArchipelago(state: ArchipelagoState): ArchipelagoStep {
  if (state.square >= 60) return { kind: "done" };
  if (state.die === null) return { kind: "roll" };
  const challenge = (CHALLENGE_SQUARES as readonly number[]).includes(state.square);
  if (state.config.fixedDeck) {
    const kind = challenge ? "challenge" : "ordinary";
    const card = fromPile(state.config.fixedDeck[kind], state.draws[kind], state.config.seed, kind);
    if (!card) throw new RangeError(`Archipelago ${kind} deck is empty`);
    return { kind: "question", square: state.square, die: state.die, challenge, card };
  }
  const skillId = state.config.skillIds[state.turn % state.config.skillIds.length] as string;
  const skill = getSkill(state.config.catalog, skillId);
  const level =
    state.config.mode === "own-level"
      ? pickLevel(skill, ratingOf(state.learner, skillId).theta)
      : (state.config.levels?.[skillId] ?? 0);
  const seed =
    state.config.mode === "own-level"
      ? `${state.config.seed}:${state.config.playerId}`
      : state.config.seed;
  return {
    kind: "question",
    square: state.square,
    die: state.die,
    challenge,
    question: generateQuestion(
      state.config.catalog,
      `${seed}:archipelago`,
      skillId,
      level,
      state.turn,
    ),
  };
}
export function actArchipelago(
  state: ArchipelagoState,
  action: ArchipelagoAction,
  elapsedMs: number,
): ArchipelagoState {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return state;
  const step = nextArchipelago(state);
  if (step.kind === "roll" && action.kind === "roll") {
    const die = rngFromString(`${state.config.seed}:archipelago:die:${state.turn}`).int(1, 6);
    return {
      ...state,
      turnStart: state.square,
      square: Math.min(60, state.square + die),
      die,
      lastRiskCard: null,
      lastRiskMove: null,
      elapsedMs: state.elapsedMs + elapsedMs,
    };
  }
  if (step.kind !== "question" || action.kind !== "answer") return state;
  const right =
    "card" in step
      ? fixedAnswerIsRight(step.card.printedAnswer, action.value)
      : checkAnswer(step.question.answer, action.value);
  const rating =
    "card" in step ? fixedRating(state.config, state.learner, state.turn) : step.question;
  let square = step.challenge
    ? state.square + (right ? 2 : -1)
    : right
      ? state.square
      : state.turnStart;
  let risks = state.risks;
  let lastRiskCard: FixedRiskCard | null = null;
  let lastRiskMove: number | null = null;
  if (state.die === 6 && square < 60) {
    if (state.config.fixedDeck) {
      const card = fromPile(state.config.fixedDeck.riskCards, risks, state.config.seed, "risk");
      if (!card) throw new RangeError("Archipelago risk deck is empty");
      lastRiskCard = card;
      lastRiskMove = card.move;
      square += card.move;
    } else {
      const deck = rngFromString(
        `${state.config.seed}:archipelago:risk:${Math.floor(risks / RISK_MOVES.length)}`,
      ).shuffle(RISK_MOVES);
      lastRiskMove = deck[risks % RISK_MOVES.length] as number;
      square += lastRiskMove;
    }
    risks++;
  }
  return {
    ...state,
    square: Math.max(0, Math.min(60, square)),
    die: null,
    turn: state.turn + 1,
    risks,
    lastRiskCard,
    lastRiskMove,
    draws: {
      ...state.draws,
      [step.challenge ? "challenge" : "ordinary"]:
        state.draws[step.challenge ? "challenge" : "ordinary"] + 1,
    },
    elapsedMs: state.elapsedMs + elapsedMs,
    right: state.right + Number(right),
    wrong: state.wrong + Number(!right),
    learner: applyAnswer(state.learner, state.config.catalog, {
      skillId: rating.skillId,
      level: rating.level,
      right,
      elapsedMs: rating.timeLimitMs / 2,
      timeLimitMs: rating.timeLimitMs,
    }),
  };
}
