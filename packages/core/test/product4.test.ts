import { describe, expect, it } from "vitest";
import {
  P4_SIZE,
  type Product4State,
  product4,
  product4Computer,
  product4Results,
} from "../src/product4.ts";

const seats = ["a", "b"] as const;
const start = (seed = "class-7", negatives = false) => product4.init({ seats, seed, negatives });
const other = (s: Product4State, clip: 0 | 1) => s.clips[clip === 0 ? 1 : 0] as number;

/** Puts the clips where moving clip 0 to the returned factor lands on `square`. */
function reach(s: Product4State, square: number): { state: Product4State; to: number } {
  const p = s.grid[square] as number;
  for (const to of s.factors) {
    const y = p / to;
    if (s.factors.includes(y)) {
      const first = s.factors.find((f) => f !== to) as number;
      return { state: { ...s, clips: [first, y] }, to };
    }
  }
  throw new Error(`no factors make ${p}`);
}
const claim = (s: Product4State, seat: string, square: number) => {
  const { state, to } = reach(s, square);
  return product4.act({ ...state, turn: seat }, seat, { type: "move", clip: 0, to, square });
};
const own = (s: Product4State, mine: Record<number, string>): Product4State => ({
  ...s,
  owner: s.owner.map((o, i) => mine[i] ?? o),
});

describe("Product Four grid (GETS-32: the 36 products of 1-9, shuffled by the host's seed each game)", () => {
  it("holds the 36 distinct products of 1 to 9 in a 6 x 6 grid", () => {
    expect(P4_SIZE ** 2).toBe(36);
    expect([...start().grid].sort((x, y) => x - y)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 15, 16, 18, 20, 21, 24, 25, 27, 28, 30, 32, 35, 36, 40,
      42, 45, 48, 49, 54, 56, 63, 64, 72, 81,
    ]);
  });
  it("shuffles by seed: the same seed gives the same grid and another seed another", () => {
    expect(start("x").grid).toEqual(start("x").grid);
    expect(start("x").grid).not.toEqual(start("y").grid);
  });
  it("uses the factors -9 to 9 without 0 for grades 6 to 8, and every square can be reached", () => {
    const s = start("neg", true);
    expect(s.factors).toEqual([-9, -8, -7, -6, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(new Set(s.grid).size).toBe(36);
    const reachable = new Set(s.factors.flatMap((a) => s.factors.map((b) => a * b)));
    expect(s.grid.every((p) => reachable.has(p))).toBe(true);
    expect(s.grid.some((p) => p < 0)).toBe(true);
  });
});

describe("Product Four moves", () => {
  it("claims the square on a right answer and passes the turn", () => {
    const s = start();
    const square = s.grid.indexOf(2 * other(s, 0));
    const next = product4.act(s, "a", { type: "move", clip: 0, to: 2, square });
    expect(next.owner[square]).toBe("a");
    expect(next.clips).toEqual([2, 9]);
    expect(next.turn).toBe("b");
    expect(next.right.a).toBe(1);
  });
  it("moves the clip but claims nothing on a wrong answer, and passes the turn", () => {
    const s = start();
    const right = s.grid.indexOf(2 * other(s, 0));
    const next = product4.act(s, "a", { type: "move", clip: 0, to: 2, square: (right + 1) % 36 });
    expect(next.clips).toEqual([2, 9]);
    expect(next.owner.every((o) => o === null)).toBe(true);
    expect(next.turn).toBe("b");
    expect(next.wrong.a).toBe(1);
  });
  it("refuses a move out of turn, to the clip's own factor, to a claimed square or to an unknown factor", () => {
    const s = start();
    const at18 = own(s, { [s.grid.indexOf(18)]: "b" });
    expect(product4.act(s, "b", { type: "move", clip: 0, to: 2, square: 0 })).toBe(s);
    expect(product4.act(s, "a", { type: "move", clip: 0, to: 1, square: 0 })).toBe(s);
    expect(product4.act(s, "a", { type: "move", clip: 0, to: 12, square: 0 })).toBe(s);
    expect(
      product4.act(at18, "a", { type: "move", clip: 0, to: 2, square: at18.grid.indexOf(18) }),
    ).toBe(at18);
  });
  it("lists the free moves to the seat to move and none to the other seat", () => {
    const s = start();
    expect(product4.legal(s, "b")).toEqual([]);
    const legal = product4.legal(s, "a");
    expect(legal).toContainEqual({ clip: 0, to: 2 });
    expect(legal).not.toContainEqual({ clip: 0, to: 1 });
    expect(legal).toHaveLength(16);
  });
  it("gives each seat its own view with nothing hidden from the other", () => {
    const s = start();
    expect(product4.view(s, "b").legal).toEqual([]);
    expect(product4.view(s, "a").grid).toEqual(product4.view(s, "b").grid);
  });
});

describe("Product Four endings", () => {
  it("ends when a seat makes four in a row and gives it the win", () => {
    const s = claim(own(start(), { 0: "a", 1: "a", 2: "a" }), "a", 3);
    expect(s.finished).toBe(true);
    expect(s.turn).toBeNull();
    expect(s.line).toEqual({ seat: "a", squares: [3, 2, 1, 0] });
    expect(product4Results(s)).toEqual([
      { seat: "a", points: 3, squares: 4 },
      { seat: "b", points: 0, squares: 0 },
    ]);
  });
  it.each([
    ["column", [1, 7, 13, 19]],
    ["diagonal", [0, 7, 14, 21]],
    ["other diagonal", [4, 9, 14, 19]],
  ])("counts a %s as a line", (_, squares) => {
    const last = squares[3] as number;
    const s = claim(
      own(start(), Object.fromEntries(squares.slice(0, 3).map((q) => [q, "a"]))),
      "a",
      last,
    );
    expect(s.line?.squares.slice().sort((x, y) => x - y)).toEqual(squares);
  });
  it("does not count three in a row, or a run broken by the other seat", () => {
    const s = claim(own(start(), { 0: "a", 1: "a", 2: "b" }), "a", 3);
    expect(s.line).toBeNull();
    expect(s.finished).toBe(false);
  });
  it("ends by squares when the grid is full, with no line", () => {
    const pattern = start().owner.map((_, i) =>
      (Math.floor((i % 6) / 2) + Math.floor(i / 6)) % 2 === 0 ? "a" : "b",
    );
    const full = { ...start(), owner: pattern.map((o, i) => (i === 5 ? null : i === 6 ? "a" : o)) };
    const s = claim(full, "a", 5);
    expect(s.finished).toBe(true);
    expect(s.line).toBeNull();
    expect(product4Results(s)).toEqual([
      { seat: "a", points: 3, squares: 19 },
      { seat: "b", points: 0, squares: 17 },
    ]);
  });
  it("gives each seat a point for a tie", () => {
    const s = {
      ...start(),
      owner: start().owner.map((_, i) => (i < 18 ? "a" : "b")),
      finished: true,
    };
    expect(product4Results(s).map((r) => r.points)).toEqual([1, 1]);
  });
  it("lets the host pass a turn that ran out, and nobody else's seat", () => {
    const s = start();
    expect(product4.act(s, "a", { type: "pass" }).turn).toBe("b");
    expect(product4.act(s, "b", { type: "pass" })).toBe(s);
  });
});

describe("Product Four computer", () => {
  it("takes the square that makes four in a row", () => {
    const { state } = reach(own(start("win"), { 0: "b", 1: "b", 2: "b" }), 3);
    expect(product4Computer({ ...state, turn: "b" })).toMatchObject({ type: "move", square: 3 });
  });
  it("blocks the other seat's four in a row when it cannot win", () => {
    const { state } = reach(own(start("block"), { 0: "a", 1: "a", 2: "a" }), 3);
    expect(product4Computer({ ...state, turn: "b" })).toMatchObject({ type: "move", square: 3 });
  });
  it("always names the right square and plays two computers to the end of a game", () => {
    let s = start("full-game");
    let moves = 0;
    while (!s.finished && moves < 80) {
      const next = product4.act(s, s.turn as string, product4Computer(s));
      expect(next).not.toBe(s);
      expect(next.wrong).toEqual(s.wrong);
      s = next;
      moves++;
    }
    expect(s.finished).toBe(true);
    expect(product4Results(s).reduce((n, r) => n + r.points, 0)).toBeGreaterThan(0);
  });
});
