import { word } from "./i18n.ts";
import { INK, pill, type Stage, sprite, stillPlease, text } from "./sea/stage.ts";
import { drift, onBoard, patch, toySparks } from "./sea/toy.ts";

/** Who moves into three corals of each kind: its picture, the side of its frame and frames a second. */
const LIVE = [
  ["fish-orange", 61, 9],
  ["seahorse", 65, 6],
  ["turtle", 74, 7],
  ["octo", 66, 5],
] as const;
/** The side of a coral's frame on the child's bed. */
const CORAL = 76;
/** The class screen's reef is this many patches wide, and as many rows as 40 need. */
const PATCHES = 8;
/** The narrowest water, in board units, that shows the four beds of a row whole. */
const BEDS = 352;
/** A water lower than this, in pixels, has no room for the chips below the front beds; `reef.css` keeps the same line. */
const LOW = 260;

/** What a spot holds, as the room's driver numbers it: 0 empty, 1 to 4 a coral, 5 to 8 a coral with its creature. */
export const coralAt = (cell: number) => (cell ? (cell - 1) % 4 : -1);
export const lives = (cell: number) => cell > 4;

/** Where bed `i` is painted into the still picture, in board units; rows further back are narrower. */
function bed(i: number): { x: number; y: number } {
  const row = Math.floor(i / 4);
  return { x: ((i % 4) - 1.5) * 84.8 * (0.94 + 0.03 * row), y: -74 + 84.8 * row };
}

/** Where spot `i` is on a water of this size, in CSS pixels, and how many of them a board unit spans. */
export function spot({ w, h }: Stage, i: number): { x: number; y: number; k: number } {
  const k = Math.min(w / BEDS, Math.max(w / 640, h / 400));
  const { x, y } = bed(i);
  return { x: w / 2 + x * k, y: h / 2 + y * k, k };
}

/** A sprite stood on x, y: `up` above that point it is drawn, turned and squashed about it. */
function stood(
  s: Stage,
  name: string,
  x: number,
  y: number,
  side: number,
  up: number,
  angle: number,
  wide = 1,
): void {
  s.c.save();
  s.c.translate(x, y);
  s.c.rotate(angle);
  s.c.scale(2 - wide, wide);
  sprite(s, `toy/${name}`, 0, -up, side);
  s.c.restore();
}

let lit: { z: number; im: HTMLCanvasElement } | undefined;
/**
 * A free bed's glow and plus. Painted once for a size and then copied dot for dot: seven of them scaled and outlined
 * anew each frame cost a slow phone its frame rate.
 */
function glow(b: Stage, x: number, y: number, alpha: number): void {
  const z = b.c.getTransform().a;
  // The plus waits for its font, or the copy would keep the stand-in's.
  if (lit?.z !== z || !document.fonts.check('800 34px "Baloo 2"', "+")) {
    const im = document.createElement("canvas");
    im.width = Math.ceil(108 * z);
    im.height = Math.ceil(82 * z);
    const c = im.getContext("2d") as CanvasRenderingContext2D;
    c.setTransform(z, 0, 0, z, im.width / 2, im.height / 2);
    patch({ ...b, c }, 0, 0, 54, 41, "#ffb000", 1);
    text({ ...b, c }, "+", 0, 2, 34);
    lit = { z, im };
  }
  b.c.globalAlpha = alpha;
  b.c.drawImage(
    lit.im,
    x - lit.im.width / z / 2,
    y - lit.im.height / z / 2,
    lit.im.width / z,
    lit.im.height / z,
  );
  b.c.globalAlpha = 1;
}

/** Seconds a whale takes to swim past. */
const WHALE = 5;
function whaleSwims(s: Stage, age: number, y: number, side: number): void {
  if (age >= WHALE) return;
  const still = stillPlease();
  const x = s.w * (still ? 0 : -0.75 + (1.5 * age) / WHALE);
  patch(s, x + 23, y + 70, side * 0.3, side * 0.11, "#0d3a63", 0.42);
  sprite(s, "toy/whale", x, y + (still ? 0 : Math.sin(s.t * 1.5) * 8), side, still ? 0 : s.t * 5);
}

/** One child's bed. It keeps what is still in the air between frames. */
export function reefScene() {
  const sparkle = toySparks();
  /** Seconds since each thing happened; these only run while the scene is drawn. */
  let grown: { spot: number; age: number } | undefined;
  let flying: { from: number[]; to: number; kind: number; age: number } | undefined;
  let gone: { kind: number; age: number } | undefined;
  let whale = WHALE;
  let burst: number | undefined;

  function draw(s: Stage, cells: readonly number[], holding: boolean): void {
    const moving = !stillPlease();
    const low = s.h < LOW;
    onBoard(
      s,
      "reef-back",
      0,
      (b) => {
        const { c, w, h, dt, t } = b;
        drift(b);
        whale += dt;
        whaleSwims(b, whale, -112, 248);
        if (grown) grown.age += dt;
        if (burst !== undefined) {
          const p = bed(burst);
          sparkle.burst(p.x, p.y - 20, 10, 1);
          burst = undefined;
        }
        for (let i = 0; i < 12; i++) {
          const { x, y } = bed(i);
          const cell = cells[i] ?? 0;
          if (!cell) {
            if (holding) glow(b, x, y, moving ? 0.85 + 0.15 * Math.sin(t * 5) : 0.85);
            continue;
          }
          patch(b, x + 8, y + 10, 42, 20, "#4a2a08", 0.5);
          const age = moving && grown?.spot === i ? Math.min(1, grown.age * 3.4) : 1;
          const kind = coralAt(cell);
          stood(
            b,
            `coral-${kind}`,
            x,
            y + 12,
            CORAL * (lives(cell) ? 1.14 : 1.04) * Math.max(0.15, age),
            38,
            moving ? Math.sin(t * 1.3 + i) * 0.03 : 0,
            1 + Math.sin(age * Math.PI) * 0.3,
          );
          if (!lives(cell)) continue;
          const [name, side, speed] = LIVE[kind] as (typeof LIVE)[number];
          const a = moving ? t * 0.8 + i : 1.2;
          sprite(
            b,
            `toy/${name}`,
            x + Math.sin(a) * 15,
            y - (kind === 3 ? 40 : 44) + Math.sin(a * 2) * 3,
            side * age,
            moving ? t * speed + i : 0,
            kind !== 3 && Math.cos(a) < 0,
          );
        }
        if (flying) {
          flying.age += dt * 2.4;
          const { from, to, kind, age } = flying;
          const z = bed(to);
          for (const i of from) {
            const a = bed(i);
            sprite(
              b,
              `toy/coral-${kind}`,
              a.x + (z.x - a.x) * age,
              a.y - 24 - Math.sin(age * Math.PI) * 34 + (z.y - a.y) * age,
              CORAL * 0.85 * (1 - 0.5 * age),
            );
          }
          if (age >= 1) flying = undefined;
        }
        if (gone) {
          gone.age += dt;
          const { kind, age } = gone;
          stood(b, `coral-${kind}`, w * 0.6 * age, 160 - 200 * age, CORAL * 0.8, 0, age * 7);
          if (age >= 1.2) gone = undefined;
        }
        // Which creatures live here now; a passing whale has the top of the water to itself.
        if (whale >= WHALE)
          for (let k = 0; k < 4; k++) {
            const here = cells.some((cell) => lives(cell) && coralAt(cell) === k);
            const x = (k - 1.5) * 50;
            const y = low ? h / 2 - 22 : 26 - h / 2;
            c.beginPath();
            c.arc(x, y, 20, 0, Math.PI * 2);
            c.fillStyle = here ? "#fff" : "#ffffff70";
            c.fill();
            c.lineWidth = 2.4;
            c.strokeStyle = here ? "#2fd9a3" : INK;
            c.stroke();
            const [name, side] = LIVE[k] as (typeof LIVE)[number];
            c.globalAlpha = here ? 1 : 0.4;
            sprite(b, `toy/${name}`, x, y, side * 0.6);
            c.globalAlpha = 1;
          }
        sparkle.draw(b);
      },
      s.w / BEDS,
    );
  }

  return {
    draw,
    planted(at: number) {
      grown = { spot: at, age: 0 };
      burst = at;
    },
    merged(to: number, from: number[], kind: number) {
      grown = { spot: to, age: 0 };
      if (!stillPlease()) flying = { from, to, kind, age: 0 };
      burst = to;
    },
    /** A wrong answer's coral drifts off. */
    lost(kind: number) {
      if (!stillPlease()) gone = { kind, age: 0 };
    },
    whale() {
      whale = 0;
    },
  };
}

export type Patch = { name: string; cells: readonly number[]; score: number };

/** The class reef: a patch for each child, the leaders named. */
export function reefClassScene() {
  /** Each patch's creatures at the last frame, and how long its glow has left. */
  const seen: { score: number; glow: number }[] = [];
  let whale = WHALE;

  function draw(s: Stage, patches: readonly Patch[]): void {
    onBoard(s, "class-back", 0, (b) => {
      const { c, w, h, dt, t } = b;
      const moving = !stillPlease();
      drift(b);
      whale += dt;
      whaleSwims(b, whale, -118, 234);
      // Forty patches fill 620 by 330 units; a narrower or lower screen shrinks them all.
      const fit = Math.min(1, w / 620, h / 330);
      c.save();
      c.scale(fit, fit);
      const wide = w / fit;
      const best = Math.max(0, ...patches.map((p) => p.score));
      const names: [string, number, number][] = [];
      const rows = Math.ceil(patches.length / PATCHES);
      patches.forEach((o, n) => {
        const row = Math.floor(n / PATCHES);
        // Only a lone row is centred on its own length; a short last row lines up under the others.
        const across = rows > 1 ? PATCHES : patches.length;
        const x0 = ((n % PATCHES) - (across - 1) / 2) * 76;
        const y0 = -88 + (row + (5 - rows) / 2) * 56;
        seen[n] ??= { score: o.score, glow: 0 };
        const was = seen[n];
        if (o.score > was.score) was.glow = 1;
        was.score = o.score;
        was.glow = Math.max(0, was.glow - dt);
        patch(b, x0, y0 + 6, 48, 25, "#8a5a2b", 0.35);
        c.beginPath();
        c.ellipse(x0, y0 + 5, 34, 16, 0, 0, Math.PI * 2);
        c.fillStyle = was.glow ? "#ffc933" : "#d9a066";
        c.fill();
        c.lineWidth = 4;
        c.strokeStyle = "#cdbff7";
        c.stroke();
        o.cells.forEach((cell, i) => {
          if (!cell) return;
          const x = x0 + ((i % 4) - 1.5) * 15;
          const y = y0 + (Math.floor(i / 4) - 0.8) * 9;
          const kind = coralAt(cell);
          if (!lives(cell)) {
            sprite(b, `toy/coral-${kind}`, x, y, 21);
            return;
          }
          const [name, side, speed] = LIVE[kind] as (typeof LIVE)[number];
          const bob = moving ? Math.sin(t * 2 + i) : 0;
          sprite(b, `toy/${name}`, x, y - 7 + bob, side * 0.42, moving ? t * speed + i : 0);
        });
        // Three names at most: a class that ties would cover its own reef.
        if (best && o.score === best && names.length < 3)
          names.push([`${o.name} ${o.score}`, x0, y0 + 21]);
      });
      c.font = '800 11px "Baloo 2", sans-serif';
      for (const [words, x, y] of names) {
        const edge = wide / 2 - c.measureText(words).width / 2 - 10;
        pill(b, words, Math.max(-edge, Math.min(edge, x)), y, 11, "#ffc933", INK, INK);
      }
      c.restore();
    });
  }

  return {
    draw,
    whale() {
      whale = 0;
    },
  };
}

/** A coral's name, its creature's, and the coral as a sentence takes it. */
export const coralName = (k: number) =>
  [
    word("anemone", "tengeri rózsa"),
    word("sea grass", "tengerifű"),
    word("sponge", "szivacs"),
    word("shell", "kagyló"),
  ][k] as string;
export const aCoral = (k: number) =>
  [
    word("an anemone", "tengeri rózsa"),
    word("sea grass", "tengerifű"),
    word("a sponge", "szivacs"),
    word("a shell", "kagyló"),
  ][k] as string;
export const creatureName = (k: number) =>
  [
    word("clownfish", "bohóchal"),
    word("seahorse", "csikóhal"),
    word("turtle", "teknős"),
    word("octopus", "polip"),
  ][k] as string;
