import {
  type Catalog,
  getSkill,
  type Learner,
  NEW_SKILL_ANSWERS,
  pickLevel,
  ratingOf,
  TARGET_GAP,
} from "@getsmartr/core";

export type Levels = Record<string, number>;

/**
 * A kid's rating as the room sees it: only a level per skill crosses the wire, never the rating history.
 * Both sides turn the same levels into the same learner, so host and kid replay the same questions.
 */
export function learnerFromLevels(catalog: Catalog, levels: Levels): Learner {
  const ratings: Learner["ratings"] = {};
  for (const [skillId, level] of Object.entries(levels)) {
    const skill = catalog.byId.get(skillId);
    const beta = skill?.levels[level]?.beta;
    if (beta === undefined) continue;
    ratings[skillId] = { theta: beta + TARGET_GAP, answers: NEW_SKILL_ANSWERS };
  }
  return { ratings, answered: 0, warmupLeft: 0 };
}

export function levelsFromLearner(
  catalog: Catalog,
  learner: Learner,
  skillIds: readonly string[],
  fallback: Levels,
): Levels {
  const out: Levels = { ...fallback };
  for (const id of skillIds) {
    if (ratingOf(learner, id).answers === 0) continue;
    out[id] = pickLevel(getSkill(catalog, id), ratingOf(learner, id).theta);
  }
  return out;
}

/**
 * The catalog a round's sums come from. A round that names no `sums` began before the lower mixed-step levels stopped at
 * zero: it keeps its old sums, so answers already given are graded alike after a reload and on every screen.
 */
export const catalogFor = (catalog: Catalog, sums: number | undefined): Catalog =>
  sums ? catalog : { ...catalog, belowZero: true };

/** Keeps only skills and levels that exist in the catalog, so a hostile hello cannot name a missing one. */
export function sanitizeLevels(catalog: Catalog, raw: Levels): Levels {
  const out: Levels = {};
  for (const [id, level] of Object.entries(raw)) {
    const n = catalog.byId.get(id)?.levels.length ?? 0;
    if (level >= 0 && level < n) out[id] = level;
  }
  return out;
}

/** The middle level of each skill across kids; a sensible default for a same-questions round. */
export function medianLevels(
  catalog: Catalog,
  skillIds: readonly string[],
  all: readonly Levels[],
): Levels {
  const out: Levels = {};
  for (const id of skillIds) {
    const xs = all
      .map((l) => l[id])
      .filter((v): v is number => v !== undefined)
      .sort((a, b) => a - b);
    out[id] = xs.length > 0 ? (xs[Math.floor((xs.length - 1) / 2)] as number) : 0;
    const top = (catalog.byId.get(id)?.levels.length ?? 1) - 1;
    out[id] = Math.min(top, out[id] as number);
  }
  return out;
}
