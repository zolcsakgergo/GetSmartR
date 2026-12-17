import { describe, expect, it } from "vitest";
import { rankScores, roundAwards, scoreAnswer } from "../src/index.ts";

const right = (elapsedMs: number, streakBefore: number, timeLimitMs = 10000) =>
  scoreAnswer({ right: true, elapsedMs, timeLimitMs, streakBefore });

describe("points (hand-typed)", () => {
  it("gives 100 + 25 speed for a right answer at half the time, first in a row", () => {
    expect(right(5000, 0)).toMatchObject({
      base: 100,
      speedBonus: 25,
      streakBonus: 0,
      total: 125,
      streak: 1,
    });
  });
  it("gives the full 50 speed bonus for an instant answer and none at the limit", () => {
    expect(right(0, 0).speedBonus).toBe(50);
    expect(right(10000, 0).speedBonus).toBe(0);
    expect(right(25000, 0).speedBonus).toBe(0);
  });
  it("adds 10 per right answer after the second in a row, capped at 50", () => {
    expect(right(10000, 0).streakBonus).toBe(0); // 1st
    expect(right(10000, 1).streakBonus).toBe(0); // 2nd
    expect(right(10000, 2).streakBonus).toBe(10); // 3rd
    expect(right(10000, 6).streakBonus).toBe(50); // 7th
    expect(right(10000, 20).streakBonus).toBe(50); // capped
  });
  it("tops out at 200 for an instant answer on a long streak", () => {
    expect(right(0, 9).total).toBe(200);
  });
  it("gives 0 points, a 1.5 s pause and resets the streak when wrong", () => {
    expect(
      scoreAnswer({ right: false, elapsedMs: 1000, timeLimitMs: 10000, streakBefore: 5 }),
    ).toEqual({
      right: false,
      base: 0,
      speedBonus: 0,
      streakBonus: 0,
      total: 0,
      streak: 0,
      pauseMs: 1500,
    });
  });
  it("rounds the speed bonus to a whole number", () => {
    expect(right(3333, 0).speedBonus).toBe(33); // 50 * 0.6667 = 33.33
  });
});

describe("ranking and awards (hand-typed)", () => {
  it("lets ties share a rank and skips the next one", () => {
    const rows = rankScores([
      { n: "a", score: 300 },
      { n: "b", score: 500 },
      { n: "c", score: 300 },
      { n: "d", score: 100 },
    ]);
    expect(rows.map((r) => [r.n, r.rank])).toEqual([
      ["b", 1],
      ["a", 2],
      ["c", 2],
      ["d", 4],
    ]);
  });

  it("names best streak, fastest right answer and most improved, sharing ties", () => {
    const awards = roundAwards([
      { playerId: "otter", score: 800, bestStreak: 5, fastestRightMs: 900, previousScore: 700 },
      { playerId: "panda", score: 600, bestStreak: 5, fastestRightMs: 1200, previousScore: 200 },
      { playerId: "fox", score: 400, bestStreak: 2, fastestRightMs: null, previousScore: null },
    ]);
    expect(awards.bestStreak).toEqual({ playerIds: ["otter", "panda"], value: 5 });
    expect(awards.fastestRight).toEqual({ playerIds: ["otter"], value: 900 });
    expect(awards.mostImproved).toEqual({ playerIds: ["panda"], value: 400 });
  });

  it("gives no improvement award when nobody beat their previous round", () => {
    const awards = roundAwards([
      { playerId: "a", score: 100, bestStreak: 0, fastestRightMs: null, previousScore: 300 },
    ]);
    expect(awards).toEqual({ bestStreak: null, fastestRight: null, mostImproved: null });
  });
});
