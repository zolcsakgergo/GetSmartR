import { getSkill } from "./catalog.ts";
import type { Catalog, SkillSpec } from "./types.ts";

/** Chosen so that a level at theta - TARGET_GAP is answered right about 75% of the time: 1 / (1 + e^-1.1). */
export const TARGET_GAP = 1.1;
export const WARMUP_QUESTIONS = 8;
export const NEW_SKILL_ANSWERS = 10;
export const K_NEW = 0.4;
export const K_SETTLED = 0.2;
/** Extra learning rate during the first answers of a fresh tab, so 8 questions find a level. */
export const WARMUP_BOOST = 2;
export const MASTERY_MARGIN = 1;

export interface SkillRating {
  theta: number;
  answers: number;
}

/** Everything the engine knows about one kid; it lives only in the tab. */
export interface Learner {
  ratings: Record<string, SkillRating>;
  answered: number;
  warmupLeft: number;
}

export function newLearner(): Learner {
  return { ratings: {}, answered: 0, warmupLeft: WARMUP_QUESTIONS };
}

export const ratingOf = (learner: Learner, skillId: string): SkillRating =>
  learner.ratings[skillId] ?? { theta: 0, answers: 0 };

/** Chance of a right answer for a kid at theta on an item at beta. */
export const expectedScore = (theta: number, beta: number): number =>
  1 / (1 + Math.exp(beta - theta));

/** 0.6 to 1.0: how quick the answer was, from the time limit down to instant. */
export function speedScore(elapsedMs: number, timeLimitMs: number): number {
  const fraction = Math.min(1, Math.max(0, elapsedMs / timeLimitMs));
  return 0.6 + 0.4 * (1 - fraction);
}

/**
 * One Elo step: theta += K * s * (right - E), where s = speedScore. Math Garden's S is 0 for a wrong
 * answer and s for a right one, compared with E directly; that settles near 90% right because s < 1,
 * so s scales both sides here and the kid settles near the 75% the level choice aims at.
 */
export function updateRating(
  rating: SkillRating,
  step: { beta: number; right: boolean; elapsedMs: number; timeLimitMs: number; warmup: boolean },
): SkillRating {
  const k =
    (rating.answers < NEW_SKILL_ANSWERS ? K_NEW : K_SETTLED) * (step.warmup ? WARMUP_BOOST : 1);
  const s = speedScore(step.elapsedMs, step.timeLimitMs);
  const e = expectedScore(rating.theta, step.beta);
  return { theta: rating.theta + k * s * ((step.right ? 1 : 0) - e), answers: rating.answers + 1 };
}

/** The level whose beta is closest to theta - TARGET_GAP. */
export function pickLevel(skill: SkillSpec, theta: number): number {
  const target = theta - TARGET_GAP;
  let bestLevel = 0;
  let bestDistance = Number.POSITIVE_INFINITY;
  skill.levels.forEach((l, i) => {
    const d = Math.abs(l.beta - target);
    if (d < bestDistance) {
      bestDistance = d;
      bestLevel = i;
    }
  });
  return bestLevel;
}

export function applyAnswer(
  learner: Learner,
  catalog: Catalog,
  step: { skillId: string; level: number; right: boolean; elapsedMs: number; timeLimitMs: number },
): Learner {
  const skill = getSkill(catalog, step.skillId);
  const level = skill.levels[step.level];
  if (!level) throw new RangeError(`Skill ${step.skillId} has no level ${step.level}`);
  const next = updateRating(ratingOf(learner, step.skillId), {
    beta: level.beta,
    right: step.right,
    elapsedMs: step.elapsedMs,
    timeLimitMs: step.timeLimitMs,
    warmup: learner.warmupLeft > 0,
  });
  return {
    ratings: { ...learner.ratings, [step.skillId]: next },
    answered: learner.answered + 1,
    warmupLeft: Math.max(0, learner.warmupLeft - 1),
  };
}

/** Mastered once theta passes the top level's beta + 1, after enough answers to trust it. */
export function isMastered(learner: Learner, skill: SkillSpec): boolean {
  const top = skill.levels[skill.levels.length - 1];
  const rating = ratingOf(learner, skill.id);
  return (
    top !== undefined &&
    rating.answers >= NEW_SKILL_ANSWERS &&
    rating.theta > top.beta + MASTERY_MARGIN
  );
}

/** A skill is open when all its prerequisites are mastered. */
export function isUnlocked(learner: Learner, catalog: Catalog, skill: SkillSpec): boolean {
  return skill.prerequisites.every((id) => isMastered(learner, getSkill(catalog, id)));
}

export function unlockedSkills(learner: Learner, catalog: Catalog): SkillSpec[] {
  return catalog.skills.filter((s) => isUnlocked(learner, catalog, s));
}

/** The skills a brand-new tab warms up on: the catalog's entry skills. */
export function warmupPool(catalog: Catalog): string[] {
  return catalog.skills.filter((s) => s.warmup).map((s) => s.id);
}
