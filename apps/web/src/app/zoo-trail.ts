/**
 * The trail on the toy board, in the board picture's own pixels. These are the numbers the board was rendered from
 * in Blender, so a stone drawn here lies on the painted trail and the long course's water under its 20th and 40th.
 */
export const BOARD_W = 896;
export const BOARD_H = 1872;
type Point = [number, number];
let points: Point[] = [[2.9, 3.1]];
for (let i = 0; i < 6; i++) {
  const x = i % 2 ? 2.8 : 13.2;
  points.push([x, 4.45 + 4.85 * i], [x, 7.35 + 4.85 * i]);
}
points.push([8, 36.3]);
// Each pass cuts every corner at its quarters, keeping both ends.
for (let pass = 0; pass < 5; pass++)
  points = [
    points[0] as Point,
    ...points.slice(1).flatMap((q, i) => {
      const p = points[i] as Point;
      return [0.25, 0.75].map((t): Point => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }),
    points.at(-1) as Point,
  ];
/** The camera looks down at 48 degrees, which shortens the board's depth and lifts what stands on it. */
const path = points.map(([x, y]): Point => [56 * x, 936 - 56 * (0.7431 * (y - 22.5) + 0.1472)]);
const lengths = [0];
for (let i = 1; i < path.length; i++) {
  const [a, b] = [path[i - 1] as Point, path[i] as Point];
  lengths.push((lengths[i - 1] as number) + Math.hypot(b[0] - a[0], b[1] - a[1]));
}
const LENGTH = lengths.at(-1) as number;

/** The place `u` of the way along (0 the gate, 1 the pool), and the unit step along the trail there. */
export function trail(u: number): [x: number, y: number, dx: number, dy: number] {
  const d = Math.max(0, Math.min(1, u)) * LENGTH;
  let i = 1;
  while (i < path.length - 1 && (lengths[i] as number) < d) i++;
  const [a, b] = [path[i - 1] as Point, path[i] as Point];
  const n = (lengths[i] as number) - (lengths[i - 1] as number);
  const t = (d - (lengths[i - 1] as number)) / n;
  const [dx, dy] = [(b[0] - a[0]) / n, (b[1] - a[1]) / n];
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, dx, dy];
}
/** Where on the trail `paces` of a `course` is: the gate is pace 0 and the painted finish line the last. */
export const along = (paces: number, course: number) => 0.022 + (0.94 * paces) / course;
