import { word } from "./i18n.ts";
import { INK, near, pictureReady, pill, type Stage, sprite, stillPlease } from "./sea/stage.ts";
import { drift, onBoard, patch, toySparks } from "./sea/toy.ts";

/** Beach ball colours, by a ball's number. */
const COLOURS = ["#ff7a5c", "#ffc933", "#2fd9a3", "#b994ff", "#ff8fcf", "#4fd2e8"];
const LANES = 6;
const TAU = Math.PI * 2;
/** Where the octopus sits, in board units: on the shell painted into the still picture. */
const SEAT = 112;
/** How long the arm picture is from shoulder to tip as it is drawn, in board units. */
const ARM = 78.6;
/** Room round the resting arms' ends for their thickness. */
const ROOM = 56;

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
  return (s: Stage, key: string, w: number, h: number, paint: (to: Stage) => void) => {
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
      kept.set(key, canvas);
    }
    return canvas;
  };
}

/** An arm from its shoulder at 0, 0 to a tip at dx, dy. */
function arm(s: Stage, dx: number, dy: number, curl: number): void {
  const { c } = s;
  const len = Math.hypot(dx, dy) / ARM;
  c.save();
  c.rotate(Math.atan2(dy, dx));
  c.scale(len, Math.max(1.05, Math.min(1.5, len)));
  c.rotate(0.5188);
  sprite(s, "toy/arm", 43, -26.5, 118, curl);
  c.restore();
}

/** A ball's colour and white wedges, which turn with it. */
function stripes({ c }: Stage, colour: string, r: number): void {
  c.beginPath();
  c.arc(r, r, r, 0, TAU);
  c.fillStyle = colour;
  c.fill();
  c.fillStyle = "#ffffffb0";
  for (let i = 0; i < 3; i++) {
    c.beginPath();
    c.moveTo(r, r);
    c.arc(r, r, r, (i * TAU) / 3, (i * TAU) / 3 + 1.05);
    c.fill();
  }
}

/** The light and shade that make a disc a ball; the sun stays put while the ball turns under it. */
function shine({ c }: Stage, r: number): void {
  const g = c.createRadialGradient(r * 0.7, r * 0.6, r * 0.06, r, r, r);
  g.addColorStop(0, "#ffffffb0");
  g.addColorStop(0.3, "#ffffff20");
  g.addColorStop(0.65, "#17153b10");
  g.addColorStop(1, "#17153b80");
  c.fillStyle = g;
  c.beginPath();
  c.arc(r, r, r, 0, TAU);
  c.fill();
}

/** A ball's sum on a light label with its shadow. */
function label(
  { c }: Stage,
  words: string,
  w: number,
  px: number,
  fill: string,
  lowest: boolean,
): void {
  const h = px * 1.6;
  c.beginPath();
  c.roundRect(2, 4.5, w - 4, h, h / 2);
  c.fillStyle = "#0d3a6355";
  c.fill();
  c.beginPath();
  c.roundRect(2, 2, w - 4, h, h / 2);
  c.fillStyle = fill;
  c.fill();
  c.lineWidth = lowest ? px * 0.18 : px * 0.1;
  c.strokeStyle = lowest ? "#3f3df5" : INK;
  c.stroke();
  c.font = `800 ${px}px "Baloo 2", sans-serif`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.fillStyle = INK;
  c.fillText(words, w / 2, 2 + px * 0.86);
}

/** The octopus on its shell, its arms, the sinking balls, the ink and the crab. It keeps where each ball is drawn between frames. */
export function juggleScene() {
  const keep = sprites();
  const sparkle = toySparks();
  const heights = new Map<number, number>();
  const arms = Array<number>(LANES).fill(0);
  /** Where the ball each lane last threw was, for its arm to reach. */
  const reach = Array<number>(LANES).fill(0);
  const seen = Array<number>(LANES).fill(0);
  let crabs: { lane: number; colour: string; t: number }[] = [];
  let joy = 0;
  let drawn = false;
  let at = { spacing: 66, tip: 62 };
  const laneX = (lane: number) => (lane - (LANES - 1) / 2) * at.spacing;

  function draw(
    s: Stage,
    balls: readonly Ball[],
    /** Milliseconds of ink still to wait. */
    ink: number,
    /** Classmates' chips take the top of the water. */
    crowded: boolean,
  ): void {
    onBoard(s, "juggle-back", 0, (b) => {
      const { c, w, h, t, dt } = b;
      const still = stillPlease();
      /** Screen pixels a board unit spans: a small screen needs its balls and words bigger than the board's. */
      const k = s.w / w;
      const spacing = Math.min(w / 6.2, Math.max(66, 58 / k));
      const r = Math.min(spacing * 0.47, Math.max(31, 28 / k));
      // A board wider than its picture shows less of it, so the octopus sits a little higher.
      const oy = Math.min(SEAT, h / 2 - 62);
      const tip = oy - 50;
      at = { spacing, tip };
      const n = balls.length;
      // On a narrow screen the chips already fill the top, and this label would cover the balls.
      const counted = !!n && !(crowded && s.w < 560);
      const px = Math.max(14, 13 / k);
      const under = (crowded ? 30 / k : 4 / k) + (counted ? px * 1.6 + 8 : 0);
      const top = under - h / 2 + r;

      drift(b);
      joy = Math.max(0, joy - dt);
      for (let i = 0; i < LANES; i++) arms[i] = Math.max(0, (arms[i] as number) - dt * 2.6);
      // The arms rest with their tips under their lanes. Those at rest are painted once, a picture for each side, and
      // then only moved: six turned pictures a frame are too slow for a small phone.
      const low = tip + 26;
      const ay = oy + 24;
      const shoulder = (lane: number) => (lane < 3 ? -1 : 1) * (24 + 10 * Math.abs(lane - 2.5));
      const atRest = (lane: number) => still || !arms[lane];
      const [wide, high] = [2.5 * spacing + 2 * ROOM, ay - low + 2 * ROOM];
      for (const [side, lanes] of [
        [-1, [0, 1, 2]],
        [1, [5, 4, 3]],
      ] as const) {
        const resting = pictureReady("toy/arm") ? lanes.filter(atRest) : [];
        const left = side < 0 ? ROOM - wide : -ROOM;
        const sway = still ? 0 : Math.sin(t * 2.4 + side) * 3;
        const rest = keep(b, `arms${side}.${resting}.${spacing}.${low}`, wide, high, (to) => {
          for (const lane of resting) {
            to.c.save();
            to.c.translate(shoulder(lane) - left, ay - low + ROOM);
            to.c.scale(side, 1);
            arm(to, Math.abs(laneX(lane) - shoulder(lane)), low - ay, 0);
            to.c.restore();
          }
        });
        c.drawImage(rest, left, low - ROOM + sway, wide, high);
        for (const lane of lanes) {
          if (resting.includes(lane)) continue;
          const flick = still ? 0 : (arms[lane] as number);
          // The arm goes out to the ball it throws and comes back.
          const to = Math.sin(Math.PI * (1 - flick)) * (flick ? 1 : 0);
          const dx = Math.abs(laneX(lane) - shoulder(lane));
          const dy = low + ((reach[lane] as number) + r * 0.6 - low) * to - ay;
          // Straight on its way out, so the tip gets to the ball; curled as it flicks and comes back.
          const curl = flick > 0.45 || !flick ? 0 : flick > 0.2 ? 2 : 1;
          c.save();
          c.translate(shoulder(lane), ay);
          c.scale(side, 1);
          arm(b, dx, dy, curl);
          c.restore();
        }
      }
      patch(b, 0, oy + 64, 120, 30, "#4a1030", 0.4);
      const wob = still ? 0 : 0.014 * Math.sin(t * 2.4);
      c.save();
      c.translate(0, oy - (still || !joy ? 0 : Math.abs(Math.sin(joy * 9) * 5)));
      c.scale(1 - wob, 1 + wob);
      sprite(b, "toy/octopus", 0, 0, 178.6, ink > 0 ? 2 : joy ? 1 : 0);
      c.restore();

      // Under the balls: the answer a wrong one shows has to stay readable.
      if (ink > 0) {
        const full = still ? 1 : Math.min(1, (ink / 1000) * 1.6);
        c.fillStyle = "#2a1f55";
        c.globalAlpha = 0.72 * full;
        c.beginPath();
        for (let i = 0; i < 13; i++) {
          const a = i * 0.483;
          const far = (i % 2 ? 0.8 : 1.1) * (1.3 - full * 0.3);
          const x = Math.cos(a) * 110 * far;
          const y = -10 + Math.sin(a) * 66 * far;
          const blot = i % 3 ? 22 : 36;
          c.moveTo(x + blot, y);
          c.arc(x, y, blot, 0, TAU);
        }
        c.moveTo(104, -10);
        c.ellipse(0, -10, 104, 66, 0, 0, TAU);
        c.fill();
        c.globalAlpha = 1;
      }

      const lowest = balls.reduce<Ball | undefined>((a, z) => (!a || z.h < a.h ? z : a), undefined);
      for (const id of heights.keys()) if (!balls.some((x) => x.id === id)) heights.delete(id);
      const glint = keep(b, `shine${r}`, 2 * r, 2 * r, (to) => shine(to, r));
      for (const ball of balls) {
        const to = top + (1 - ball.h) * (tip - top);
        // A thrown ball waits for its arm, then flies up; one that is new after the first frame drops in from above.
        const held = !still && (arms[ball.lane] as number) > 0.4 && heights.has(ball.id);
        const y = held
          ? (heights.get(ball.id) as number)
          : near(heights.get(ball.id) ?? (drawn ? top - 60 : to), to, dt, ball.h > 0.93 ? 6 : 12);
        heights.set(ball.id, y);
        seen[ball.lane] = y;
        const soon = ball.h < 0.25;
        const x = laneX(ball.lane) + (soon && !still ? Math.sin(t * 26) * 1.6 : 0);
        const by = y + (still ? 0 : Math.sin(t * 2 + ball.id) * 2);
        const colour = ball.id % COLOURS.length;
        const skin = keep(b, `ball${colour}.${r}`, 2 * r, 2 * r, (to) =>
          stripes(to, COLOURS[colour] as string, r),
        );
        patch(b, x + r * 0.45, by + r * 0.84, r * 1.1, r * 0.65, "#0d3a63", 0.32);
        c.save();
        c.translate(x, by);
        c.rotate(still ? 0 : t * 0.5 + ball.id);
        c.drawImage(skin, -r, -r, 2 * r, 2 * r);
        c.restore();
        c.drawImage(glint, x - r, by - r, 2 * r, 2 * r);
        if (soon) {
          c.beginPath();
          c.arc(x, by, r + 2, 0, TAU);
          c.lineWidth = r * 0.16;
          c.strokeStyle = "#e02b4b";
          c.stroke();
        }
        const shown = ball.solution !== undefined;
        const words = shown ? `${ball.text} = ${ball.solution}` : ball.text;
        // A long sum is set smaller, so that neighbouring balls' labels stay apart.
        let size = Math.max(ball.text.length > 5 ? 17 : 19, 15 / k);
        c.font = `800 ${size}px "Baloo 2", sans-serif`;
        const fits = spacing - 4;
        const needs = c.measureText(words).width + size * 0.8;
        if (!shown && needs > fits) size = Math.max(10 / k, (size * fits) / needs);
        c.font = `800 ${size}px "Baloo 2", sans-serif`;
        const lw = Math.ceil(c.measureText(words).width + size * 0.8) + 4;
        const lh = Math.ceil(size * 1.6) + 7;
        const isLowest = ball === lowest;
        const tag = keep(b, `tag${words}.${size}.${isLowest}`, lw, lh, (to) =>
          label(to, words, lw, size, shown ? "#ffc933" : "#f5f6ff", isLowest),
        );
        const ly = shown ? by + r * 1.05 : by;
        const lx = Math.min(Math.max(x - lw / 2, -w / 2), w / 2 - lw);
        c.drawImage(tag, lx, ly - size * 0.8 - 2, lw, lh);
      }
      drawn = n > 0;

      crabs = crabs.filter((crab) => {
        crab.t += dt;
        return crab.t < 3;
      });
      const side = Math.max(62, 40 / k);
      for (const crab of crabs) {
        const walk = still ? 0 : Math.max(0, crab.t - 0.4);
        const x = laneX(crab.lane) + (crab.lane < 3 ? -1 : 1) * walk * 130;
        const y = h / 2 - side * 0.39;
        patch(b, x + 2, y + side * 0.24, side * 0.36, side * 0.13, "#0d3a63", 0.42);
        sprite(b, "toy/crab", x, y, side, still ? 0 : t * 12);
        const q = side * 0.23;
        const cy = y - side * 0.48 - (still ? 0 : Math.max(0, 0.4 - crab.t) * 90);
        const skin = keep(b, `ball.crab${crab.colour}.${q}`, 2 * q, 2 * q, (to) => {
          stripes(to, crab.colour, q);
          shine(to, q);
        });
        c.drawImage(skin, x - q, cy - q, 2 * q, 2 * q);
      }

      if (counted) {
        const words = word(`${n} in the air: +${n} a throw`, `Levegőben: ${n}, dobásonként +${n}`);
        const y = (crowded ? 30 / k : 4 / k) - h / 2 + px * 0.8 + 2;
        pill(b, words, 0, y + 2.5, px, "#0d3a6355", "#0000");
        pill(b, words, 0, y, px, "#ffc933", INK, INK);
      }
      sparkle.draw({ ...b, u: Math.max(1, 0.8 / k) });
    });
  }

  return {
    draw,
    /** A right answer: the arm under the lane goes out to the ball and flicks it up. */
    threw(lane: number, got: number) {
      const x = laneX(lane);
      arms[lane] = 1;
      reach[lane] = seen[lane] as number;
      joy = 0.7;
      sparkle.say(x, at.tip - 40, got ? `+${got}` : word("Saved", "Megmentve"));
      sparkle.burst(x, at.tip - 10, 7, 1);
    },
    took(lane: number, id: number) {
      crabs.push({ lane, colour: COLOURS[id % COLOURS.length] as string, t: 0 });
    },
  };
}

/** The class screen's sea: an octopus for each child, with their balls over it. */
export function juggleCrowd() {
  const keep = sprites();
  const up = new Map<string, { throws: number; flick: number }>();

  return function draw(s: Stage, kids: readonly Juggler[]): void {
    onBoard(s, "class-back", 0, (b) => {
      const { c, w, h, t, dt } = b;
      const still = stillPlease();
      const k = s.w / w;
      drift(b);
      // The still picture keeps its corals along the edges, the most of them at the top.
      const wide = w * 0.9;
      const tall = h * 0.86;
      const head = h * 0.11 - h / 2;
      // Forty stand in four rows of ten on a wide screen.
      const across = w > h ? 2.5 : wide / tall;
      const cols = Math.max(1, Math.min(kids.length, Math.ceil(Math.sqrt(kids.length * across))));
      const rows = Math.max(1, Math.ceil(kids.length / cols));
      const cw = wide / cols;
      const ch = tall / rows;
      const size = Math.min(cw * 0.92, ch * 0.66, 220 / k);
      const r = size * 0.095;
      const best = Math.max(0, ...kids.map((kid) => kid.score));
      let leader: { words: string; x: number; y: number } | undefined;
      for (const [i, kid] of kids.entries()) {
        const x = ((i % cols) + 0.5) * cw - wide / 2;
        const y = head + Math.floor(i / cols) * ch + ch * 0.66;
        const was = up.get(kid.id) ?? { throws: kid.throws, flick: 0 };
        if (kid.throws > was.throws) was.flick = 1;
        was.throws = kid.throws;
        was.flick = still ? 0 : Math.max(0, was.flick - dt * 2);
        up.set(kid.id, was);
        patch(b, x + size * 0.05, y + size * 0.3, size * 0.4, size * 0.13, "#0d3a63", 0.42);
        sprite(b, "toy/octo", x, y, size, still ? 0 : t * 5 + i);
        for (let j = 0; j < kid.balls; j++) {
          const a =
            Math.PI * (1.06 + (0.88 * (j + 0.5)) / 6) + (still ? 0 : Math.sin(t * 1.4 + i) * 0.05);
          const bob = still ? 0 : Math.sin(t * 3 + j * 1.7) * 0.08;
          const far = size * (0.47 + bob + 0.16 * was.flick);
          const colour = (j + i) % COLOURS.length;
          const skin = keep(b, `ball${colour}`, 2 * r, 2 * r, (to) => {
            stripes(to, COLOURS[colour] as string, r);
            shine(to, r);
          });
          const bx = x + Math.cos(a) * far;
          c.drawImage(skin, bx - r, y + Math.sin(a) * far + size * 0.06 - r, 2 * r, 2 * r);
        }
        if (best && kid.score === best && !leader)
          leader = { words: `${kid.name} ${kid.score}`, x, y: y + size * 0.42 };
      }
      // Drawn last, over the neighbours.
      if (leader) {
        const px = 14 / k;
        c.font = `800 ${px}px "Baloo 2", sans-serif`;
        const half = c.measureText(leader.words).width / 2 + px * 0.7;
        const x = Math.min(Math.max(leader.x, half - w / 2), w / 2 - half);
        pill(b, leader.words, x, leader.y + 2.5, px, "#0d3a6355", "#0000");
        pill(b, leader.words, x, leader.y, px, "#ffc933", INK, INK);
      }
    });
  };
}
