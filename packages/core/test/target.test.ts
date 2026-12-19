import { describe, expect, it } from "vitest";
import {
  actTarget,
  defaultCatalog,
  evalTarget,
  gameRegistry,
  initTarget,
  newLearner,
  nextTarget,
  TARGET_ROUNDS,
  type TargetState,
  targetRound,
  targetStars,
  targetText,
} from "../src/index.ts";

const config = {
  gameId: "target" as const,
  catalog: defaultCatalog,
  seed: "classroom",
  playerId: "otter",
  mode: "same-questions" as const,
  skillIds: ["expr.steps"],
  levels: { "expr.steps": 4 },
  learner: newLearner(),
};

/** Plays every round with the generator's own solution. */
function playSolutions(state: TargetState): TargetState {
  let s = state;
  for (let step = nextTarget(s); step.kind === "round"; step = nextTarget(s))
    s = actTarget(s, { kind: "answer", ...step.round.solution }, 4000);
  return s;
}

describe("Hit the Target (GETS-32: join five tiles with + − × ÷ to hit a target)", () => {
  it("evaluates the research's example, 7 × 25 + 5 − 3 + 2 = 179, with multiplication first", () => {
    const tiles = [7, 25, 5, 3, 2];
    expect(evalTarget(tiles, [0, 1, 2, 3, 4], ["*", "+", "-", "+"])).toBe(179);
    expect(targetText(tiles, [0, 1, 2, 3, 4], ["*", "+", "-", "+"])).toBe("7 × 25 + 5 − 3 + 2");
    expect(evalTarget([2, 3, 4], [0, 1, 2], ["+", "*"])).toBe(14);
  });

  it("accepts a division only when it comes out whole", () => {
    expect(evalTarget([12, 4, 3], [0, 1, 2], ["/", "/"])).toBe(1);
    expect(evalTarget([7, 2, 3], [0, 1, 2], ["/", "+"])).toBeNull();
    expect(evalTarget([6, 6, 3], [0, 1, 2], ["+", "/"])).toBe(8);
  });

  it("refuses an expression that skips, repeats or invents a tile", () => {
    expect(evalTarget([1, 2, 3], [0, 1], ["+"])).toBeNull();
    expect(evalTarget([1, 2, 3], [0, 0, 1], ["+", "+"])).toBeNull();
    expect(evalTarget([1, 2, 3], [0, 1, 3], ["+", "+"])).toBeNull();
    expect(evalTarget([1, 2, 3], [0, 1, 2], ["+"])).toBeNull();
  });

  it("scores 3 stars for a hit, 2 within 5, 1 within 10, otherwise none", () => {
    expect([0, 1, 5, 6, 10, 11].map(targetStars)).toEqual([3, 2, 2, 1, 1, 0]);
  });

  it("builds a round from the seed alone, always with a solution that reaches the target", () => {
    for (let level = 0; level < 5; level++)
      for (let round = 0; round < 30; round++) {
        const r = targetRound("seed", level, round);
        expect(r).toEqual(targetRound("seed", level, round));
        expect(r.tiles).toHaveLength([3, 3, 4, 4, 5][level] as number);
        expect(evalTarget(r.tiles, r.solution.order, r.solution.ops)).toBe(r.target);
        expect(r.target).toBeGreaterThanOrEqual(1);
        expect(r.target).toBeLessThanOrEqual([20, 60, 150, 400, 999][level] as number);
      }
  });

  it("uses only + and − at the first level", () => {
    for (let round = 0; round < 30; round++)
      expect(targetRound("seed", 0, round).solution.ops.every((o) => o === "+" || o === "-")).toBe(
        true,
      );
  });

  it("gives everyone the same tiles in same-questions mode", () => {
    const a = nextTarget(initTarget(config));
    const b = nextTarget(initTarget({ ...config, playerId: "fox" }));
    expect(a).toEqual(b);
  });

  it("plays five rounds, scoring 15 stars and no more rounds after that", () => {
    const done = playSolutions(initTarget(config));
    expect(done.round).toBe(TARGET_ROUNDS);
    expect(done.stars).toBe(15);
    expect(done.exact).toBe(5);
    expect(nextTarget(done).kind).toBe("done");
    expect(gameRegistry.target.result(done)).toMatchObject({
      score: 15,
      unit: "stars",
      finished: true,
    });
    expect(actTarget(done, { kind: "answer", order: [0, 1, 2], ops: ["+", "+"] }, 100)).toBe(done);
  });

  it("keeps the state and the round when the answer is not a legal expression", () => {
    const s = initTarget(config);
    expect(actTarget(s, { kind: "answer", order: [0, 1], ops: ["+"] }, 100)).toBe(s);
    expect(
      actTarget(s, { kind: "answer", order: [0, 1, 2, 3, 4], ops: ["+", "+", "+", "+"] }, -1),
    ).toBe(s);
  });

  it("shows the way it could have been hit after a miss and gives fewer stars", () => {
    const s = initTarget(config);
    const step = nextTarget(s);
    if (step.kind !== "round") throw new Error("Expected a round");
    const order = step.round.tiles.map((_, i) => i);
    const out = actTarget(s, { kind: "answer", order, ops: ["+", "+", "+", "+"] }, 2000);
    const sum = step.round.tiles.reduce((n, t) => n + t, 0);
    expect(out.last?.value).toBe(sum);
    expect(out.stars).toBe(targetStars(Math.abs(sum - step.round.target)));
    expect(out.last?.solution).toBe(
      targetText(step.round.tiles, step.round.solution.order, step.round.solution.ops),
    );
  });

  it("rates the kid on the order-of-operations skill from the exact hits", () => {
    const done = playSolutions(initTarget(config));
    expect(done.learner.ratings["expr.steps"]?.answers).toBe(5);
    expect(done.learner.ratings["expr.steps"]?.theta).toBeGreaterThan(0);
  });
});
