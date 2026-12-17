import { describe, expect, it } from "vitest";
import {
  applyAnswer,
  defaultCatalog,
  expectedScore,
  isMastered,
  isUnlocked,
  newLearner,
  parseCatalog,
  pickLevel,
  rngFromString,
  speedScore,
  updateRating,
} from "../src/index.ts";

describe("rating (hand-typed)", () => {
  it("expects 75% right when the item is 1.1 below the kid", () => {
    expect(expectedScore(0, -1.1)).toBeCloseTo(0.75026, 4);
    expect(expectedScore(2, 2)).toBeCloseTo(0.5, 10);
  });

  it("scores speed from 1.0 (instant) to 0.6 (at the limit)", () => {
    expect(speedScore(0, 10000)).toBe(1);
    expect(speedScore(5000, 10000)).toBeCloseTo(0.8, 10);
    expect(speedScore(10000, 10000)).toBeCloseTo(0.6, 10);
    expect(speedScore(99999, 10000)).toBeCloseTo(0.6, 10);
  });

  it("moves theta up by 0.4 * 1 * (1 - 0.75026) = 0.0999 for an instant right answer on a new skill", () => {
    const next = updateRating(
      { theta: 0, answers: 0 },
      { beta: -1.1, right: true, elapsedMs: 0, timeLimitMs: 10000, warmup: false },
    );
    expect(next.theta).toBeCloseTo(0.0999, 3);
    expect(next.answers).toBe(1);
  });

  it("moves theta down by 0.4 * 0.8 * 0.75026 = 0.2401 for a wrong answer at half the time", () => {
    const next = updateRating(
      { theta: 0, answers: 3 },
      { beta: -1.1, right: false, elapsedMs: 5000, timeLimitMs: 10000, warmup: false },
    );
    expect(next.theta).toBeCloseTo(-0.2401, 3);
  });

  it("uses K = 0.2 after a skill's first 10 answers: 0.2 * 0.6 * 0.24974 = 0.02997", () => {
    const next = updateRating(
      { theta: 0, answers: 10 },
      { beta: -1.1, right: true, elapsedMs: 10000, timeLimitMs: 10000, warmup: false },
    );
    expect(next.theta).toBeCloseTo(0.02997, 4);
  });

  it("doubles the step during the 8-question warm-up", () => {
    const next = updateRating(
      { theta: 0, answers: 0 },
      { beta: -1.1, right: true, elapsedMs: 0, timeLimitMs: 10000, warmup: true },
    );
    expect(next.theta).toBeCloseTo(0.1998, 3);
  });

  it("picks the level closest to theta - 1.1", () => {
    const skill = defaultCatalog.byId.get("add.within10");
    if (!skill) throw new Error("missing skill");
    // betas are -3 and -2.2: at theta 0 the target is -1.1, nearer -2.2
    expect(pickLevel(skill, 0)).toBe(1);
    // at theta -1.5 the target is -2.6, a tie of 0.4 either side resolved to the first nearest: -3 is 0.4 away, -2.2 is 0.4 away
    expect(pickLevel(skill, -3)).toBe(0);
  });

  it("starts a tab with an 8-question warm-up that counts down", () => {
    let learner = newLearner();
    expect(learner.warmupLeft).toBe(8);
    for (let i = 0; i < 9; i++) {
      learner = applyAnswer(learner, defaultCatalog, {
        skillId: "add.within10",
        level: 0,
        right: true,
        elapsedMs: 1000,
        timeLimitMs: 10000,
      });
    }
    expect(learner.warmupLeft).toBe(0);
    expect(learner.answered).toBe(9);
  });

  it("masters a skill once theta passes its top beta + 1 and then unlocks what needs it", () => {
    const after = defaultCatalog.byId.get("add.within20.nocarry");
    if (!after) throw new Error("missing skill");
    const within10 = defaultCatalog.byId.get("add.within10");
    if (!within10) throw new Error("missing skill");
    const base = newLearner();
    expect(isUnlocked(base, defaultCatalog, after)).toBe(false); // needs add.within10
    const fresh = { ...base, ratings: { "add.within10": { theta: 3, answers: 9 } } };
    expect(isMastered(fresh, within10)).toBe(false); // too few answers to trust a high theta
    const justBelow = { ...base, ratings: { "add.within10": { theta: -1.25, answers: 30 } } };
    const justAbove = { ...base, ratings: { "add.within10": { theta: -1.15, answers: 30 } } };
    expect(isMastered(justBelow, within10)).toBe(false); // top beta -2.2, +1 = -1.2, must pass it
    expect(isMastered(justAbove, within10)).toBe(true);
    expect(isUnlocked(justAbove, defaultCatalog, after)).toBe(true);
  });
});

describe("simulated learner", () => {
  /** A dense ladder so the closest level to the target is within 0.125 of it, as a mature skill would be. */
  const ladder = parseCatalog({
    version: 1,
    skills: [
      {
        id: "ladder",
        gen: "add",
        levels: Array.from({ length: 48 }, (_, i) => ({
          beta: -5 + i * 0.25,
          limitMs: 10000,
          params: { sumMax: 10 },
        })),
      },
    ],
  });
  const skill = ladder.byId.get("ladder");
  if (!skill) throw new Error("missing ladder");

  function simulate(ability: number, seed: string, questions: number) {
    const rng = rngFromString(seed);
    let learner = newLearner();
    let rights = 0;
    let counted = 0;
    for (let i = 0; i < questions; i++) {
      const theta = learner.ratings.ladder?.theta ?? 0;
      const level = pickLevel(skill as NonNullable<typeof skill>, theta);
      const beta = (skill as NonNullable<typeof skill>).levels[level]?.beta ?? 0;
      // The kid's true chance of being right is the same logistic curve the rating assumes.
      const right = rng.next() < expectedScore(ability, beta);
      const elapsedMs = Math.round(2000 + rng.next() * 6000);
      learner = applyAnswer(learner, ladder, {
        skillId: "ladder",
        level,
        right,
        elapsedMs,
        timeLimitMs: 10000,
      });
      if (i >= questions / 2) {
        counted++;
        if (right) rights++;
      }
    }
    return rights / counted;
  }

  it.each([-1, 0, 1.5, 3])("settles near 75%% right for a learner of ability %s", (ability) => {
    const rate = simulate(ability, `learner-${ability}`, 6000);
    expect(rate).toBeGreaterThan(0.7);
    expect(rate).toBeLessThan(0.8);
  });

  it("finds a new learner's level within the 8 warm-up questions", () => {
    const rng = rngFromString("warmup");
    let learner = newLearner();
    for (let i = 0; i < 8; i++) {
      const theta = learner.ratings.ladder?.theta ?? 0;
      const level = pickLevel(skill as NonNullable<typeof skill>, theta);
      const beta = (skill as NonNullable<typeof skill>).levels[level]?.beta ?? 0;
      learner = applyAnswer(learner, ladder, {
        skillId: "ladder",
        level,
        right: rng.next() < expectedScore(3, beta),
        elapsedMs: 4000,
        timeLimitMs: 10000,
      });
    }
    expect(learner.ratings.ladder?.theta).toBeGreaterThan(0.5);
  });
});
