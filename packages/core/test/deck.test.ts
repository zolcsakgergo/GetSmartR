import { describe, expect, it } from "vitest";
import { deck } from "../src/index.ts";

// GETS-5 specifies ordered and random draws without repeats from printed packs.
const orangeEasy = ["ORANGE • EASY • 01", "ORANGE • EASY • 02", "ORANGE • EASY • 03"];

describe("printed deck draws", () => {
  it("draws the printed sequence once and then ends", () => {
    const pile = deck(orangeEasy, "printed", "classroom");
    expect(pile.next().value).toBe("ORANGE • EASY • 01");
    expect(pile.next().value).toBe("ORANGE • EASY • 02");
    expect(pile.next().value).toBe("ORANGE • EASY • 03");
    expect(pile.next().done).toBe(true);
  });

  it("draws a seeded permutation without changing the source", () => {
    const first = Array.from({ [Symbol.iterator]: () => deck(orangeEasy, "random", "orange") });
    const second = Array.from({ [Symbol.iterator]: () => deck(orangeEasy, "random", "orange") });
    expect(first).toEqual(second);
    expect(first).not.toEqual(orangeEasy);
    expect(first.slice().sort()).toEqual(orangeEasy);
    expect(orangeEasy).toEqual(["ORANGE • EASY • 01", "ORANGE • EASY • 02", "ORANGE • EASY • 03"]);
  });
});
