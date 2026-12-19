import { describe, expect, it } from "vitest";
import {
  actPyramid,
  generatePyramid,
  initPyramid,
  PYRAMID_PUZZLES,
  pyramidOver,
  pyramidPuzzle,
  pyramidSolvable,
  pyramidView,
} from "../src/pyramid.ts";

describe("Number Pyramid (approved research)", () => {
  it("replays a seed and leaves every hidden brick reachable by sums or differences", () => {
    for (const rows of [3, 4, 5] as const) {
      for (let seed = 0; seed < 100; seed++) {
        const options = { rows, min: -10, max: 10, denominator: 4, x: true };
        const puzzle = generatePyramid(`class-${seed}`, options);
        expect(generatePyramid(`class-${seed}`, options)).toEqual(puzzle);
        expect(pyramidSolvable(puzzle.given)).toBe(true);
        expect(puzzle.given[0]?.[puzzle.x as number]).toBe(false);
        expect(puzzle.given.at(-1)).toEqual([true]);
        for (let r = 1; r < rows; r++) {
          for (let c = 0; c < (puzzle.values[r]?.length ?? 0); c++) {
            expect(puzzle.values[r]?.[c]).toBe(
              (puzzle.values[r - 1]?.[c] as number) + (puzzle.values[r - 1]?.[c + 1] as number),
            );
          }
        }
      }
    }
  });

  it("rejects a board with more than one unknown in every relation", () => {
    expect(pyramidSolvable([[false, false, false], [false, false], [true]])).toBe(false);
    expect(pyramidSolvable([[false, true, true], [false, true], [true]])).toBe(true);
  });
});

describe("Number Pyramid play (approved research)", () => {
  const tiers = [0, 2, 4];
  it("scores a right brick, counts a wrong one, and finishes after five towers", () => {
    for (const tier of tiers) {
      let s = initPyramid(`play-${tier}`, tier);
      const first = pyramidView(s).rows;
      const hidden = first.flatMap((row, r) =>
        row.flatMap((v, c) => (v === null ? [{ r, c }] : [])),
      );
      const target = hidden[0] as { r: number; c: number };
      const truth = pyramidPuzzle(s).values[target.r]?.[target.c] as number;
      const wrong = actPyramid(s, { kind: "fill", row: target.r, col: target.c, value: truth + 1 });
      expect(wrong).toMatchObject({ right: 0, wrong: 1 });
      expect(actPyramid(wrong, { kind: "fill", row: 99, col: 0, value: 1 })).toBe(wrong);
      while (!pyramidOver(s)) {
        const row = s.known.findIndex((r) => r.includes(false));
        const col = s.known[row]?.indexOf(false) as number;
        s = actPyramid(s, {
          kind: "fill",
          row,
          col,
          value: pyramidPuzzle(s).values[row]?.[col] as number,
        });
      }
      expect(s.done).toBe(PYRAMID_PUZZLES);
      expect(s.wrong).toBe(0);
      expect(pyramidView(s).rows).toEqual([]);
    }
  });

  it("never shows a hidden brick or lets a known one be filled again", () => {
    const s = initPyramid("secret", 3);
    const p = pyramidPuzzle(s);
    const view = pyramidView(s);
    const expected = p.values.map((row, r) => row.map((v, c) => (p.given[r]?.[c] ? v : null)));
    expect(view.rows).toEqual(expected);
    expect(view.x).toBe(p.x);
    expect(actPyramid(s, { kind: "fill", row: p.values.length - 1, col: 0, value: 0 })).toBe(s);
  });
});
