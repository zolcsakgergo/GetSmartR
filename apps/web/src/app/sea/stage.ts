import "./sea.css";

/** What the sea games share: their pictures, the water, and a canvas that draws itself while it is on screen. */

export const stillPlease = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
export const INK = "#17153b";
const TAU = Math.PI * 2;
const pictures = new Map<string, HTMLImageElement>();

/** A picture from `public/sea`, fetched at its first use; `undefined` until it has arrived. */
function picture(name: string): HTMLImageElement | undefined {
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

/** A name on a rounded label. */
export function pill(s: Stage, words: string, x: number, y: number, px: number, bg = INK): void {
  const { c } = s;
  c.font = `800 ${px}px "Baloo 2", sans-serif`;
  const w = c.measureText(words).width + px;
  c.beginPath();
  c.roundRect(x - w / 2, y - px * 0.8, w, px * 1.6, px * 0.8);
  c.fillStyle = bg;
  c.fill();
  text(s, words, x, y + px * 0.06, px, "#fff", "");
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
    canvas.width = w * dpr;
    canvas.height = h * dpr;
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
  c.drawImage(cached.canvas, 0, 0, w, h);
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
export function sparks() {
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
          c.fillStyle = "#ffffff66";
          c.fill();
        }
        c.globalAlpha = 1;
      }
    },
  };
}

/** Keeps a canvas the size it is shown at and draws it every frame, until `stop` or until it leaves the page. */
export function sea(canvas: HTMLCanvasElement, draw: (s: Stage) => void) {
  const c = canvas.getContext("2d") as CanvasRenderingContext2D;
  const s: Stage = { c, w: 1, h: 1, u: 1, t: 0, dt: 0 };
  let last: number | undefined;
  let frame = 0;
  let shown = false;
  const loop = (now: number) => {
    frame = requestAnimationFrame(loop);
    // A screen puts its canvas on the page a moment after making it, so only a canvas that was shown can be gone.
    if (!canvas.isConnected) {
      if (shown) cancelAnimationFrame(frame);
      return;
    }
    shown = true;
    // A frame's time can be earlier than the one read before it, so the step is held at 0 or more.
    s.dt = Math.max(0, Math.min(0.05, (now - (last ?? now)) / 1000));
    last = now;
    s.t += s.dt;
    const box = canvas.getBoundingClientRect();
    const dpr = Math.min(2, devicePixelRatio || 1);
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
