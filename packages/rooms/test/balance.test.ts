import { defaultCatalog } from "@getsmartr/core";
import { describe, expect, it } from "vitest";
import { driver } from "../src/games/balance.ts";

const start = (grade: number, seed = "balance-test") =>
  driver.init({
    seats: [{ id: "p1", levels: {}, learner: { ratings: {}, answered: 0, warmupLeft: 0 } }],
    seed,
    catalog: defaultCatalog,
    skills: [],
    mode: "own-level",
    levels: {},
    settings: { grade },
  }) as { scale: { factor: number; addend: number; target: number; solution: number } };

const ask = (s: unknown, v: Record<string, unknown>) => driver.act(s, "p1", v, 0);

describe("Balance Scales driver (GETS-32: put a number on the pan until the scale hangs level)", () => {
  it("tips heavy above the answer, light below it, and level on it, without sending the answer", () => {
    let s: unknown = start(7);
    const { factor, addend, target, solution } = (s as ReturnType<typeof start>).scale;
    expect(factor * solution + addend).toBe(target);
    s = ask(s, { kind: "try", value: solution + 1 });
    expect(driver.view(s, "p1")).toMatchObject({ direction: 1, guess: solution + 1, balanced: 0 });
    s = ask(s, { kind: "try", value: solution - 1 });
    expect(driver.view(s, "p1").direction).toBe(-1);
    s = ask(s, { kind: "try", value: solution });
    expect(driver.view(s, "p1")).toMatchObject({ direction: 0, balanced: 1 });
    expect(JSON.stringify(driver.view(s, "p1"))).not.toContain("solution");
  });

  it("scores 3 for a first try, 2 for a second and 1 after that, and finishes after ten balanced scales", () => {
    let s: unknown = start(2);
    for (let round = 0; round < 10; round++) {
      const sol = (s as ReturnType<typeof start>).scale.solution;
      if (round === 1) s = ask(s, { kind: "try", value: sol + 1 });
      s = ask(s, { kind: "try", value: sol });
      expect(driver.finished(s)).toBe(false);
      s = ask(s, { kind: "next" });
    }
    expect(driver.finished(s)).toBe(true);
    expect(driver.result(s, "p1")).toMatchObject({
      score: 10,
      unit: "scales",
      right: 10,
      wrong: 1,
      tiebreak: { value: 29, order: "higher" },
    });
  });

  it("refuses to move on before the scale is level and ignores out-of-range tries", () => {
    const s = start(3);
    expect(ask(s, { kind: "next" })).toBe(s);
    expect(ask(s, { kind: "try", value: 5000 })).toBe(s);
  });

  it("uses a multiplier only from grade 6, so younger kids solve one-step scales", () => {
    for (let i = 0; i < 20; i++) {
      expect(start(5, `a${i}`).scale.factor).toBe(1);
      expect(start(6, `a${i}`).scale.factor).toBeGreaterThan(1);
    }
  });
});
