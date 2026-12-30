import { word } from "../i18n.ts";
import "./sea.css";

/** What the sea games share: their pictures, the water, and a canvas that draws itself while it is on screen. */

export const stillPlease = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const INK = "#17153b";
const TAU = Math.PI * 2;
const pictures = new Map<string, HTMLImageElement>();

/** A picture from `public/sea`, fetched at its first use; `undefined` until it has arrived. */
export function picture(name: string): HTMLImageElement | undefined {
  let im = pictures.get(name);
  if (!im) {
    im = new Image();
    im.src = `/sea/${name}.webp`;
    pictures.set(name, im);
  }
  return im.complete && im.naturalWidth ? im : undefined;
}

/** Whether a picture has arrived, so that a copy made from it is not kept blank. */
export const pictureReady = (name: string): boolean => !!picture(name);

export type Stage = {
  c: CanvasRenderingContext2D;
  w: number;
  h: number;
  /** One unit of drawing on this canvas, in CSS pixels. */
  u: number;
  /** Seconds this canvas has been drawing. */
  t: number;
  /** Seconds since the last frame, never below 0 and never a long jump after a pause. */
  dt: number;
};

/** Eases `from` toward `to`; with reduced motion it is there at once. */
export const near = (from: number, to: number, dt: number, k = 6) =>
  stillPlease() ? to : from + (to - from) * (1 - Math.exp(-dt * k));

/** One frame of a strip of square pictures, `h` high and centred on x, y. */
export function sprite(
  { c }: Stage,
  name: string,
  x: number,
  y: number,
  h: number,
  frame = 0,
  flip = false,
): void {
  const im = picture(name);
  if (!im) return;
  const s = im.naturalHeight;
  const frames = Math.round(im.naturalWidth / s);
  c.save();
  c.translate(x, y);
  if (flip) c.scale(-1, 1);
  c.drawImage(im, (Math.floor(frame) % frames) * s, 0, s, s, -h / 2, -h / 2, h, h);
  c.restore();
}

/**
 * A part cut from a picture's strip and held by one of its points: `rect` is its left edge, width, height and that
 * point. The strips are rendered at 84 pixels to 40 units.
 */
export function part(
  { c }: Stage,
  name: string,
  rect: readonly number[],
  x: number,
  y: number,
  size: number,
): void {
  const im = picture(name);
  if (!im) return;
  const [left, w, h, ax, ay] = rect as [number, number, number, number, number];
  const z = size * (40 / 84);
  c.drawImage(im, left, 0, w, h, x - ax * z, y - ay * z, w * z, h * z);
}

export function text(
  { c }: Stage,
  words: string,
  x: number,
  y: number,
  px: number,
  color = "#fff",
  outline = INK,
): void {
  c.font = `800 ${px}px "Baloo 2", sans-serif`;
  c.textAlign = "center";
  c.textBaseline = "middle";
  if (outline) {
    c.lineWidth = px / 4;
    c.lineJoin = "round";
    c.strokeStyle = outline;
    c.strokeText(words, x, y);
  }
  c.fillStyle = color;
  c.fillText(words, x, y);
}

const labels = new Map<string, HTMLCanvasElement>();
/** More than a class's names and a round's sums; past it the oldest sums are long gone, so all are painted anew. */
const LABELS = 200;

/** Words on a rounded label, painted once and then copied. `edge` outlines it. */
export function pill(
  s: Stage,
  words: string,
  x: number,
  y: number,
  px: number,
  bg = INK,
  color = "#fff",
  edge = "",
  pad = 1,
): void {
  const { c } = s;
  const dpr = c.getTransform().a;
  const font = `800 ${px}px "Baloo 2", sans-serif`;
  const key = [words, px, bg, color, edge, pad, dpr].join("|");
  let im = labels.get(key);
  if (!im) {
    c.font = font;
    const w = c.measureText(words).width + px * pad;
    im = document.createElement("canvas");
    im.width = Math.ceil((w + 4) * dpr);
    im.height = Math.ceil((px * 1.6 + 4) * dpr);
    const b = im.getContext("2d") as CanvasRenderingContext2D;
    b.scale(dpr, dpr);
    b.beginPath();
    b.roundRect(2, 2, w, px * 1.6, px * 0.8);
    b.fillStyle = bg;
    b.fill();
    if (edge) {
      b.lineWidth = 2.5;
      b.strokeStyle = edge;
      b.stroke();
    }
    text({ ...s, c: b }, words, w / 2 + 2, 2 + px * 0.86, px, color, "");
    if (labels.size >= LABELS) labels.clear();
    // Words painted before the font has arrived are not kept.
    if (document.fonts.check(font, words)) labels.set(key, im);
  }
  const [w, h] = [im.width / dpr, im.height / dpr];
  c.drawImage(im, x - w / 2, y - px * 0.8 - 2, w, h);
}

type Water = { canvas: HTMLCanvasElement; key: string };
const waters = new WeakMap<CanvasRenderingContext2D, Water>();

/** The still water and seabed, painted once for a size and then copied. `sand` is where the seabed starts, 0 to 1. */
export function water(s: Stage, sand: number): void {
  const { c, w, h, u } = s;
  const far = picture("far");
  const floor = picture("floor");
  const dpr = c.getTransform().a;
  const key = [w, h, dpr, sand, !!far, !!floor].join();
  let cached = waters.get(c);
  if (cached?.key !== key) {
    const canvas = document.createElement("canvas");
    canvas.width = c.canvas.width;
    canvas.height = c.canvas.height;
    const b = canvas.getContext("2d") as CanvasRenderingContext2D;
    b.scale(dpr, dpr);
    const g = b.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, "#8be9ff");
    g.addColorStop(0.35, "#3cbcf5");
    g.addColorStop(1, "#1a78d6");
    b.fillStyle = g;
    b.fillRect(0, 0, w, h);
    b.fillStyle = "#fff";
    for (const [x, wide, a] of [
      [0.1, 0.1, 0.13],
      [0.36, 0.16, 0.1],
      [0.7, 0.12, 0.13],
    ] as const) {
      b.globalAlpha = a;
      b.beginPath();
      b.moveTo(w * x, 0);
      b.lineTo(w * (x + wide), 0);
      b.lineTo(w * (x + wide * 1.9 - 0.18), h);
      b.lineTo(w * (x - 0.26), h);
      b.fill();
    }
    b.globalAlpha = 1;
    const y = h * sand;
    const wide = Math.max(w, 620 * u);
    const strip = (im: HTMLImageElement, top: number) =>
      b.drawImage(im, (w - wide) / 2, top, wide, (wide * im.naturalHeight) / im.naturalWidth);
    if (far) strip(far, y - wide * 0.165);
    const deep = (wide * 300) / 1600;
    const bed = y + deep * 0.41;
    if (bed < h) {
      const bg = b.createLinearGradient(0, bed, 0, h);
      bg.addColorStop(0, "#f5e4ad");
      bg.addColorStop(1, "#ecc98a");
      b.fillStyle = bg;
      b.fillRect(0, bed, w, h);
    }
    if (floor) strip(floor, y - deep * 0.583);
    cached = { canvas, key };
    waters.set(c, cached);
  }
  lay(c, cached.canvas);
}

/** Dot for dot: nothing is scaled, which is the cheapest way to lay a whole screen. */
function lay(c: CanvasRenderingContext2D, canvas: HTMLCanvasElement, dx = 0, dy = 0): void {
  c.save();
  c.setTransform(1, 0, 0, 1, dx, dy);
  c.drawImage(canvas, 0, 0);
  c.restore();
}

/**
 * A still picture of `wide` by `high` units that covers the canvas, painted once for a size and then copied, `dx`
 * and `dy` canvas dots aside. Returns the CSS pixels a unit spans, so that what moves stands where the picture has its place.
 */
export function backdrop(
  s: Stage,
  name: string,
  dx = 0,
  dy = 0,
  [wide, high]: readonly [number, number] = [640, 400],
): number {
  const { c, w, h } = s;
  const k = Math.max(w / wide, h / high);
  const dpr = c.getTransform().a;
  const key = [name, w, h, dpr].join();
  let cached = waters.get(c);
  if (cached?.key !== key) {
    const im = picture(name);
    if (!im) {
      c.fillStyle = "#ffe0a0";
      c.fillRect(0, 0, w, h);
      return k;
    }
    const canvas = document.createElement("canvas");
    canvas.width = c.canvas.width;
    canvas.height = c.canvas.height;
    const b = canvas.getContext("2d", { alpha: false }) as CanvasRenderingContext2D;
    b.scale(dpr, dpr);
    b.imageSmoothingQuality = "high";
    b.drawImage(im, (w - wide * k) / 2, (h - high * k) / 2, wide * k, high * k);
    cached = { canvas, key };
    waters.set(c, cached);
  }
  lay(c, cached.canvas, dx, dy);
  return k;
}

export function bubbles({ c, w, h, u, t }: Stage): void {
  if (stillPlease()) return;
  c.strokeStyle = "#ffffff99";
  c.lineWidth = 1.4;
  for (let i = 0; i < 9; i++) {
    const k = (t * (0.05 + 0.012 * (i % 4)) + i * 0.37) % 1;
    c.beginPath();
    c.arc(
      w * ((i * 0.213 + 0.07) % 1) + Math.sin(t + i) * 6,
      h * (1.02 - k * 1.05),
      (2 + (i % 4) * 1.7) * u,
      0,
      TAU,
    );
    c.stroke();
  }
}

type Spark = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  /** Words that float up, or the picture thrown; a bubble has neither. */
  words?: string;
  image?: string | undefined;
};

/** Things thrown into the water for a moment: bubbles, pictures or words. */
export function sparks(bubble = "#ffffff66") {
  let live: Spark[] = [];
  return {
    /** With reduced motion only words show, and they hold still. */
    burst(x: number, y: number, n: number, u: number, image?: string) {
      if (stillPlease()) return;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * TAU;
        const v = (40 + Math.random() * 110) * u;
        const vy = Math.sin(a) * v - 40;
        live.push({
          x,
          y,
          vx: Math.cos(a) * v,
          vy,
          age: 0,
          life: 0.5 + Math.random() * 0.6,
          image,
        });
      }
    },
    say(x: number, y: number, words: string) {
      live.push({ x, y, vx: 0, vy: stillPlease() ? 0 : -46, age: 0, life: 1.3, words });
    },
    draw(s: Stage) {
      const { c, u, dt } = s;
      live = live.filter((p) => {
        p.age += dt;
        return p.age < p.life;
      });
      for (const p of live) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.image) p.vy += 260 * dt;
        c.globalAlpha = Math.min(1, (1 - p.age / p.life) * 2);
        if (p.words) text(s, p.words, p.x, p.y, 22 * u, "#ffc933");
        else if (p.image) sprite(s, p.image, p.x, p.y, 15 * u);
        else {
          c.beginPath();
          c.arc(p.x, p.y, 4 * u, 0, TAU);
          c.fillStyle = bubble;
          c.fill();
        }
        c.globalAlpha = 1;
      }
    },
  };
}

/**
 * Keeps a canvas the size it is shown at and draws it every frame, until `stop` or until it leaves the page, when
 * `gone` is told.
 */
export function sea(canvas: HTMLCanvasElement, draw: (s: Stage) => void, gone?: () => void) {
  const c = canvas.getContext("2d") as CanvasRenderingContext2D;
  const s: Stage = { c, w: 1, h: 1, u: 1, t: 0, dt: 0 };
  let last: number | undefined;
  let frame = 0;
  let shown = false;
  /** The share of late frames lately, and the part of the screen's density still drawn. */
  let late = 0;
  let density = 1;
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop);
    // A screen puts its canvas on the page a moment after making it, so only a canvas that was shown can be gone.
    if (!canvas.isConnected) {
      if (shown) {
        cancelAnimationFrame(frame);
        gone?.();
      }
      return;
    }
    shown = true;
    // Under about 30 frames a second for a while, fewer dots are drawn; they are not given back within a game.
    late = late * 0.97 + (now - (last ?? now) > 34 ? 0.03 : 0);
    if (late > 0.6 && density > 0.5) {
      density = Math.max(0.5, density * 0.75);
      late = 0;
    }
    // A frame's time can be earlier than the one read before it, so the step is held at 0 or more.
    s.dt = Math.max(0, Math.min(0.05, (now - (last ?? now)) / 1000));
    last = now;
    s.t += s.dt;
    const box = canvas.getBoundingClientRect();
    const dpr = Math.min(2, devicePixelRatio || 1) * density;
    s.w = Math.max(1, box.width);
    s.h = Math.max(1, box.height);
    s.u = Math.max(0.8, Math.min(2, s.w / 360, s.h / 330));
    const [w, h] = [Math.round(s.w * dpr), Math.round(s.h * dpr)];
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw(s);
  };
  frame = requestAnimationFrame(loop);
  return { stage: s, stop: () => cancelAnimationFrame(frame) };
}

/** The camera of a `backdrop` scene: `k` is a board unit in CSS pixels, `hw` and `hh` the half of the canvas in units. */
export function camera({ w, h }: Stage) {
  const k = Math.max(w / 640, h / 400);
  return { k, hw: w / 2 / k, hh: h / 2 / k };
}

/** How much a board `tall` units high may be enlarged, so that a narrow or a low canvas still shows all of it. */
export const roomy = ({ hw, hh }: ReturnType<typeof camera>, tall: number): number =>
  Math.max(0.5, Math.min(hw / 195, (hh + 60) / tall, 1.64));

/**
 * Lays a game's panel over the whole page with everything beside it out of reach. The answer undoes it, even after the
 * panel has left the page.
 */
export function coverPage(panel: HTMLElement): () => void {
  const page = document.documentElement;
  const hidden: HTMLElement[] = [];
  panel.classList.add("sea-fill");
  page.classList.add("sea-lock");
  for (let el: Element = panel; el !== document.body && el.parentElement; el = el.parentElement)
    // The live region still has to speak.
    for (const other of el.parentElement.children as HTMLCollectionOf<HTMLElement>)
      if (other !== el && other.id !== "status" && !other.inert) {
        other.inert = true;
        hidden.push(other);
      }
  return () => {
    panel.classList.remove("sea-fill");
    page.classList.remove("sea-lock");
    for (const el of hidden) el.inert = false;
  };
}

/** The bar's two buttons: true full screen, and the page taken or given back, which `covered` says. */
export function pageButtons(full: HTMLButtonElement, shrink: HTMLElement, covered: boolean): void {
  full.hidden = !document.fullscreenEnabled;
  full.setAttribute("aria-label", word("Full screen", "Teljes képernyő"));
  // The whole page, not the game: a redraw that moves the game would end a full screen of its own.
  full.onclick = () =>
    void (
      document.fullscreenElement
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen({ navigationUI: "hide" })
    ).catch(() => {});
  shrink.textContent = covered ? "✕" : "⤢";
  shrink.setAttribute(
    "aria-label",
    covered ? word("Back to the page", "Vissza az oldalra") : word("Fill the page", "Teljes oldal"),
  );
}

/**
 * Keeps a table game's page over the whole page, unless the child has asked for the page back or it is locked. Its
 * bar holds the two buttons `pageButtons` takes. One for each game, since it listens for Escape for good.
 */
export function pageHold() {
  let uncover: (() => void) | undefined;
  let shrunk = false;
  const give = () => {
    uncover?.();
    uncover = undefined;
  };
  const take = (panel: HTMLElement) => {
    give();
    // While the teacher is away the board is locked, so the page stays within reach.
    if (!shrunk && !panel.closest("[inert]")) uncover = coverPage(panel);
    const fit = panel.querySelector(".sea-shrink") as HTMLButtonElement;
    pageButtons(panel.querySelector(".sea-full") as HTMLButtonElement, fit, !!uncover);
    fit.onclick = () => {
      shrunk = !!uncover;
      if (shrunk && document.fullscreenElement) void document.exitFullscreen();
      take(panel);
    };
  };
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && uncover)
      document.querySelector<HTMLElement>(".sea-fill .sea-shrink")?.click();
  });
  return {
    take,
    give,
    /** A new game takes the page again. */
    renew: () => {
      shrunk = false;
    },
  };
}
