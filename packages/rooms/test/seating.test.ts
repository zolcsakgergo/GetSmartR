import { describe, expect, it } from "vitest";
import { seatTables, splitTeams, tableSizes } from "../src/seating.ts";

const kids = (levels: number[]) => levels.map((level, i) => ({ id: `p${i + 1}`, level }));

describe("tables of two to five", () => {
  it("splits the arena into as few, as even tables as the limit allows", () => {
    expect(tableSizes(5, 2, 5)).toEqual([5]);
    expect(tableSizes(6, 2, 5)).toEqual([3, 3]);
    expect(tableSizes(7, 2, 5)).toEqual([4, 3]);
    expect(tableSizes(11, 2, 5)).toEqual([4, 4, 3]);
    expect(tableSizes(9, 2, 4)).toEqual([3, 3, 3]);
  });

  it("refuses an arena too small for one table", () => {
    expect(tableSizes(1, 2, 5)).toBeNull();
    expect(tableSizes(3, 4, 5)).toBeNull();
  });

  it("seats by level so neighbours in level share a table", () => {
    const tables = seatTables(kids([9, 1, 8, 2, 7, 3]), { min: 2, max: 3 }, "level", "s");
    expect(tables).toEqual([
      ["p1", "p3", "p5"],
      ["p6", "p4", "p2"],
    ]);
  });

  it("seats by level the same way whatever order the kids joined in", () => {
    const a = kids([5, 5, 5, 5]);
    const b = [...a].reverse();
    expect(seatTables(b, { min: 2, max: 2 }, "level", "x")).toEqual(
      seatTables(a, { min: 2, max: 2 }, "level", "y"),
    );
  });

  it("seats at random from the seed, so a reloaded host rebuilds the same tables", () => {
    const k = kids([1, 2, 3, 4, 5, 6, 7, 8]);
    const first = seatTables(k, { min: 2, max: 4 }, "random", "seed-a");
    expect(seatTables([...k].reverse(), { min: 2, max: 4 }, "random", "seed-a")).toEqual(first);
    expect(seatTables(k, { min: 2, max: 4 }, "random", "seed-b")).not.toEqual(first);
    expect(first?.flat().sort()).toEqual(k.map((x) => x.id).sort());
  });

  it("returns nothing when the game needs more kids than are here", () => {
    expect(seatTables(kids([1, 2, 3]), { min: 4, max: 5 }, "random", "s")).toBeNull();
  });
});

describe("splitting the arena into teams", () => {
  it("makes the asked number of teams, as even as it can", () => {
    const sizes = (n: number, teams: number) =>
      splitTeams(kids(Array(n).fill(1)), teams, "random", "s")?.map((t) => t.length);
    expect(sizes(10, 2)).toEqual([5, 5]);
    expect(sizes(11, 3)).toEqual([4, 4, 3]);
    expect(sizes(7, 5)).toEqual([2, 2, 1, 1, 1]);
  });

  it("refuses an arena with fewer kids than teams", () => {
    expect(splitTeams(kids([1, 2, 3]), 4, "random", "s")).toBeNull();
  });

  it("uses every kid once, and splits the same way for the same seed whatever the join order", () => {
    const a = kids([1, 2, 3, 4, 5, 6, 7]);
    const teams = splitTeams(a, 3, "random", "seed") as string[][];
    expect([...teams.flat()].sort()).toEqual(a.map((k) => k.id).sort());
    expect(splitTeams([...a].reverse(), 3, "random", "seed")).toEqual(teams);
    expect(splitTeams(a, 3, "random", "other")).not.toEqual(teams);
  });

  it("deals by level back and forth, so no team holds all the strongest kids", () => {
    const teams = splitTeams(kids([9, 8, 7, 6, 5, 4]), 2, "level", "s");
    expect(teams).toEqual([
      ["p1", "p4", "p5"],
      ["p2", "p3", "p6"],
    ]);
  });
});
