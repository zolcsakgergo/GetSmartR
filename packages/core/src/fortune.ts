import { checkAnswer } from "./answers.ts";
import { getSkill } from "./catalog.ts";
import { type FortuneCard, fixedAnswerIsRight, fixedRating } from "./fixed-decks.ts";
import { generateQuestion } from "./generators.ts";
import type { GameConfig } from "./minigames.ts";
import { applyAnswer, pickLevel, ratingOf } from "./rating.ts";
import type { AnswerValue, Question } from "./types.ts";

export type FortuneRisk = "low" | "medium" | "high";
const RISKS = {
  low: { win: 2, loss: 2 },
  medium: { win: 6, loss: 4 },
  high: { win: 12, loss: 6 },
} as const;

export type FortuneConfig = Omit<GameConfig, "gameId"> & {
  gameId: "fortune";
  fixedDeck?: Record<FortuneRisk, readonly FortuneCard[]>;
};

export interface FortuneState {
  config: FortuneConfig;
  round: number;
  tokens: number;
  risk: FortuneRisk | null;
  draws: Record<FortuneRisk, number>;
  learner: GameConfig["learner"];
  right: number;
  wrong: number;
}

export type FortuneStep =
  | { kind: "done" }
  | { kind: "choose"; choices: FortuneRisk[] }
  | { kind: "question"; question: Question; risk: FortuneRisk }
  | { kind: "question"; card: FortuneCard; risk: FortuneRisk };

export type FortuneAction =
  { kind: "choose"; risk: FortuneRisk } | { kind: "answer"; value: AnswerValue };

export function initFortune(config: FortuneConfig): FortuneState {
  if (!config.skillIds.length) throw new RangeError("A game needs at least one skill");
  return {
    config,
    round: 0,
    tokens: 22,
    risk: null,
    draws: { low: 0, medium: 0, high: 0 },
    learner: config.learner,
    right: 0,
    wrong: 0,
  };
}

export function nextFortune(state: FortuneState): FortuneStep {
  if (state.round >= 10) return { kind: "done" };
  if (!state.risk)
    return {
      kind: "choose",
      choices: (Object.keys(RISKS) as FortuneRisk[]).filter((r) => state.tokens >= RISKS[r].loss),
    };
  if (state.config.fixedDeck) {
    const card = state.config.fixedDeck[state.risk][state.draws[state.risk]];
    if (!card) throw new RangeError(`Fortune ${state.risk} deck exhausted`);
    return { kind: "question", risk: state.risk, card };
  }
  const skillId = state.config.skillIds[
    state.draws[state.risk] % state.config.skillIds.length
  ] as string;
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
    risk: state.risk,
    question: generateQuestion(
      state.config.catalog,
      `${seed}:fortune:${state.risk}`,
      skillId,
      level,
      state.draws[state.risk],
    ),
  };
}

export function actFortune(
  state: FortuneState,
  action: FortuneAction,
  elapsedMs: number,
): FortuneState {
  const step = nextFortune(state);
  if (step.kind === "choose" && action.kind === "choose" && step.choices.includes(action.risk))
    return { ...state, risk: action.risk };
  if (
    step.kind !== "question" ||
    action.kind !== "answer" ||
    !Number.isFinite(elapsedMs) ||
    elapsedMs < 0
  )
    return state;
  const right =
    "card" in step
      ? fixedAnswerIsRight(step.card.printedAnswer, action.value)
      : checkAnswer(step.question.answer, action.value);
  const rating =
    "card" in step
      ? fixedRating(state.config, state.learner, state.draws[step.risk])
      : step.question;
  const rule = RISKS[step.risk];
  const round = state.round + 1;
  return {
    ...state,
    round,
    risk: null,
    tokens: state.tokens + (right ? rule.win : -rule.loss) + (round < 10 ? 2 : 0),
    draws: { ...state.draws, [step.risk]: state.draws[step.risk] + 1 },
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
