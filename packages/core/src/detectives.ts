import packs from "@getsmartr/content/packs.json" with { type: "json" };
import { getSkill } from "./catalog.ts";
import { type FixedMission, fixedRating } from "./fixed-decks.ts";
import { generateQuestion } from "./generators.ts";
import type { GameConfig } from "./minigames.ts";
import { rngFromString } from "./prng.ts";
import { applyAnswer, pickLevel, ratingOf } from "./rating.ts";
import type { Locale, Question } from "./types.ts";

export const detectiveColours = ["red", "blue", "gold", "orange", "green", "silver"] as const;
export type DetectiveColour = (typeof detectiveColours)[number];
export type DetectiveProgress = Partial<Record<DetectiveColour, number>>;
export interface DetectiveConfig extends Omit<GameConfig, "gameId"> {
  gameId: "detectives";
  colour: DetectiveColour;
  mission?: number;
  arena?: boolean;
  progress?: DetectiveProgress;
  hostCheck?: boolean;
  locale?: Locale;
  fixedMissions?: readonly FixedMission[];
}
export interface DetectiveState {
  config: DetectiveConfig;
  mission: number;
  attempts: number;
  /** Codes that were wrong, over every mission. */
  wrong?: number;
  completed: number;
  progress: DetectiveProgress;
  learner: GameConfig["learner"];
  phase: "question" | "host-check" | "done";
  letters: string;
  level: number;
}
export type DetectiveStep =
  | {
      kind: "question";
      questions: Question[];
      mission: number;
      colour: DetectiveColour;
      attempts: number;
    }
  | {
      kind: "question";
      card: FixedMission;
      mission: number;
      colour: DetectiveColour;
      attempts: number;
    }
  | { kind: "choose"; choices: ["approve"] }
  | { kind: "done" };
export type DetectiveAction = { kind: "answer"; code: string } | { kind: "approve" };

function missionLevel(config: DetectiveConfig, learner: GameConfig["learner"]): number {
  const skill = getSkill(config.catalog, "expr.target");
  if (config.mode === "own-level") return pickLevel(skill, ratingOf(learner, skill.id).theta);
  const pack = packs.packs.find(
    (entry) => entry.game === "detectives" && entry.name.toLowerCase() === config.colour,
  );
  return config.levels?.[skill.id] ?? pack?.presets[0]?.level ?? 0;
}

function wordFor(config: DetectiveConfig): string {
  return config.locale === "hu" ? "NYOMOZÓIM" : "DETECTIVE";
}

function unlockNext(state: DetectiveState): DetectiveProgress {
  const unlocked = state.progress[state.config.colour] ?? 1;
  if (state.mission > unlocked) return state.progress;
  return {
    ...state.progress,
    [state.config.colour]: Math.max(unlocked, Math.min(10, state.mission + 1)),
  };
}

export function initDetectives(config: DetectiveConfig): DetectiveState {
  if (!detectiveColours.includes(config.colour)) throw new RangeError("Unknown detective colour");
  if (config.fixedMissions && !config.skillIds.length)
    throw new RangeError("A game needs at least one skill");
  const progress = { ...config.progress };
  const unlocked = Math.max(1, Math.min(10, progress[config.colour] ?? 1));
  const mission = config.mission ?? unlocked;
  if (
    !Number.isInteger(mission) ||
    mission < 1 ||
    mission > 10 ||
    (!config.arena && mission > unlocked)
  )
    throw new RangeError("Mission is locked");
  const level = missionLevel(config, config.learner);
  return {
    config,
    mission,
    progress,
    attempts: 0,
    wrong: 0,
    completed: 0,
    learner: config.learner,
    phase: "question",
    letters: mission <= unlocked ? wordFor(config).slice(0, mission - 1) : "",
    level,
  };
}

function missionQuestions(state: DetectiveState): Question[] {
  const skill = getSkill(state.config.catalog, "expr.target");
  const level = state.level;
  const selected = skill.levels[level];
  if (!selected) throw new RangeError("Invalid detective level");
  const seed = `${state.config.seed}:detectives:${state.config.colour}:${state.mission}`;
  const rng = rngFromString(seed);
  return Array.from({ length: 6 }, (_, index) => {
    const digit = rng.int(0, 9);
    const adjusted = {
      ...skill,
      levels: skill.levels.map((item, i) =>
        i === level ? { ...item, params: { ...item.params, target: digit } } : item,
      ),
    };
    const catalog = {
      ...state.config.catalog,
      byId: new Map(state.config.catalog.byId).set(skill.id, adjusted),
    };
    return generateQuestion(catalog, seed, skill.id, level, index);
  });
}

export function nextDetectives(state: DetectiveState): DetectiveStep {
  if (state.phase === "done") return { kind: "done" };
  if (state.phase === "host-check") return { kind: "choose", choices: ["approve"] };
  if (state.config.fixedMissions) {
    const id = `MISSION ${String(state.mission).padStart(2, "0")} • ${state.config.colour.toUpperCase()}`;
    const card = state.config.fixedMissions.find((entry) => entry.id === id);
    if (card?.sums.length !== 6 || card.sumsHu.length !== 6 || !/^\d{6}$/.test(card.printedCode))
      throw new RangeError(`Invalid or missing mission ${id}`);
    return {
      kind: "question",
      card,
      mission: state.mission,
      colour: state.config.colour,
      attempts: state.attempts,
    };
  }
  return {
    kind: "question",
    questions: missionQuestions(state),
    mission: state.mission,
    colour: state.config.colour,
    attempts: state.attempts,
  };
}

export function actDetectives(
  state: DetectiveState,
  action: DetectiveAction,
  elapsedMs: number,
): DetectiveState {
  if (!Number.isFinite(elapsedMs) || elapsedMs < 0) return state;
  if (state.phase === "host-check" && action.kind === "approve")
    return {
      ...state,
      phase: state.mission === 10 ? "done" : "question",
      mission: Math.min(10, state.mission + 1),
      attempts: 0,
      level: missionLevel(state.config, state.learner),
      progress: unlockNext(state),
    };
  if (state.phase !== "question" || action.kind !== "answer" || !/^\d{6}$/.test(action.code))
    return state;
  const step = nextDetectives(state);
  if (step.kind !== "question") return state;
  const questions = "questions" in step ? step.questions : null;
  const code = questions
    ? questions.map((q) => (q.answer.kind === "number" ? q.answer.value : "?")).join("")
    : "card" in step
      ? step.card.printedCode
      : "";
  const right = code === action.code;
  let learner = state.learner;
  if (state.attempts === 0) {
    for (let i = 0; i < 6; i++) {
      const q = questions ? (questions[i] as Question) : fixedRating(state.config, learner, i);
      learner = applyAnswer(learner, state.config.catalog, {
        skillId: q.skillId,
        level: q.level,
        right: action.code[i] === code[i],
        elapsedMs: q.timeLimitMs / 2,
        timeLimitMs: q.timeLimitMs,
      });
    }
  }
  if (!right)
    return { ...state, learner, attempts: state.attempts + 1, wrong: (state.wrong ?? 0) + 1 };
  const letters =
    state.letters + (state.mission <= 9 ? wordFor(state.config)[state.mission - 1] : "");
  const progress = unlockNext(state);
  if (state.config.hostCheck && state.mission < 10)
    return {
      ...state,
      learner,
      letters,
      completed: state.completed + 1,
      phase: "host-check",
    };
  return {
    ...state,
    learner,
    letters,
    progress,
    completed: state.completed + 1,
    phase: state.mission === 10 ? "done" : "question",
    mission: Math.min(10, state.mission + 1),
    attempts: 0,
    level: missionLevel(state.config, learner),
  };
}
