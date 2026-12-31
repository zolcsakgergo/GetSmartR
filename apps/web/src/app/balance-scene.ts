import {
  backdrop,
  camera,
  INK,
  part,
  pill,
  roomy,
  type Stage,
  sea,
  sparks,
  stillPlease,
  text,
} from "./sea/stage.ts";

/** The market stall's picture, and the strip of what stands in front of it. */
const BACK = "toy/market-back";
const PARTS = "toy/market";
// The strip's parts, as `part` takes them.
const POLE = [0, 195, 315, 98, 298];
const BEAM = [197, 631, 73, 316, 36];
const BASKET = [830, 252, 108, 126, 89];
const RIM = [1084, 252, 76, 126, 57];
const CRATE = [1338, 92, 110, 46, 95];
const WEIGHT = [1432, 105, 110, 52, 99];

/** What one child's scene shows; `shown` is the number in the crates. */
export interface Look {
  factor: number;
  addend: number;
  target: number;
  direction: 1 | -1 | 0 | null;
  attempts: number;
  points: number;
  shown: string;
  /** The left pan's sum with its box still open. */
  ask: string;
}

function shade({ c }: Stage, x: number, y: number, rx: number, ry: number) {
  c.fillStyle = "#3a2a1220";
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, 7);
  c.fill();
}

/** A weight or a crate with its number on the plate, standing on x, y. */
function load(s: Stage, rect: number[], words: string, x: number, y: number, z: number) {
  part(s, PARTS, rect, x, y, z);
  const [up, px] = rect === WEIGHT ? [8, 18] : [11, words.length > 2 ? 14 : 20];
  text(s, words, x, y - up * z, px * z, INK, "");
}

/**
 * The left pan: a crate for each time the box counts, three at most to a row, each holding the same number, and the
 * weight that is always there.
 */
function crates(s: Stage, { factor: n, addend, shown }: Look, x: number, y: number) {
  // One, two, two, two and three to a row, for the factors 1 to 5.
  const cols = Math.min(n, n > 4 ? 3 : 2);
  const wide = cols * 42 + 50;
  const z = Math.min(1.08, 108 / wide);
  const left = x - (wide * z) / 2;
  for (let i = 0; i < n; i++) {
    const row = (i / cols) | 0;
    // A row that is not full is centred over the one below.
    const short = cols - Math.min(cols, n - row * cols);
    const at = left + z * (21 + 42 * (i % cols) + short * 21);
    load(s, CRATE, shown, at, y - row * 37.6 * z, z);
  }
  load(s, WEIGHT, `${addend}`, left + z * (cols * 42 + 27), y, z);
}

/**
 * One child's market scales. The beam tips by the last try's direction alone, never by how far out it was. `gone` is
 * told when the canvas has left the page.
 */
export function balanceScene(canvas: HTMLCanvasElement, read: () => Look, gone: () => void) {
  let tilt = 0;
  let swing = 0;
  let sorry = 0;
  let tries: number | undefined;
  /** Above any score, so the points a redrawn screen already has are not cheered again. */
  let points = Infinity;
  const fx = sparks("#ffc933");
  const draw = (s: Stage) => {
    const { c, w, h, t, dt } = s;
    const now = read();
    const still = stillPlease();
    const to = now.direction ?? 0;
    if (still) tilt = to;
    else {
      swing += ((to - tilt) * 90 - swing * 7) * dt;
      tilt += swing * dt;
    }
    if (tries !== now.attempts) sorry = to ? 1.6 : 0;
    tries = now.attempts;
    sorry = Math.max(0, sorry - dt);

    backdrop(s, BACK);
    const cam = camera(s);
    const k = cam.k * roomy(cam, 262);
    // Never under 12.5 px on the screen.
    const px = Math.max(16, 12.5 / k);
    const low = 28 + (px - 16) / 2;
    // On the paving's own line, or higher where a short canvas would cut off the labels under the baskets.
    const floor = Math.min(h / 2 + 94 * cam.k, h - 4 - (low + px * 0.8) * k);
    c.save();
    c.translate(w / 2, floor);
    c.scale(k, k);
    const turn = -tilt * 0.17;
    shade(s, 0, 2, 70, 14);
    part(s, PARTS, POLE, 0, 0, 0.95);
    c.save();
    c.translate(0, -132);
    c.rotate(turn);
    part(s, PARTS, BEAM, 0, 0, 0.95);
    c.restore();
    for (const side of [-1, 1]) {
      const endX = side * 133 * Math.cos(turn);
      const endY = side * 133 * Math.sin(turn) - 132;
      // The basket hangs straight; the beam's end never comes further in than this.
      const x = side * 128;
      const y = endY + 104;
      shade(s, side * 128, 4, 60, 11);
      c.strokeStyle = "#8a5522";
      c.lineWidth = 2.4;
      c.beginPath();
      for (const off of [-50, 0, 50]) {
        c.moveTo(endX, endY);
        c.lineTo(x + off, y - (off ? 25 : 34));
      }
      c.stroke();
      part(s, PARTS, BASKET, x, y, 0.98);
      if (side < 0) crates(s, now, x, y - 13);
      else load(s, WEIGHT, `${now.target}`, x, y - 13, 1.3);
      // The basket's front rim goes over what stands in it.
      part(s, PARTS, RIM, x, y, 0.98);
    }
    const level = now.direction === 0;
    // With reduced motion the owl's clock stands still.
    const beat = still ? 0 : t;
    const hop = level ? Math.abs(Math.sin(beat * 7)) * 5 : 0;
    const frame = level ? 2 + (((beat * 6) | 0) % 2) : sorry > 0 ? 1 : 0;
    // The owl's four frames stand 156 apart: calm, wrong and two of joy.
    part(s, PARTS, [1539 + frame * 156, 154, 152, 77, 72], 0, -156 - hop, 0.95);
    pill(s, now.ask, -122, low, px, "#fff", INK, INK);
    pill(s, `${now.target}`, 122, low, px, "#fff", INK, INK);
    c.restore();
    if (now.points > points) {
      fx.say(w / 2, h / 2, `+${now.points - points}`);
      for (const side of [-110, 110]) fx.burst(w / 2 + side * k, floor, 9, cam.k);
    }
    points = now.points;
    fx.draw(s);
  };
  return sea(canvas, draw, gone);
}

/** A child at the host's table: the driver's state says how many scales they have made level. */
export interface Kid {
  id: string;
  name: string;
  state: unknown;
}

/** The class screen's scene: a crate for each child, which hops when its number goes up. */
export function balanceCrowd(canvas: HTMLCanvasElement, read: () => Kid[]) {
  /** Each child's number as last drawn, and what is left of its hop. */
  const seen = new Map<string, [number, number]>();
  return sea(canvas, (s) => {
    const { c, w, h, dt } = s;
    const kids = read();
    const cols = kids.length > 24 ? 8 : kids.length > 12 ? 6 : 4;
    const cw = w / cols;
    const ch = (h - 14) / Math.ceil(kids.length / cols);
    const z = Math.min(ch / 64, cw / 80);
    const made = kids.map((kid) => (kid.state as { balanced: number }).balanced);
    const top = Math.max(1, ...made);
    backdrop(s, BACK);
    c.fillStyle = "#f5f6ffb8";
    c.beginPath();
    c.roundRect(5, 5, w - 10, h - 10, 12);
    c.fill();
    kids.forEach((kid, i) => {
      const n = made[i] as number;
      const [was, left] = seen.get(kid.id) ?? [n, 0];
      const up = n > was ? 1 : Math.max(0, left - dt * 1.6);
      seen.set(kid.id, [n, up]);
      const x = cw * ((i % cols) + 0.5);
      const y = 7 + ch * (((i / cols) | 0) + 1);
      const jump = stillPlease() ? 0 : Math.sin(up * Math.PI) * 7 * z;
      shade(s, x, y - 21 * z, 24 * z, 6 * z);
      part(s, PARTS, CRATE, x, y - 24 * z - jump, 0.74 * z);
      text(s, `${n}`, x, y - 32.5 * z - jump, 17 * z, INK, "");
      pill(s, kid.name, x, y - 9 * z, 8.6 * z, n === top ? "#ffc933" : "#f5f6ff", INK);
    });
  });
}
