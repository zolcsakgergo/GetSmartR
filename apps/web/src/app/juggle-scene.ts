import { word } from "./i18n.ts";
import {
  bubbles,
  INK,
  near,
  pictureReady,
  pill,
  type Stage,
  sparks,
  sprite,
  stillPlease,
  water,
} from "./sea/stage.ts";

/** Beach ball colours, by a ball's number. */
const COLOURS = ["#ff7a5c", "#ffc933", "#2fd9a3", "#b994ff", "#ff8fcf", "#4fd2e8"];
const LANES = 6;
const TAU = Math.PI * 2;

export type Ball = {
  id: number;
  lane: number;
  /** 1 at the top, 0 where it lands. */
  h: number;
  text: string;
  solution?: number;
};

export type Juggler = {
  id: string;
  name: string;
  balls: number;
  score: number;
  throws: number;
};

/** A canvas of its own, drawn once and copied each frame: what keeps a slow phone at its frame rate. */
function sprites() {
  const kept = new Map<string, HTMLCanvasElement>();
  let size = "";
  return (
    s: Stage,
    key: string,
    w: number,
    h: number,
    needs: string | null,
    paint: (to: Stage) => void,
  ): HTMLCanvasElement => {
    const dpr = s.c.getTransform().a;
    const now = `${s.w}×${s.h}×${dpr}`;
    if (now !== size) kept.clear();
    size = now;
    let canvas = kept.get(key);
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvas.width = Math.ceil(w * dpr);
      canvas.height = Math.ceil(h * dpr);
      const c = canvas.getContext("2d") as CanvasRenderingContext2D;
      c.scale(dpr, dpr);
      paint({ ...s, c });
      if (!needs || pictureReady(needs)) kept.set(key, canvas);
    }
    return canvas;
  };
}

function beachBall({ c }: Stage, colour: string, r: number): void {
  c.translate(r + 2, r + 2);
  c.beginPath();
  c.arc(0, 0, r, 0, TAU);
  c.fillStyle = colour;
  c.fill();
  c.fillStyle = "#ffffff70";
  for (let i = 0; i < 3; i++) {
    c.beginPath();
    c.moveTo(0, 0);
    c.arc(0, 0, r, (i * TAU) / 3, (i * TAU) / 3 + 1.05);
    c.fill();
  }
  c.beginPath();
  c.arc(0, 0, r, 0, TAU);
  c.lineWidth = 2.5;
  c.strokeStyle = INK;
  c.stroke();
}

/** A ball's sum on a light label. */
function label(
  { c }: Stage,
  words: string,
  w: number,
  px: number,
  fill: string,
  lowest: boolean,
): void {
  c.beginPath();
  c.roundRect(2, 2, w - 4, px * 1.6, px * 0.8);
  c.fillStyle = fill;
  c.fill();
  c.lineWidth = lowest ? 3 : 2;
  c.strokeStyle = lowest ? "#3f3df5" : INK;
  c.stroke();
  c.font = `800 ${px}px "Baloo 2", sans-serif`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = INK;
  c.fillText(words, w / 2, 2 + px * 0.86);
}

/** The octopus, its arms, the sinking balls, the ink and the crab. It keeps where each ball is drawn between frames. */
export function juggleScene() {
  const keep = sprites();
  const sparkle = sparks();
  const heights = new Map<number, number>();
  const arms = Array<number>(LANES).fill(0);
  let crabs: { lane: number; colour: string; t: number }[] = [];
  let joy = 0;
  let drawn = false;
  let at = { w: 1, tip: 1, u: 1 };
  const laneX = (lane: number, w: number) => ((lane + 0.5) / LANES) * w;

  function draw(
    s: Stage,
    balls: readonly Ball[],
    /** Milliseconds of ink still to wait. */
    ink: number,
    /** Classmates' chips take the top of the water. */
    crowded: boolean,
  ): void {
    const { c, w, h, u, t, dt } = s;
    const still = stillPlease();
    const cx = w / 2;
    const os = Math.min(196 * u, h * 0.56);
    const oy = h - os * 0.36;
    const tip = h - os * 0.9;
    const r = Math.min(w / 12.6, 34 * u, 46);
    // A narrow screen's ball count sits at the top too, so the balls stay under it.
    const top = (crowded || w < 560 ? 30 : 8) * Math.max(1, u * 0.9) + r + 4;
    at = { w, tip, u };
    water(s, 0.9);
    bubbles(s);
    joy = Math.max(0, joy - dt);
    for (let i = 0; i < LANES; i++) arms[i] = Math.max(0, (arms[i] as number) - dt * 2.6);

    for (const lane of [0, 5, 1, 4, 2, 3]) {
      // The arm picture's shoulder and tip, turned to reach this lane: painted once, then only moved.
      const side = lane < 3 ? -1 : 1;
      const ax = cx + side * os * (0.13 + 0.03 * Math.abs(lane - 2.5));
      const ay = h - os * 0.24;
      const flick = arms[lane] as number;
      const frame = still ? 0 : flick > 0.5 ? 2 : flick > 0 ? 1 : 0;
      const dx = Math.abs(laneX(lane, w) - ax);
      const dy = tip + r * 0.9 - ay;
      const len = Math.hypot(dx, dy);
      const size = len / 0.665;
      const turn = Math.atan2(dy, Math.max(dx, 1)) - Math.atan2(-0.33, 0.578);
      const wide = dx + len * 0.32;
      const margin = len * 0.16;
      const low = len * 0.34;
      const up = frame ? len * 1.1 : Math.abs(dy) + len * 0.16;
      const arm = keep(s, `arm${lane}.${frame}`, wide + margin, up + low, "arm", (to) => {
        to.c.translate(side < 0 ? wide : margin, up);
        to.c.scale(side, 1);
        to.c.rotate(turn);
        sprite(to, "arm", (0.5 - 0.136) * size, (0.5 - 0.725) * size, size, frame);
      });
      const sway = still
        ? 0
        : Math.sin(t * 2.4 + lane) * 3 * u - Math.sin(flick * Math.PI) * 26 * u;
      c.drawImage(
        arm,
        Math.round(ax - (side < 0 ? wide : margin)),
        ay - up + sway,
        wide + margin,
        up + low,
      );
    }
    const mood = ink > 0 ? 2 : joy ? 1 : 0;
    const body = keep(s, `octopus${mood}`, os, os, "octopus", (to) =>
      sprite(to, "octopus", os / 2, os / 2, os, mood),
    );
    c.drawImage(
      body,
      Math.round(cx - os / 2),
      oy - os / 2 + (still ? 0 : Math.sin(t * 2.4) * 2 * u),
      os,
      os,
    );

    // Under the balls: the answer a wrong one shows has to stay readable.
    if (ink > 0) {
      const k = still ? 1 : Math.min(1, (ink / 1000) * 1.6);
      const wide = Math.min(w, 440 * u);
      c.fillStyle = "#2a1f55";
      c.globalAlpha = 0.6 * k;
      c.beginPath();
      for (let i = 0; i < 13; i++) {
        const a = i * 0.483;
        const far = (i % 2 ? 0.19 : 0.27) * (1.35 - k * 0.35);
        const x = cx + Math.cos(a) * wide * far * 1.25;
        const y = h * 0.6 + Math.sin(a) * h * far * 0.8;
        const blot = (i % 3 ? 24 : 38) * u;
        c.moveTo(x + blot, y);
        c.arc(x, y, blot, 0, TAU);
      }
      c.moveTo(cx + wide * 0.24, h * 0.6);
      c.ellipse(cx, h * 0.6, wide * 0.24, h * 0.17, 0, 0, TAU);
      c.fill();
      c.globalAlpha = 1;
    }
    const lowest = balls.reduce<Ball | undefined>((a, b) => (!a || b.h < a.h ? b : a), undefined);
    for (const id of heights.keys()) if (!balls.some((b) => b.id === id)) heights.delete(id);
    for (const b of balls) {
      const to = top + (1 - b.h) * (tip - top);
      // A thrown ball flies up; one that is new after the first frame drops in from above.
      const y = near(heights.get(b.id) ?? (drawn ? top - 60 : to), to, dt, b.h > 0.93 ? 6 : 12);
      heights.set(b.id, y);
      const soon = b.h < 0.25;
      const x = laneX(b.lane, w) + (soon && !still ? Math.sin(t * 26) * 1.6 : 0);
      const by = y + (still ? 0 : Math.sin(t * 2 + b.id) * 2);
      const colour = COLOURS[b.id % COLOURS.length] as string;
      const ball = keep(s, `ball${b.id % COLOURS.length}`, 2 * r + 4, 2 * r + 4, null, (to) =>
        beachBall(to, colour, r),
      );
      c.drawImage(ball, x - r - 2, by - r - 2, 2 * r + 4, 2 * r + 4);
      if (soon) {
        c.beginPath();
        c.arc(x, by, r, 0, TAU);
        c.lineWidth = 4.5;
        c.strokeStyle = "#e02b4b";
        c.stroke();
      }
      const shown = b.solution !== undefined;
      const words = shown ? `${b.text} = ${b.solution}` : b.text;
      // A long sum is set smaller, so that neighbouring balls' labels stay apart.
      let px = Math.min(r * 0.6, 21);
      c.font = `800 ${px}px "Baloo 2", sans-serif`;
      const fits = w / LANES - 4;
      const needs = c.measureText(words).width + px * 0.8;
      if (!shown && needs > fits) px = Math.max(10, (px * fits) / needs);
      c.font = `800 ${px}px "Baloo 2", sans-serif`;
      const lw = Math.ceil(c.measureText(words).width + px * 0.8) + 4;
      const lh = Math.ceil(px * 1.6) + 4;
      const fill = shown ? "#ffc933" : "#f5f6ff";
      const isLowest = b === lowest;
      const tag = keep(s, `tag${words}.${px}.${isLowest}`, lw, lh, null, (to) =>
        label(to, words, lw, px, fill, isLowest),
      );
      const ly = shown ? by + r * 1.05 : by;
      c.drawImage(tag, Math.min(Math.max(x - lw / 2, 0), w - lw), ly - lh / 2, lw, lh);
    }
    drawn = balls.length > 0;

    crabs = crabs.filter((k) => {
      k.t += dt;
      return k.t < 3;
    });
    for (const k of crabs) {
      const walk = still ? 0 : Math.max(0, k.t - 0.4);
      const x = laneX(k.lane, w) + (k.lane < 3 ? -1 : 1) * walk * 130 * u;
      const y = h - 18 * u;
      sprite(s, "crab", x, y, 52 * u, still ? 0 : t * 12);
      c.beginPath();
      c.arc(x, y - 28 * u - (still ? 0 : Math.max(0, 0.4 - k.t) * 90 * u), 13 * u, 0, TAU);
      c.fillStyle = k.colour;
      c.fill();
      c.lineWidth = 2;
      c.strokeStyle = INK;
      c.stroke();
    }

    // On a narrow screen the chips already fill the top, and this label would cover the arms.
    const n = balls.length;
    if (n && !(crowded && w < 560)) {
      pill(
        s,
        word(`${n} in the air: +${n} a throw`, `Levegőben: ${n}, dobásonként +${n}`),
        w < 560 ? cx : Math.max(w * 0.13, 100 * u),
        w < 560 ? 16 * u : h - 26 * u,
        13 * u,
      );
    }
    sparkle.draw(s);
  }

  return {
    draw,
    /** A right answer: the arm under the lane flicks the ball up. */
    threw(lane: number, got: number) {
      const x = laneX(lane, at.w);
      arms[lane] = 1;
      joy = 0.7;
      sparkle.say(x, at.tip - 40 * at.u, got ? `+${got}` : word("Saved", "Megmentve"));
      sparkle.burst(x, at.tip - 10 * at.u, 7, at.u);
    },
    took(lane: number, id: number) {
      crabs.push({ lane, colour: COLOURS[id % COLOURS.length] as string, t: 0 });
    },
  };
}

/** The class screen's sea: an octopus for each child, with their balls over it. */
export function juggleCrowd() {
  const up = new Map<string, { throws: number; flick: number }>();

  return function draw(s: Stage, kids: readonly Juggler[]): void {
    const { c, w, h, t, dt } = s;
    const still = stillPlease();
    water(s, 0.93);
    bubbles(s);
    // Forty stand in four rows of ten on a wide screen.
    const cols = Math.max(1, Math.min(kids.length, Math.ceil(Math.sqrt((kids.length * w) / h))));
    const rows = Math.max(1, Math.ceil(kids.length / cols));
    const cw = w / cols;
    const ch = (h * 0.96) / rows;
    const size = Math.min(cw * 0.92, ch * 0.66, 220);
    const best = Math.max(0, ...kids.map((k) => k.score));
    let leader: { words: string; x: number; y: number } | undefined;
    for (const [i, kid] of kids.entries()) {
      const x = ((i % cols) + 0.5) * cw;
      const y = Math.floor(i / cols) * ch + ch * 0.68;
      const seen = up.get(kid.id) ?? { throws: kid.throws, flick: 0 };
      if (kid.throws > seen.throws) seen.flick = 1;
      seen.throws = kid.throws;
      seen.flick = still ? 0 : Math.max(0, seen.flick - dt * 2);
      up.set(kid.id, seen);
      for (let j = 0; j < kid.balls; j++) {
        const a =
          Math.PI * (1.06 + (0.88 * (j + 0.5)) / 6) + (still ? 0 : Math.sin(t * 1.4 + i) * 0.05);
        const bob = still ? 0 : Math.sin(t * 3 + j * 1.7) * 0.08;
        const far = size * (0.45 + bob + 0.16 * seen.flick);
        c.beginPath();
        c.arc(x + Math.cos(a) * far, y + Math.sin(a) * far + size * 0.06, size * 0.085, 0, TAU);
        c.fillStyle = COLOURS[(j + i) % COLOURS.length] as string;
        c.fill();
        c.lineWidth = 1.4;
        c.strokeStyle = INK;
        c.stroke();
      }
      sprite(s, "octo", x, y, size, still ? 0 : t * 5 + i);
      if (best && kid.score === best && !leader)
        leader = { words: `${kid.name} ${kid.score}`, x, y: y + size * 0.42 };
    }
    // Drawn last, over the neighbours.
    if (leader) {
      c.font = '800 14px "Baloo 2", sans-serif';
      const half = c.measureText(leader.words).width / 2 + 10;
      pill(s, leader.words, Math.min(Math.max(leader.x, half), w - half), leader.y, 14, "#3f3df5");
    }
  };
}
