import type { TugPublic } from "@getsmartr/core";
import {
  backdrop,
  camera,
  near,
  picture,
  roomy,
  type Stage,
  sea,
  sparks,
  stillPlease,
} from "../sea/stage.ts";

const TEAMS = "zoo/teams";
const THINGS = "zoo/things";
// From the packed pictures: a cell of the animals' grid, the point an animal stands on in it, and one of its pixels
// in the scene's units. Three animals to a side, and the grid's rows are those six.
const [CW, CH, AX, AY, UNIT] = [220, 213, 121, 197, 2 / 3];
// The pond, the two posts and the knot's bow: left edge in their strip, width, height and the point each is held by.
const [POND, POST0, POST1, BOW] = [
  [0, 332, 89, 168, 52],
  [334, 79, 142, 17, 135],
  [415, 79, 142, 17, 135],
  [496, 54, 72, 27, 31],
] as const;
/** The scene's ground, below the middle of the backdrop. */
const GROUND = 80;

function thing({ c }: Stage, rect: readonly number[], x: number, y: number, size: number) {
  const im = picture(THINGS);
  if (!im) return;
  const [left, w, h, ax, ay] = rect as [number, number, number, number, number];
  const z = size * (40 / 84);
  c.drawImage(im, left, 0, w, h, x - ax * z, y - ay * z, w * z, h * z);
}

/** The animals of one side pulling the rope. Frames: 0 to 3 pull, 4 and 5 slip, 6 to 9 cheer, 10 and 11 sit dizzy. */
function animal({ c }: Stage, row: number, frame: number, x: number, y: number, size: number) {
  const im = picture(TEAMS);
  if (!im) return;
  const z = size * UNIT;
  c.save();
  c.translate(x, y);
  // The second side faces the first.
  if (row > 2) c.scale(-1, 1);
  c.drawImage(im, Math.floor(frame) * CW, row * CH, CW, CH, -AX * z, -AY * z, CW * z, CH * z);
  c.restore();
}

/**
 * The rope with its two teams, drawn from the public rope alone: on one child's page three animals a side, or with
 * `crowd` one animal for every child. Nothing is drawn while `read` answers nothing. `gone` is told when the canvas has left
 * the page.
 */
export function tugScene(
  canvas: HTMLCanvasElement,
  read: () => { pub: TugPublic; crowd: boolean } | undefined,
  gone?: () => void,
) {
  let knot: number | undefined;
  const right = [0, 0];
  let won = 0;
  /** How lately each side pulled, and each of its animals hopped. */
  const go = [0, 0];
  const hop: number[][] = [[], []];
  const fx = sparks();
  const draw = (s: Stage) => {
    const { c, w, h, t, dt } = s;
    const now = read();
    if (!now) return;
    const { pub, crowd } = now;
    const still = stillPlease();
    const sides = pub.sides.map((side, i) => {
      // One right answer makes one animal hop; a side's members take the hops in turn.
      const n = side.right - (knot === undefined ? side.right : (right[i] as number));
      right[i] = side.right;
      if (n > 0) go[i] = 1;
      const size = crowd ? side.size : 3;
      for (let j = 0; j < n; j++) (hop[i] as number[])[(side.right - j) % size] = 1;
      go[i] = Math.max(0, (go[i] as number) - dt * 1.5);
      return size;
    });
    knot = near(knot ?? pub.knot, pub.knot, dt, 5);
    const winner = pub.over ? (pub.knot > 0 ? 0 : 1) : -1;
    const was = won;
    won = winner < 0 ? 0 : won + dt;

    const cam = camera(s);
    const many = Math.max(...sides) > 3;
    const scale = many ? 0.62 : 0.78;
    const step = many ? 2.6 : 3.4;
    // How far out a side's animals reach from the knot.
    const reach = (n: number) => (many ? 62 + ((n - 1) >> 1) * 25 : 66 + (n - 1) * 36);
    const end = Math.max(...sides.map(reach)) + 22 * scale;
    const e = many ? Math.min(roomy(cam, 205), cam.hw / (end + 10 * step)) : roomy(cam, 205);
    const off = -knot * step;
    const jig = still || pub.over ? 0 : Math.sin(t * 9) * 1.1;
    const rope = -38 * scale;

    backdrop(s, "zoo/back");
    c.save();
    c.translate(w / 2, h / 2 + GROUND * cam.k);
    c.scale(cam.k * e, cam.k * e);
    thing(s, POND, 0, 2, scale + 0.02);
    for (const [post, at] of [
      [POST0, -10],
      [POST1, 10],
    ] as const)
      thing(s, post, at * step - 4, -13, many ? 0.75 : 0.9);
    if (!pub.over) {
      const x = off + jig;
      for (const [color, wide, dashes] of [
        ["#8a5522", 8, []],
        ["#dca052", 5.6, []],
        ["#f6d08c", 5.6, [3.5, 5]],
      ] as const) {
        c.strokeStyle = color;
        c.lineWidth = wide * (many ? 0.8 : 1);
        c.setLineDash(dashes);
        c.beginPath();
        c.moveTo(x - end, rope + 7);
        c.quadraticCurveTo(x - end + 14, rope, x - end + 30, rope);
        c.quadraticCurveTo(x, rope + 2.5, x + end - 30, rope);
        c.quadraticCurveTo(x + end - 14, rope, x + end, rope + 7);
        c.stroke();
      }
      c.setLineDash([]);
    }
    const all = sides.flatMap((n, side) =>
      Array.from({ length: n }, (_, i) => ({
        side,
        i,
        x: many ? 50 + (i >> 1) * 25 + (i % 2) * 12 : 66 + i * 36,
        y: many ? (i % 2 ? 9 : -6) : ([3, -7, 5][i] as number),
      })),
    );
    // Back to front, and on one line the outer animal behind the inner one.
    all.sort((a, b) => a.y - b.y || b.x - a.x);
    for (const a of all) {
      const u = (hop[a.side] as number[])[a.i] ?? 0;
      (hop[a.side] as number[])[a.i] = Math.max(0, u - dt * 1.7);
      const sign = a.side ? 1 : -1;
      const beat = a.i * 0.37 + a.side / 2;
      let frame = still ? 1 : (t * (2.2 + (go[a.side] as number) * 5) + beat) % 4;
      let x = sign * a.x + off + jig;
      let y = a.y;
      let up = 0;
      if (winner === a.side) frame = 6 + (still ? 2 : (t * 5 + beat * 4) % 4);
      else if (winner >= 0) {
        // The losers are dragged off their feet and into the pond, however long their line was.
        const k = still ? 1 : Math.min(1, won * 3);
        const wet = sign * (14 + ((a.x - 50) / (reach(sides[a.side] as number) - 49)) * 52);
        x += (wet - x) * k;
        y += 4 * k;
        frame = 10 + (still ? 0 : (t * 2 + beat) % 2);
      } else if (!still) {
        if ((go[1 - a.side] as number) > 0.35 && (go[a.side] as number) < 0.3)
          frame = 4 + ((t * 5 + beat) % 2);
        else if (u > 0.4) frame = 1 + ((t * 9) % 2);
        if (many) up = Math.sin(u * Math.PI) * 5;
      }
      c.fillStyle = "#3a2a1244";
      c.beginPath();
      c.ellipse(x, y + 1, 27 * scale, 7 * scale, 0, 0, 7);
      c.fill();
      animal(s, a.side * 3 + (a.i % 3), frame, x, y - up, scale);
    }
    if (!pub.over) thing(s, BOW, off + jig, rope + 1, many ? 0.8 : 1.05);
    c.restore();
    // The splash as the losers land.
    if (winner >= 0 && !was)
      fx.burst(w / 2 - (winner ? -30 : 30) * cam.k * e, h / 2 + GROUND * cam.k, 26, cam.k);
    fx.draw(s);
  };
  return sea(canvas, draw, gone);
}
