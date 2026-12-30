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

/**
 * What a printed answer asks for: a number or a fraction, or null where it reads as neither. Grading and the keys a
 * child is offered both come from here, so a card cannot ask for an answer its keypad lacks.
 */
export function printedSpec(printed: string): AnswerSpec | null {
  const value = parseNumber(printed, "en");
  if (value !== null) return { kind: "number", value };
  const fraction = parseFraction(printed);
  return fraction && { kind: "fraction", ...fraction };
}

export function fixedAnswerIsRight(printed: string, value: AnswerValue): boolean {
  const spec = printedSpec(printed);
  return spec !== null && checkAnswer(spec, value);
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
  const answer = printedSpec(card.printedAnswer);
  if (!answer) throw new RangeError(`Printed card ${card.id} has no numeric answer`);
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
