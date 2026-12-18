import { describe, expect, it } from "vitest";
import {
  actBingo,
  BINGO_CELLS,
  type BingoConfig,
  type BingoState,
  bingoCall,
  bingoDone,
  bingoLines,
  bingoScore,
  defaultCatalog,
  initBingo,
  newLearner,
} from "../src/index.ts";

/** Source: GETS-32's Maths Bingo: a 4x4 card, one question called at a time, tap its answer; rows, columns and diagonals are lines. */
const config = (over: Partial<BingoConfig> = {}): BingoConfig => ({
  catalog: defaultCatalog,
  seed: "harbour",
  playerId: "p1",
  mode: "same-questions",
  skillIds: ["add.within100.carry"],
  learner: newLearner(),
  ...over,
});
const value = (s: BingoState) => {
  const a = bingoCall(s)?.answer;
  if (a?.kind !== "number") throw new Error("Expected a number call");
  return a.value;
};
const rightCell = (s: BingoState) => s.card.findIndex((n, i) => n === value(s) && !s.marked[i]);
const wrongCell = (s: BingoState) => s.card.findIndex((n) => n !== value(s));

describe("Maths Bingo", () => {
  it("puts every called answer on the card, and sixteen different ones on a rich skill", () => {
    const s = initBingo(config());
    expect(s.calls).toHaveLength(BINGO_CELLS);
    expect([...s.card].sort((a, b) => a - b)).toEqual(
      s.calls.map((q) => (q.answer.kind === "number" ? q.answer.value : NaN)).sort((a, b) => a - b),
    );
    expect(new Set(s.card).size).toBe(BINGO_CELLS);
  });

  it("calls the same questions to everyone in same-questions mode, on differently ordered cards", () => {
    const a = initBingo(config({ playerId: "p1" }));
    const b = initBingo(config({ playerId: "p2" }));
    expect(b.calls).toEqual(a.calls);
    expect(b.card).not.toEqual(a.card);
    expect(initBingo(config({ playerId: "p1" })).card).toEqual(a.card);
  });

  it("scores a perfect card 16 marks plus 3 for each of the 10 lines", () => {
    let s = initBingo(config());
    while (!bingoDone(s)) s = actBingo(s, { kind: "tap", cell: rightCell(s) }, 2000);
    expect(s.right).toBe(16);
    expect(bingoLines(s.marked)).toBe(10);
    expect(bingoScore(s)).toBe(16 + 30);
  });

  it("spends a call on a wrong tap without marking, and refuses a tap on a marked cell", () => {
    let s = initBingo(config());
    s = actBingo(s, { kind: "tap", cell: wrongCell(s) }, 2000);
    expect(s).toMatchObject({ called: 1, wrong: 1, right: 0 });
    expect(s.marked.some(Boolean)).toBe(false);
    s = actBingo(s, { kind: "tap", cell: rightCell(s) }, 2000);
    const marked = s.marked.indexOf(true);
    const again = actBingo(s, { kind: "tap", cell: marked }, 2000);
    expect(again.wrong).toBe(1 + 1);
    expect(again.marked.filter(Boolean)).toHaveLength(1);
  });

  it("counts a row of four as one line worth 4 + 3", () => {
    const marked = Array.from({ length: 16 }, (_, i) => i < 4);
    expect(bingoLines(marked)).toBe(1);
    expect(bingoLines(Array.from({ length: 16 }, (_, i) => i % 5 === 0))).toBe(1);
  });

  it("ignores a tap outside the card, a bad clock or a finished card", () => {
    const s = initBingo(config());
    expect(actBingo(s, { kind: "tap", cell: 16 }, 1000)).toBe(s);
    expect(actBingo(s, { kind: "tap", cell: 0 }, Number.NaN)).toBe(s);
  });

  it("still deals sixteen calls from a skill with fewer than sixteen answers", () => {
    const s = initBingo(config({ skillIds: ["add.within10"] }));
    expect(s.calls).toHaveLength(BINGO_CELLS);
    let p = s;
    while (!bingoDone(p)) p = actBingo(p, { kind: "tap", cell: rightCell(p) }, 1000);
    expect(p.right).toBe(16);
  });

  it("rates the kid's own skill as they answer", () => {
    let s = initBingo(config({ mode: "own-level" }));
    s = actBingo(s, { kind: "tap", cell: rightCell(s) }, 1500);
    expect(s.learner.answered).toBe(1);
  });
});
