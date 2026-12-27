import { expect, it } from "vitest";
import { cupNext } from "../src/app/zoo-cup.ts";

// The approved class-stars plan keeps the reachable goal and stars across a whole knockout cup.
it("carries the class count and original seat count into the next knockout round", () => {
  const config = {
    gameId: "zoo" as const,
    mode: "own-level" as const,
    skills: ["add.within10"],
    durationMs: 300000,
    settings: { course: 56, places: 2 },
    cup: { in: ["p1", "p2", "p3"], path: [] },
  };
  const next = cupNext(config, [
    { id: "p2", bestStreak: 7, fastestRightMs: 3 },
    { id: "p1", bestStreak: 0 },
    { id: "p3", bestStreak: 0 },
  ]);
  expect(next.through).toEqual(["p2", "p1"]);
  expect(next.next?.settings).toMatchObject({ course: 56, places: 1, starBase: 7, starSeats: 3 });
});
