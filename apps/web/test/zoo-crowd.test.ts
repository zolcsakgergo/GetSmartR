import { describe, expect, it } from "vitest";
import { crowd } from "../src/app/zoo-crowd.ts";

// The approved class-screen plan: every face up to 40 is visible without covering another. The sizes are what the
// class screen leaves its map on 1024×600, 1280×800 and 1920×1080 pages, and on a tablet held upright.
const SCREENS = [
  [1024, 478],
  [1280, 675],
  [1920, 955],
  [800, 870],
] as const;
/** Where a class of 40 bunches: at the gate, all home, and along the trail with the first three named. */
const CLASSES: [string, (i: number) => number][] = [
  ["waiting at the gate", () => 0],
  ["all home", () => 56],
  ["spread along the trail", (i) => (i < 4 ? 56 : (i * 17) % 47)],
];

describe.each(SCREENS)("a class of 40 on a %i×%i map", (width, height) => {
  it.each(CLASSES)("%s: no face or name covers a face", (_, score) => {
    const racers = Array.from({ length: 40 }, (_, i) => ({ score: score(i) }));
    const leaders = racers.filter((r) => r.score > 0 && r.score < 56).slice(0, 3);
    // The named go first, as the screen places them; 124 pixels is a long nickname's tag.
    const order = [
      ...leaders.map((r) => ({ ...r, tag: 124 })),
      ...racers.filter((r) => !leaders.includes(r)),
    ];
    const { faces, size } = crowd(order, 56, width, height);
    expect(faces).toHaveLength(40);
    faces.forEach((a, i) => {
      expect(a.x).toBeGreaterThanOrEqual(size / 2);
      expect(a.x).toBeLessThanOrEqual(width - size / 2);
      expect(a.y).toBeGreaterThanOrEqual(size / 2);
      expect(a.y).toBeLessThanOrEqual(height - size / 2);
      for (const b of faces.slice(i + 1))
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(size);
    });
    leaders.forEach((_, i) => {
      const own = faces[i] as { x: number; y: number };
      // The tag sits above its own face, 26 pixels tall.
      const bottom = own.y - size / 2 - 2;
      const covered = faces.filter(
        (f) =>
          f !== own &&
          Math.abs(f.x - own.x) < 62 + size / 2 - 1 &&
          f.y + size / 2 - 1 > bottom - 26 &&
          f.y - size / 2 + 1 < bottom,
      );
      expect(covered).toEqual([]);
    });
  });
});
