/** Where the class screen puts the toy board and every face on it, in the screen's pixels. */
import { along, BOARD_H, BOARD_W, trail } from "./zoo-trail.ts?class";

/** `top` is how far down the board picture, in its own pixels, this piece of it starts. */
export type Panel = { x: number; y: number; w: number; h: number; top: number };
export type Box = [left: number, top: number, right: number, bottom: number];

/**
 * The board is twice as tall as wide, so a wide screen shows its two halves side by side, the trail leaving the
 * top of the left one and going on from the foot of the right one. Whichever draws the map larger wins.
 */
export function panels(width: number, height: number): { k: number; list: Panel[] } {
  const gap = 12,
    half = BOARD_H / 2;
  const whole = Math.min(width / BOARD_W, height / BOARD_H);
  const split = Math.min((width - gap) / (2 * BOARD_W), height / half);
  const two = split > whole;
  const k = two ? split : whole;
  const w = BOARD_W * k,
    h = (two ? half : BOARD_H) * k,
    x = (width - (two ? 2 * w + gap : w)) / 2,
    y = (height - h) / 2;
  const list = two
    ? [
        { x, y, w, h, top: half },
        { x: x + w + gap, y, w, h, top: 0 },
      ]
    : [{ x, y, w, h, top: 0 }];
  return { k, list };
}

/** The point of the screen where `score` paces of the course lies, and the piece of the map it is on. */
export function spot(score: number, course: number, map: ReturnType<typeof panels>) {
  // Home is the pool past the finish line.
  const [bx, by, dx, dy] =
    score >= course ? [448, 270, 0, -1] : trail(along(Math.max(0, score), course));
  const p = map.list.find((q) => by >= q.top) as Panel;
  return { x: p.x + bx * map.k, y: p.y + (by - p.top) * map.k, dx, dy, p };
}

const hits = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

/**
 * Each face as near its own pace's stone as a free place allows, so that none ever covers another; smaller faces
 * should a crowd not fit. A racer with a name `tag` pixels wide keeps room for it above the face, so no face
 * or earlier name covers that either. Those given first stand nearest their stones.
 */
export function crowd(
  racers: readonly { score: number; tag?: number | undefined }[],
  course: number,
  width: number,
  height: number,
) {
  const map = panels(width, height);
  const base = racers.length > 20 ? 62 : racers.length > 10 ? 72 : 84;
  for (let size = Math.max(22, base * map.k); ; size *= 0.9) {
    const faces: { x: number; y: number }[] = [];
    const names: Box[] = [];
    const step = size / 4;
    // Places only ever fill up, so the next child level with one already placed searches on from that ring.
    const full = new Map<number, number>();
    for (const { score, tag } of racers) {
      const at = spot(score, course, map);
      const { p } = at;
      /** The face and name here, if both are free. */
      const free = (x: number, y: number) => {
        const r = size / 2;
        if (x - r < p.x || x + r > p.x + p.w || y - r < p.y || y + r > p.y + p.h) return;
        const face: Box = [x - r, y - r, x + r, y + r];
        if (faces.some((f) => Math.hypot(f.x - x, f.y - y) < size + 1)) return;
        if (names.some((n) => hits(n, face))) return;
        if (!tag) return { x, y, name: undefined };
        const name: Box = [x - tag / 2, y - r - 28, x + tag / 2, y - r - 2];
        if (name[0] < 0 || name[2] > width || name[1] < 0) return;
        if (names.some((n) => hits(n, name))) return;
        if (faces.some((f) => hits([f.x - r, f.y - r, f.x + r, f.y + r], name))) return;
        return { x, y, name };
      };
      let ring = (!tag && full.get(score)) || 0;
      let found = ring ? undefined : free(at.x, at.y);
      // Rings outwards from the stone, until one is as wide as the map's piece.
      for (ring ||= 1; !found && ring * step < p.w + p.h; ring++) {
        const turns = Math.ceil(2 * Math.PI * ring);
        for (let i = 0; !found && i < turns; i++) {
          const a = (i / turns) * 2 * Math.PI;
          found = free(at.x + Math.cos(a) * ring * step, at.y + Math.sin(a) * ring * step);
        }
      }
      if (!found) break;
      // The loop has stepped one ring past the one that had room.
      if (!tag) full.set(score, Math.max(0, ring - 1));
      faces.push({ x: found.x, y: found.y });
      if (found.name) names.push(found.name);
    }
    // A screen too small to hold them at any readable size keeps those that did fit.
    if (faces.length === racers.length || size < 10) return { map, size, faces };
  }
}
