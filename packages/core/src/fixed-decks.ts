import { checkAnswer, parseFraction, parseNumber } from "./answers.ts";
import { getSkill } from "./catalog.ts";
import type { GameConfig } from "./minigames.ts";
import { pickLevel, ratingOf } from "./rating.ts";
import type { AnswerValue, Locale } from "./types.ts";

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
