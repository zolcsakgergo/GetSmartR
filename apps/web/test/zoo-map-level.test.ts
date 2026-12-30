import { describe, expect, it } from "vitest";
import { zooMap } from "../src/app/zooclass.ts";

// The teacher's trail: a pace with more than seven children on it takes two columns, so the faces stay on the trail
// and none shares a place. Seven or fewer stay in one column.
const level = (n: number, score = 10) =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, nickname: `Kid ${i + 1}`, score }));

/** Each face's column and row on the trail, as the markup places it. */
const places = (html: string) =>
  [...html.matchAll(/--x:[^;]+;--c:(-?[\d.]+);--y:(\d+)"/g)].map((m) => ({
    column: Number(m[1]),
    row: Number(m[2]),
  }));

describe.each([
  [7, 1],
  [8, 2],
  [9, 2],
  [40, 2],
])("%i children level at one pace take %i column(s)", (n, columns) => {
  it("puts every face in its own place on the trail", () => {
    const found = places(zooMap(level(n), 56, "class"));
    expect(found).toHaveLength(n);
    expect(new Set(found.map((p) => `${p.column},${p.row}`)).size).toBe(n);
    expect(new Set(found.map((p) => p.column)).size).toBe(columns);
  });
});
