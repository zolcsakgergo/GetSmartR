import { GULP, type GulpFish, gulpX } from "@getsmartr/rooms";
import { backdrop, INK, near, type Stage, sprite, stillPlease, text } from "./sea/stage.ts";
import { drift, put, tag, toySparks } from "./sea/toy.ts";

const FISH = ["orange", "pink", "yellow", "purple", "teal"];
const YELLOW = "#ffc933";
/**
 * How a child looks at each size: the picture, its side in board units (40 to a unit of the render), how large it is
 * drawn, how fast it beats and how large it is on the growth bar.
 */
const BODY = [
  ["fish-orange", 84.8, 0.86, 9, 25],
  ["turtle", 100, 1.15, 6, 32],
  ["shark", 134, 1.18, 7, 32],
  ["whale", 146, 1.42, 5, 34],
] as const;
const body = (size: number) => BODY[size] as (typeof BODY)[number];
export const sizeOf = (eaten: number) => GULP.sizes.filter((n) => eaten >= n).length - 1;
const clamp = (x: number, a: number, b: number) => Math.min(Math.max(x, a), b);

/**
 * The child's sea in board units, 0, 0 in the middle: the CSS pixels a unit spans, what shows of the board, and where
 * each fish's row lies. A screen clearly taller than wide has a pool of its own.
 */
function sight(w: number, h: number) {
  const tall = h > w * 1.1;
  // A phone on its side is held to its height, or the rows would close up over one another.
  const k = tall ? Math.max(w / 400, h / 680) : Math.min(Math.max(w / 640, h / 400), h / 360);
  const [hw, hh] = [w / 2 / k, h / 2 / k];
  // Two lines of a room's chips end 126 px down a phone: the first sum stays clear of them on the narrowest too.
  const top = Math.min(tall ? Math.max(122, 126 / k) : 94, hh * 0.55);
  const bottom = Math.min(tall ? 168 : 120, hh * 0.6);
  const row = (lane: number) => -hh + top + (lane * (2 * hh - top - bottom)) / 5;
  return { tall, k, hw, hh, row };
}

/** Where a fish is on a canvas, between its body and its sum, and how many pixels a board unit spans there. */
export function spot(s: Stage, f: GulpFish, ms: number) {
  const { k, row } = sight(s.w, s.h);
  return { x: gulpX(f, ms) * s.w, y: s.h / 2 + row(f.lane) * k, k };
}

/** Runs `draw` with the canvas in board units around its middle, over the still picture `name`. */
function onPool(
  s: Stage,
  name: "gulp-back" | "gulp-tall",
  k: number,
  draw: (b: Stage) => void,
): void {
  const { c, w, h } = s;
  backdrop(s, `toy/${name}`, 0, 0, name === "gulp-tall" ? [400, 680] : [640, 400]);
  c.save();
  c.translate(w / 2, h / 2);
  c.scale(k, k);
  draw({ ...s, w: w / k, h: h / k, u: 1 });
  c.restore();
}

/** `x`, moved in so that a label of `words` stays whole on a board `w` wide. */
function held({ c }: Stage, words: string, px: number, x: number, w: number): number {
  c.font = `800 ${px}px "Baloo 2", sans-serif`;
  const half = c.measureText(words).width / 2 + px * 0.55 + 4;
  return clamp(x, half - w / 2, w / 2 - half);
}

/** A sum, or a leader's name and count, on a light label; `marked` is the one that matters now. */
function label(b: Stage, words: string, x: number, y: number, px: number, marked: boolean) {
  tag(b, words, x, y, px, marked ? YELLOW : "#f5f6ff", INK, INK);
}

function turned({ c }: Stage, x: number, y: number, angle: number, draw: () => void) {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  draw();
  c.restore();
}

type Mine = {
  fish: readonly GulpFish[];
  size: number;
  score: number;
  dizzy: boolean;
  /** The row chosen with the keyboard, or -1. */
  row: number;
};

/** One child's sea: the six fish, the child's own creature going to eat one, and how far it has grown. */
export function gulpScene() {
  const sparkle = toySparks();
  // In board units, as everything the scene keeps is.
  let me: { x: number; y: number; left: boolean } | undefined;
  let going: { fish: GulpFish; t: number; ok?: boolean; onLand?: () => void } | null = null;
  let puff: { x: number; lane: number; words: string; age: number } | null = null;
  let bite = 0;
  let words = "";
  let grew = 0;

  /** The child's creature has reached the fish: it is eaten, or it puffs up. */
  function land(b: Stage, x: number, y: number) {
    const g = going;
    going = null;
    if (!g?.onLand) return;
    if (g.ok) {
      bite = 0.3;
      sparkle.burst(x, y, 9, 1);
      // The sum floats up 60 units: started any higher than this it would cross the goal and its dots.
      if (words)
        sparkle.say(clamp(x, 60 - b.w / 2, b.w / 2 - 60), Math.max(y - 30, 120 - b.h / 2), words);
    } else {
      puff = { x: x / b.w + 0.5, lane: g.fish.lane, words, age: 0 };
      sparkle.burst(x, y, 6, 1);
    }
    g.onLand();
  }

  function draw(s: Stage, mine: Mine, ms: number) {
    const { tall, k, hh, row } = sight(s.w, s.h);
    const moving = !stillPlease();
    onPool(s, tall ? "gulp-tall" : "gulp-back", k, (b) => {
      const { w, t, dt } = b;
      drift(b);
      const at = (f: GulpFish) => ({
        x: (gulpX(f, ms) - 0.5) * w,
        y: row(f.lane) + (moving ? Math.sin(t * 2 + f.id) * 3 : 0),
      });
      const g = going;
      // The fish being eaten stays until it is reached, though the host already has another in its row.
      const fish =
        g && !mine.fish.some((f) => f.id === g.fish.id)
          ? [...mine.fish.filter((f) => f.lane !== g.fish.lane), g.fish]
          : mine.fish;
      const size = tall ? 0.94 : 0.8;
      for (const f of fish) {
        const p = at(f);
        const frame = moving ? t * 9 + f.id : 0;
        put(b, `fish-${FISH[f.kind]}`, p.x, p.y - 6, 84.8, size, 26, frame, f.dir < 0);
      }

      const home = { x: 0, y: hh - (tall ? 92 : 66) };
      me ??= { ...home, left: false };
      const goal = g ? at(g.fish) : home;
      me.x = near(me.x, goal.x, dt, g ? 13 : 2);
      me.y = near(me.y, goal.y, dt, g ? 13 : 2);
      if (g && Math.abs(goal.x - me.x) > 4) me.left = goal.x < me.x;
      const [name, side, scale, beat] = body(mine.size);
      const next = GULP.sizes[mine.size + 1];
      const from = GULP.sizes[mine.size] as number;
      const grown = next ? (mine.score - from) / (next - from) : 1;
      bite = Math.max(0, bite - dt);
      // A low screen keeps the whale from filling it.
      const z = Math.min(scale * (1.12 + 0.26 * grown) * (bite > 0 ? 1.18 : 1), (hh * 1.2) / side);
      const { x, y, left } = me;
      if (mine.size > grew) sparkle.burst(x, y, 18, 1);
      grew = mine.size;
      turned(b, x, y, mine.dizzy && moving ? Math.sin(t * 8) * 0.25 : 0, () =>
        put(b, name, 0, 0, side, z, 16 + 10 * mine.size, moving ? t * beat * (g ? 2 : 1) : 0, left),
      );
      if (mine.dizzy)
        for (let i = 0; i < 3; i++) {
          const a = (moving ? t * 5 : 0) + i * 2.1;
          text(b, "★", x + Math.cos(a) * 34, y - 38 + Math.sin(a) * 6, 19, YELLOW);
        }
      // Over every creature, so that no sum is hidden behind a grown one.
      const px = tall ? 21 : 18;
      for (const f of fish) {
        const p = at(f);
        const inside = Math.abs(gulpX(f, ms) - 0.5) < 0.56;
        const lx = inside ? held(b, f.text, px, p.x, w) : p.x;
        label(b, f.text, lx, p.y + 24, px, g?.fish.id === f.id || mine.row === f.lane);
      }
      if (g) {
        g.t += dt;
        const there = Math.hypot(goal.x - x, goal.y - y) < 28 || g.t > 0.7;
        if (there && g.onLand) land(b, goal.x, goal.y);
        // No word from the host: the child may tap again.
        else if (g.t > 3) going = null;
      }
      // Over the child's creature and its dizzy stars, which gather just where the answer stands.
      if (puff) {
        puff.age += dt;
        const px = clamp((puff.x - 0.5) * w, 70 - w / 2, w / 2 - 70);
        const py = row(puff.lane);
        const full = moving ? Math.min(1, puff.age * 6) : 1;
        put(b, "puffer", px, py, 84, 0.75 + 0.6 * full, 26, moving ? t * 6 : 0);
        label(b, puff.words, held(b, puff.words, 20, px, w), py + 56, 20, true);
        if (puff.age > 2) puff = null;
      }
      bar(b, mine);
      sparkle.draw(b);
    });
  }

  /** From little fish to whale along the bottom. */
  function bar(b: Stage, { size, score }: Mine) {
    const { c, w, h } = b;
    const wide = Math.min(w * 0.75, 380);
    const y = h / 2 - 24;
    const whale = GULP.sizes[GULP.sizes.length - 1] as number;
    const round = (x: number, top: number, long: number, tall: number, fill: string) => {
      c.beginPath();
      c.roundRect(x, top, long, tall, tall / 2);
      c.fillStyle = fill;
      c.fill();
    };
    round(-wide / 2, y - 6, wide, 12, INK);
    round(2 - wide / 2, y - 4, Math.max(8, (wide - 4) * Math.min(1, score / whale)), 8, "#2fd9a3");
    for (const [i, n] of GULP.sizes.entries()) {
      const x = (wide * n) / whale - wide / 2;
      c.beginPath();
      c.arc(x, y, 17, 0, Math.PI * 2);
      c.fillStyle = size >= i ? "#fff" : "#c9d3e8";
      c.fill();
      c.lineWidth = 2.4;
      c.strokeStyle = size >= i ? "#2fd9a3" : INK;
      c.stroke();
      c.globalAlpha = size >= i ? 1 : 0.5;
      const [name, , , , small] = body(i);
      sprite(b, `toy/${name}`, x, y, small);
      c.globalAlpha = 1;
    }
  }

  return {
    draw,
    busy: () => !!going,
    aim(fish: GulpFish) {
      going = { fish, t: 0 };
    },
    /**
     * The host's verdict on the fish aimed at; `onLand` is called when the child's creature gets there. An eaten fish
     * with no `sum` floats none, which leaves the water clear for big words.
     */
    answer(id: number, ok: boolean, sum: string, onLand: () => void) {
      if (going?.fish.id !== id) return onLand();
      going.ok = ok;
      going.onLand = onLand;
      words = sum;
    },
  };
}

export type Swimmer = { id: string; name: string; score: number };

/** The class screen's sea: everyone at their own size, the three who have eaten most by name. */
export function gulpCrowd() {
  const grew = new Map<string, { size: number; pop: number }>();
  return (s: Stage, swimmers: readonly Swimmer[]) => {
    const moving = !stillPlease();
    onPool(s, "gulp-back", Math.min(s.w / 640, s.h / 360), (b) => {
      const { w, h, t, dt } = b;
      drift(b);
      const list = [...swimmers.entries()].sort((a, z) => a[1].score - z[1].score);
      const top = new Set(list.slice(-3).map(([, f]) => f.id));
      const names: [string, number, number][] = [];
      for (const [i, f] of list) {
        const size = sizeOf(f.score);
        const known = grew.get(f.id) ?? { size, pop: 0 };
        grew.set(f.id, known);
        if (size > known.size && moving) known.pop = 1;
        known.size = size;
        known.pop = Math.max(0, known.pop - dt);
        // Each swims to and fro across the water from a place of its own.
        const along = (i * 0.371 + (moving ? t * (0.035 + (i % 4) * 0.008) : 0)) % 2;
        const x = ((along < 1 ? along : 2 - along) - 0.5) * w;
        const y = h * (0.67 * ((i * 0.618) % 1) - 0.33);
        const [name, side, scale, beat] = body(size);
        const z = scale * 0.62 * (1 + 0.4 * known.pop);
        const picture = size ? name : `fish-${FISH[i % FISH.length]}`;
        const frame = moving ? t * beat + i : 0;
        put(b, picture, x, y, side, z, 10 + 14 * size, frame, along >= 1);
        if (top.has(f.id) && f.score) names.push([`${f.name} ${f.score}`, x, y - side * z * 0.36]);
      }
      // Two leaders can meet: the lower label is moved down until none covers another.
      let free = 16 - h / 2;
      for (const [words, x, y] of names.sort((a, z) => a[2] - z[2])) {
        const at = Math.max(y, free);
        free = at + 25;
        label(b, words, held(b, words, 13, x, w), at, 13, true);
      }
    });
  };
}
