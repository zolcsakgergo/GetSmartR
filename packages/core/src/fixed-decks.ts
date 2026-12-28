import { checkAnswer, parseFraction, parseNumber } from "./answers.ts";
import { getSkill } from "./catalog.ts";
import type { GameConfig } from "./minigames.ts";
import { pickLevel, ratingOf } from "./rating.ts";
import type { AnswerSpec, AnswerValue, Locale, Question } from "./types.ts";

export interface FortuneCard {
  id: string;
  question: string;
  questionHu: string;
  printedAnswer: string;
}
export interface ArchipelagoCard {
  id: string;
  question: Record<Locale, string>;
  printedAnswer: string;
  printedAnswerAsPrinted?: string;
}
export interface FixedRiskCard {
  id: string;
  text: Record<Locale, string>;
  move: number;
}
export interface FixedMission {
  id: string;
  title: Record<Locale, string>;
  story: Record<Locale, string>;
  sums: string[];
  sumsHu: string[];
  printedCode: string;
}

export function fixedAnswerIsRight(printed: string, value: AnswerValue): boolean {
  const number = parseNumber(printed, "en");
  if (number !== null) return checkAnswer({ kind: "number", value: number }, value);
  const fraction = parseFraction(printed);
  return fraction !== null && checkAnswer({ kind: "fraction", ...fraction }, value);
}

export function fixedRating(
  config: Omit<GameConfig, "gameId">,
  learner: GameConfig["learner"],
  index: number,
) {
  const skillId = config.skillIds[index % config.skillIds.length];
  if (!skillId) throw new RangeError("A game needs at least one skill");
  const skill = getSkill(config.catalog, skillId);
  const level =
    config.mode === "own-level"
      ? pickLevel(skill, ratingOf(learner, skillId).theta)
      : (config.levels?.[skillId] ?? 0);
  const spec = skill.levels[level];
  if (!spec) throw new RangeError("Invalid fixed-card rating level");
  return { skillId, level, timeLimitMs: spec.timeLimitMs };
}

export interface PrintedCard {
  id: string;
  question: string;
  questionHu?: string;
  printedAnswer: string;
}

/**
 * A printed card as a question the table games can deal. The skill is "printed" and the level 0 because paper cards
 * carry no rating; the printed answer must read as a number or a fraction.
 */
export function printedQuestion(card: PrintedCard, index: number): Question {
  const number = parseNumber(card.printedAnswer, "en");
  const fraction = number === null ? parseFraction(card.printedAnswer) : null;
  if (number === null && fraction === null)
    throw new RangeError(`Printed card ${card.id} has no numeric answer`);
  const answer: AnswerSpec =
    number !== null ? { kind: "number", value: number } : { kind: "fraction", ...fraction! };
  return {
    op: "printed",
    id: card.id,
    text: { en: card.question, hu: card.questionHu ?? card.question },
    signed: true,
    skillId: "printed",
    level: 0,
    index,
    timeLimitMs: 45_000,
    answer,
  };
}
