/**
 * What the sea games' Toy lagoon looks share: a sunlit seabed seen from above, shadows that set each creature on it,
 * labels that cast one too, and light drifting over the water. Places are in board units, 40 to a unit of the
 * renders, with 0, 0 in the middle of the screen; the still picture behind is 640 by 400 of them. Pictures are in
 * `public/sea/toy`, one strip a creature.
 */
import { backdrop, pill, type Stage, sparks, sprite, stillPlease, text } from "./stage.ts";

const TAU = Math.PI * 2;

export const toySparks = () => sparks("#fff3cf");

/**
 * Lays the still picture `name`, shaken by up to `shake` pixels, and runs `draw` on a stage measured in board units:
 * `w` and `h` are what shows of the board. `most` is the widest a unit may be, as `backdrop` takes it.
 */
export function onBoard(
  s: Stage,
  name: string,
  shake: number,
  draw: (b: Stage) => void,
  most?: number,
): void {
  const { c, w, h, t } = s;
  const dpr = c.getTransform().a;
  const dx = Math.round(Math.sin(t * 70) * shake * dpr);
  const dy = Math.round(Math.cos(t * 57) * shake * dpr);
  const k = backdrop(s, `toy/${name}`, dx, dy, undefined, most);
  c.save();
  c.translate(w / 2 + dx / dpr, h / 2 + dy / dpr);
  c.scale(k, k);
  draw({ ...s, w: w / k, h: h / k, u: 1 });
  c.restore();
}

const dabs = new Map<string, HTMLCanvasElement>();
/** A soft round patch, painted once a colour: a shadow or a light on the water. */
export function patch(
  { c }: Stage,
  x: number,
  y: number,
  rx: number,
  ry: number,
  colour: string,
  alpha: number,
): void {
  let dab = dabs.get(colour);
  if (!dab) {
    dab = document.createElement("canvas");
    dab.width = dab.height = 64;
    const d = dab.getContext("2d") as CanvasRenderingContext2D;
    const g = d.createRadialGradient(32, 32, 0, 32, 32, 32);
    for (const [at, a] of [
      [0, "ff"],
      [0.3, "b0"],
      [0.6, "40"],
      [1, "00"],
    ] as const)
      g.addColorStop(at, colour + a);
    d.fillStyle = g;
    d.fillRect(0, 0, 64, 64);
    dabs.set(colour, dab);
  }
  c.globalAlpha = alpha;
  c.drawImage(dab, x - rx, y - ry, rx * 2, ry * 2);
  c.globalAlpha = 1;
}

/** A creature and its shadow. `scale` is its size beside its render's; `up` is how far it floats over the sand. */
export function put(
  s: Stage,
  name: string,
  x: number,
  y: number,
  side: number,
  scale: number,
  up: number,
  frame = 0,
  flip = false,
): void {
  patch(s, x + up / 2, y + 13 * scale + up, 34 * scale, 13 * scale, "#0d3a63", 0.42);
  sprite(s, `toy/${name}`, x, y, side * scale, frame, flip);
}

/** A label and the shadow it casts. */
export function tag(
  s: Stage,
  words: string,
  x: number,
  y: number,
  px: number,
  bg: string,
  edge = "#ffffffcc",
  color = "#fff",
): void {
  pill(s, words, x, y + 2.5, px, "#0d3a6355", "#0000", "", 1.1);
  pill(s, words, x, y, px, bg, color, edge, 1.1);
}

/** Patches of light and the shadows of far fish, moving over the seabed. None with reduced motion. */
export function drift(s: Stage): void {
  if (stillPlease()) return;
  const { c, w, h, t } = s;
  for (let i = 0; i < 7; i++) {
    const k = (t * 0.02 + i * 0.29) % 1;
    const x = w * (((i * 0.37 + k * 0.4) % 1) - 0.5);
    const y = h * (((i * 0.61) % 1) - 0.5);
    patch(s, x, y, 70 + 14 * Math.sin(t + i), 26, "#ffffff", 0.15 * Math.sin(k * Math.PI));
  }
  c.fillStyle = "#0d3a6322";
  for (let i = 0; i < 3; i++) {
    const k = ((t * 0.035 + i * 0.37) % 1.2) - 0.1;
    const d = i % 2 ? -1 : 1;
    const x = d * (k - 0.5) * w;
    const y = (h / 2) * (-0.55 + i * 0.5) + Math.sin(t * 0.7 + i) * 12;
    const tail = 3 * Math.sin(t * 7);
    c.beginPath();
    c.ellipse(x, y, 13, 6, 0, 0, TAU);
    c.moveTo(x - d * 11, y);
    c.lineTo(x - d * 21, y - 6 + tail);
    c.lineTo(x - d * 21, y + 6 + tail);
    c.fill();
  }
}

/** The sleeper's letters, rising from it; three still ones with reduced motion. */
export function snore(s: Stage, x: number, y: number): void {
  const { c, t } = s;
  for (let i = 0; i < 3; i++) {
    const k = stillPlease() ? (i + 1) / 4 : (t * 0.34 + i / 3) % 1;
    c.globalAlpha = Math.sin(k * Math.PI);
    text(s, "Z", x + k * 34, y - k * 52, 15 + k * 17);
    c.globalAlpha = 1;
  }
}
