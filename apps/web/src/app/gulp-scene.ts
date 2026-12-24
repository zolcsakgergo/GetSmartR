import { GULP, type GulpFish, gulpX } from "@getsmartr/rooms";
import {
  bubbles,
  INK,
  near,
  pill,
  type Stage,
  sparks,
  sprite,
  stillPlease,
  text,
  water,
} from "./sea/stage.ts";

const FISH = ["orange", "pink", "yellow", "purple", "teal"];
/** How a child looks at each size: the picture, its height and how fast it beats. */
const BODY = [
  ["fish-orange", 66, 9],
  ["turtle", 96, 6],
  ["shark", 142, 7],
  ["whale", 188, 5],
] as const;
const body = (size: number) => BODY[size] as (typeof BODY)[number];
export const sizeOf = (eaten: number) => GULP.sizes.filter((n) => eaten >= n).length - 1;
const clamp = (x: number, a: number, b: number) => Math.min(Math.max(x, a), b);
const YELLOW = "#ffc933";

/** Where a fish is on a canvas: each swims in a row of its own. */
export const spot = (s: Stage, f: GulpFish, ms: number) => ({
  x: gulpX(f, ms) * s.w,
  y: s.h * (0.25 + f.lane * 0.09) + 6 * s.u,
});

/** A sum on a label, held inside the water while its fish is. */
function label(s: Stage, words: string, x: number, y: number, px: number, marked: boolean) {
  const { c, w } = s;
  const held = x > -0.06 * w && x < 1.06 * w ? clamp(x, px * 2.1, w - px * 2.1) : x;
  c.font = `800 ${px}px "Baloo 2", sans-serif`;
  const wide = c.measureText(words).width + px * 1.1;
  c.beginPath();
  c.roundRect(held - wide / 2, y - px * 0.81, wide, px * 1.62, px * 0.81);
  c.fillStyle = marked ? YELLOW : "#f5f6ff";
  c.fill();
  c.lineWidth = 2.5;
  c.strokeStyle = INK;
  c.stroke();
  text(s, words, held, y + px * 0.07, px, INK, "");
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
  const sparkle = sparks();
  let me: { x: number; y: number; left: boolean } | undefined;
  let going: { fish: GulpFish; t: number; ok?: boolean; onLand?: () => void } | null = null;
  let puff: { x: number; lane: number; words: string; age: number } | null = null;
  let bite = 0;
  let words = "";

  /** The child's creature has reached the fish: it is eaten, or it puffs up. */
  function land(s: Stage, x: number, y: number) {
    const g = going;
    going = null;
    if (!g?.onLand) return;
    if (g.ok) {
      bite = 0.3;
      sparkle.burst(x, y, 9, s.u);
      // The sum floats up 60 units: started any higher than this it would cross the goal and its dots.
      if (words)
        sparkle.say(clamp(x, 44 * s.u, s.w - 44 * s.u), Math.max(y - 26 * s.u, 130), words);
    } else {
      puff = { x: x / s.w, lane: g.fish.lane, words, age: 0 };
      sparkle.burst(x, y, 6, s.u);
    }
    g.onLand();
  }

  function draw(s: Stage, mine: Mine, ms: number) {
    const { w, h, u, t, dt } = s;
    const moving = !stillPlease();
    water(s, 0.9);
    bubbles(s);
    const z = Math.min(u, (h * 0.09) / 44);
    const at = (f: GulpFish) => {
      const p = spot(s, f, ms);
      return { x: p.x, y: p.y + (moving ? Math.sin(t * 2 + f.id) * 3 : 0) };
    };
    const g = going;
    // The fish being eaten stays until it is reached, though the host already has another in its row.
    const fish =
      g && !mine.fish.some((f) => f.id === g.fish.id)
        ? [...mine.fish.filter((f) => f.lane !== g.fish.lane), g.fish]
        : mine.fish;
    for (const f of fish) {
      const p = at(f);
      sprite(
        s,
        `fish-${FISH[f.kind]}`,
        p.x,
        p.y - 5 * z,
        64 * z,
        moving ? t * 9 + f.id : 0,
        f.dir < 0,
      );
    }
    for (const f of fish) {
      const p = at(f);
      label(s, f.text, p.x, p.y + 22 * z, 17 * z, g?.fish.id === f.id || mine.row === f.lane);
    }
    if (puff) {
      puff.age += dt;
      const y = h * (0.25 + puff.lane * 0.09) + 6 * u;
      const grown = moving ? Math.min(1, puff.age * 6) : 1;
      sprite(s, "puffer", puff.x * w, y, (70 + 40 * grown) * u, moving ? t * 6 : 0);
    }

    me ??= { x: w / 2, y: h * 0.885, left: false };
    const goal = g ? at(g.fish) : { x: w / 2, y: h * 0.885 };
    me.x = near(me.x, goal.x, dt, g ? 13 : 2);
    me.y = near(me.y, goal.y, dt, g ? 13 : 2);
    if (g && Math.abs(goal.x - me.x) > 4) me.left = goal.x < me.x;
    const [name, high, beat] = body(mine.size);
    const next = GULP.sizes[mine.size + 1];
    const from = GULP.sizes[mine.size] as number;
    const grown = next ? (mine.score - from) / (next - from) : 1;
    bite = Math.max(0, bite - dt);
    const size = (high * (1 + 0.28 * grown) + (bite > 0 ? 16 : 0)) * Math.min(u, h / 400);
    const { x, y, left } = me;
    turned(s, x, y, mine.dizzy && moving ? Math.sin(t * 8) * 0.25 : 0, () =>
      sprite(s, name, 0, 0, size, moving ? t * beat * (g ? 2 : 1) : 0, left),
    );
    if (mine.dizzy)
      for (let i = 0; i < 3; i++) {
        const a = (moving ? t * 5 : 0) + i * 2.1;
        text(
          s,
          "★",
          x + Math.cos(a) * size * 0.36,
          y - size * 0.34 + Math.sin(a) * 6,
          17 * u,
          YELLOW,
        );
      }
    if (g) {
      g.t += dt;
      const there = Math.hypot(goal.x - x, goal.y - y) < 26 * u || g.t > 0.7;
      if (there && g.onLand) land(s, goal.x, goal.y);
      // No word from the host: the child may tap again.
      else if (g.t > 3) going = null;
    }
    // Over the child's creature and its dizzy stars, which gather just where the answer stands.
    if (puff) {
      label(s, puff.words, puff.x * w, h * (0.25 + puff.lane * 0.09) + 56 * u, 18 * u, true);
      if (puff.age > 2) puff = null;
    }
    bar(s, mine);
    sparkle.draw(s);
  }

  /** From little fish to whale along the bottom. */
  function bar(s: Stage, { size, score }: Mine) {
    const { c, w, h } = s;
    const wide = Math.min(w * 0.62, 340);
    const from = w / 2 - wide / 2;
    const y = h - 21;
    const whale = GULP.sizes[GULP.sizes.length - 1] as number;
    const round = (x: number, top: number, long: number, tall: number, fill: string) => {
      c.beginPath();
      c.roundRect(x, top, long, tall, tall / 2);
      c.fillStyle = fill;
      c.fill();
    };
    round(from, y - 5, wide, 10, INK);
    round(from + 2, y - 3, Math.max(6, (wide - 4) * Math.min(1, score / whale)), 6, "#2fd9a3");
    for (const [i, n] of GULP.sizes.entries()) {
      const x = from + (wide * n) / whale;
      c.beginPath();
      c.arc(x, y, i ? 15 : 13, 0, Math.PI * 2);
      c.fillStyle = size >= i ? "#fff" : "#c9d3e8";
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = size >= i ? "#2fd9a3" : INK;
      c.stroke();
      c.globalAlpha = size >= i ? 1 : 0.5;
      sprite(s, body(i)[0], x, y, i ? 27 : 22);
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
    const { w, h, t, dt } = s;
    const u = Math.max(0.5, Math.min(w / 750, h / 400) * 1.1);
    const moving = !stillPlease();
    water(s, 0.88);
    bubbles(s);
    const list = [...swimmers.entries()].sort((a, b) => a[1].score - b[1].score);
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
      const x = (along < 1 ? along : 2 - along) * w;
      const y = h * (0.17 + 0.67 * ((i * 0.618) % 1));
      const [name, high, beat] = body(size);
      const tall = high * 0.72 * u * (1 + 0.4 * known.pop);
      const picture = size ? name : `fish-${FISH[i % FISH.length]}`;
      sprite(s, picture, x, y, tall, moving ? t * beat + i : 0, along >= 1);
      if (top.has(f.id) && f.score) names.push([`${f.name} ${f.score}`, x, y - tall * 0.42]);
    }
    // Two leaders can meet: the lower label is moved down until none covers another.
    let free = 0;
    for (const [words, x, y] of names.sort((a, b) => a[2] - b[2])) {
      const at = Math.max(y, free);
      free = at + 24 * u;
      pill(s, words, clamp(x, 78 * u, w - 78 * u), at, 13 * u, "#3f3df5");
    }
  };
}
