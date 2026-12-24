import { word } from "./i18n.ts";
import { bubbles, INK, pill, type Stage, sparks, sprite, stillPlease, water } from "./sea/stage.ts";

/** Who moves into three corals of each kind: its picture, height and frames a second. */
const LIVE = [
  ["fish-orange", 58, 9],
  ["seahorse", 66, 6],
  ["turtle", 74, 7],
  ["octo", 64, 5],
] as const;
/** The class screen's reef is this many patches wide, and as many rows as 40 need. */
const PATCHES = 8;

/** What a spot holds, as the room's driver numbers it: 0 empty, 1 to 4 a coral, 5 to 8 a coral with its creature. */
export const coralAt = (cell: number) => (cell ? (cell - 1) % 4 : -1);
export const lives = (cell: number) => cell > 4;

/** A unit of the child's reef: the bed must fit a water as low as a small phone's. */
const unit = ({ u, h }: Stage) => Math.min(u, h / 385);

/** Where spot `i` of the child's bed is; rows further back are smaller. */
export function spot(s: Stage, i: number): { x: number; y: number; k: number } {
  const row = Math.floor(i / 4);
  const k = 0.86 + 0.07 * row;
  const span = Math.min(s.w, 620 * unit(s));
  const lean = s.w > 560 ? (row - 1) * 0.12 : 0;
  return {
    x: s.w / 2 + ((i % 4) - 1.5 + lean) * span * 0.245 * k,
    y: s.h * (0.5 + row * 0.195),
    k,
  };
}

/** A sprite turned a little, for a coral that sways or tumbles. */
function turned(s: Stage, name: string, x: number, y: number, h: number, angle: number): void {
  s.c.save();
  s.c.translate(x, y);
  s.c.rotate(angle);
  sprite(s, name, 0, 0, h);
  s.c.restore();
}

/** Seconds a whale takes to swim past. */
const WHALE = 5;
function whaleSwims(s: Stage, age: number, y: number, size: number): void {
  if (age >= WHALE) return;
  const k = stillPlease() ? 0.5 : age / WHALE;
  sprite(s, "whale", s.w * (-0.3 + 1.6 * k), y, size, stillPlease() ? 0 : s.t * 5);
}

/** One child's bed. It keeps what is still in the air between frames. */
export function reefScene() {
  const sparkle = sparks();
  /** Seconds since each thing happened; these only run while the scene is drawn. */
  let grown: { spot: number; age: number } | undefined;
  let flying: { from: number[]; to: number; kind: number; age: number } | undefined;
  let gone: { kind: number; age: number } | undefined;
  let whale = WHALE;
  let burst: number | undefined;

  function draw(s: Stage, cells: readonly number[], holding: boolean, pad: number): void {
    const { c, w, h, dt, t } = s;
    const u = unit(s);
    const moving = !stillPlease();
    water(s, 0.36);
    bubbles(s);
    whale += dt;
    // Low enough to pass under the line that announces it, behind the corals.
    whaleSwims(s, whale, h * 0.47, 190 * u);
    if (grown) grown.age += dt;
    if (burst !== undefined) {
      const p = spot(s, burst);
      sparkle.burst(p.x, p.y - 20 * u, 10, u);
      burst = undefined;
    }
    for (let i = 0; i < 12; i++) {
      const p = spot(s, i);
      const cell = cells[i] ?? 0;
      const r = 34 * u * p.k;
      c.beginPath();
      if (!cell) {
        c.ellipse(p.x, p.y + 4 * u, r, r * 0.42, 0, 0, Math.PI * 2);
        const glow = moving ? 0.55 + 0.25 * Math.sin(t * 5) : 0.7;
        c.fillStyle = holding ? `rgba(255,201,51,${glow})` : "#b9813f40";
        c.fill();
        c.setLineDash([5, 5]);
        c.lineWidth = holding ? 3 : 1.5;
        c.strokeStyle = holding ? INK : "#8a5a2b88";
        c.stroke();
        c.setLineDash([]);
        continue;
      }
      c.ellipse(p.x, p.y + 5 * u, r * 0.8, r * 0.28, 0, 0, Math.PI * 2);
      c.fillStyle = "#6b3f1a33";
      c.fill();
      const age = moving && grown?.spot === i ? Math.min(1, grown.age * 3.4) : 1;
      const pop = 1 + Math.sin(age * Math.PI) * 0.22;
      const kind = coralAt(cell);
      const size = (lives(cell) ? 84 : 72) * u * p.k * Math.max(0.2, age) * pop;
      turned(
        s,
        `coral-${kind}`,
        p.x,
        p.y - size * 0.34,
        size,
        moving ? Math.sin(t * 1.3 + i) * 0.03 : 0,
      );
      if (!lives(cell)) continue;
      const [name, height, speed] = LIVE[kind] as (typeof LIVE)[number];
      const a = moving ? t * 0.8 + i : 1.2;
      sprite(
        s,
        name,
        p.x + Math.sin(a) * 17 * u,
        p.y - (kind === 3 ? 34 : 46) * u + Math.sin(a * 2) * 4 * u,
        height * u * 0.92,
        moving ? t * speed + i : 0,
        kind !== 3 && Math.cos(a) < 0,
      );
    }
    if (flying) {
      flying.age += dt * 2.4;
      const { from, to, kind, age } = flying;
      const b = spot(s, to);
      for (const i of from) {
        const a = spot(s, i);
        sprite(
          s,
          `coral-${kind}`,
          a.x + (b.x - a.x) * age,
          a.y - 24 * u - Math.sin(age * Math.PI) * 30 * u + (b.y - a.y) * age,
          66 * u * (1 - 0.5 * age),
        );
      }
      if (age >= 1) flying = undefined;
    }
    if (gone) {
      gone.age += dt;
      const { kind, age } = gone;
      turned(s, `coral-${kind}`, w * (0.5 + 0.6 * age), h * (0.9 - 0.5 * age), 60 * u, age * 7);
      if (age >= 1.2) gone = undefined;
    }
    // Which creatures live here now; a passing whale has the top of the water to itself.
    if (whale >= WHALE)
      for (let k = 0; k < 4; k++) {
        const here = cells.some((cell) => lives(cell) && coralAt(cell) === k);
        const x = w / 2 + (k - 1.5) * 42 * u;
        const y = pad + 20 * u;
        c.beginPath();
        c.arc(x, y, 18 * u, 0, Math.PI * 2);
        c.fillStyle = here ? "#fff" : "#ffffff55";
        c.fill();
        c.lineWidth = here ? 2.5 : 1.5;
        c.strokeStyle = here ? "#2fd9a3" : "#ffffffaa";
        c.stroke();
        c.globalAlpha = here ? 1 : 0.4;
        sprite(s, (LIVE[k] as (typeof LIVE)[number])[0], x, y, 30 * u);
        c.globalAlpha = 1;
      }
    sparkle.draw(s);
  }

  return {
    draw,
    planted(at: number) {
      grown = { spot: at, age: 0 };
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
    const { c, w, h, dt, t } = s;
    const moving = !stillPlease();
    water(s, 0.24);
    bubbles(s);
    whale += dt;
    whaleSwims(s, whale, h * 0.16, h * 0.42);
    const best = Math.max(0, ...patches.map((p) => p.score));
    const cw = w / (PATCHES + 0.3);
    const size = Math.min(cw / 3.7, h * 0.062);
    const names: [string, number, number][] = [];
    const rows = Math.ceil(patches.length / PATCHES);
    patches.forEach((o, n) => {
      // A small class sits in the middle of the sand, not in its top corner.
      const row = Math.floor(n / PATCHES);
      // Only a lone row is centred on its own length; a short last row lines up under the others.
      const across = rows > 1 ? PATCHES : patches.length;
      const x0 = w / 2 + ((n % PATCHES) - (across - 1) / 2) * cw;
      const y0 = h * (0.31 + (row + (5 - rows) / 2) * 0.152);
      seen[n] ??= { score: o.score, glow: 0 };
      const was = seen[n];
      if (o.score > was.score) was.glow = 1;
      was.score = o.score;
      was.glow = Math.max(0, was.glow - dt);
      c.beginPath();
      c.ellipse(x0, y0 + size * 0.4, cw * 0.44, size * 0.95, 0, 0, Math.PI * 2);
      c.fillStyle = was.glow ? "#ffc93399" : "#b9813f33";
      c.fill();
      o.cells.forEach((cell, i) => {
        if (!cell) return;
        const x = x0 + ((i % 4) - 1.5) * size * 0.86;
        const y = y0 + (Math.floor(i / 4) - 0.6) * size * 0.42;
        const kind = coralAt(cell);
        if (!lives(cell)) {
          sprite(s, `coral-${kind}`, x, y, size * 0.92);
          return;
        }
        const [name, , speed] = LIVE[kind] as (typeof LIVE)[number];
        const bob = moving ? Math.sin(t * 2 + i) * 2 : 0;
        sprite(s, name, x, y - size * 0.3 + bob, size * 1.25, moving ? t * speed + i : 0);
      });
      // Three names at most: a class that ties would cover its own reef.
      if (best && o.score === best && names.length < 3)
        names.push([`${o.name} ${o.score}`, x0, y0 + size * 1.05]);
    });
    for (const [words, x, y] of names) pill(s, words, Math.min(Math.max(x, 60), w - 60), y, 12);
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
