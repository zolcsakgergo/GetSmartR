/**
 * The race on the toy board: one canvas, the board picture and one sheet an animal, all drawn in Blender. It only
 * draws what it is told; the race, its words and the corner map are zoo.ts's.
 */
import { ANIMALS } from "./zoo-map.ts";
import { along, BOARD_H, BOARD_W, trail } from "./zoo-trail.ts";

export type Runner = { id: string; name: string; kind: number; paces: number };
export type Scene = {
  course: number;
  me: Runner;
  rivals: readonly Runner[];
  /** The child's last race, run beside them. */
  ghost?: Runner | undefined;
  /** How long a change of paces takes; 0 jumps there, as a turned phone or a first view does. */
  ms: number;
  /** Before Go nobody hops. */
  running: boolean;
  /** Unsolved sums: the buggy comes nearer with each, and holds at three. */
  held: number;
  shield?: boolean | undefined;
  double?: boolean | undefined;
  slow?: boolean | undefined;
  owl?: boolean | undefined;
  fireflies?: boolean | undefined;
  crate: boolean;
  /** The pace a run of stepping stones would reach. */
  goal: number;
};
export type Pose = "" | "trip" | "guard" | "swing" | "dash";

/** A sheet is 7 cells to a row: 9 of a hop, 6 of sitting down dizzy and 6 of cheering. */
const CELL_W = 196,
  CELL_H = 219,
  /** The ground point in a cell. */
  FOOT_X = 98,
  FOOT_Y = 158,
  INK = "#17153b",
  SUN = "#ffc933",
  TAU = Math.PI * 2;
/** Fewer pixels for a device that falls behind, never fewer animals. */
const DENSITY = [2, 1.4, 1, 0.75];

type Mover = { from: number; to: number; at: number; ms: number; phase: number };
const images = new Map<string, HTMLImageElement>();
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** A stable scatter for a racer, so those on one stone stand apart. */
const scatter = (n: number) => (Math.abs(Math.sin(n * 127.1 + 11.7)) * 43758.5453) % 1;

export function zooStage(host: HTMLElement) {
  const canvas = host.querySelector("canvas") as HTMLCanvasElement;
  const g = canvas.getContext("2d", { alpha: false }) as CanvasRenderingContext2D;
  const movers = new Map<string, Mover>();
  let scene: Scene | undefined,
    frame = 0,
    last = 0,
    pose: Pose = "",
    posed = 0,
    until = 0,
    slowness = 16,
    changed = 0,
    density = 0,
    whole = false,
    camera: [number, number, number] | undefined;

  const image = (name: string) => {
    let im = images.get(name);
    if (!im) {
      im = new Image();
      im.src = `/zoo/${name}.webp`;
      images.set(name, im);
    }
    // A picture that lands while nothing moves still has to be drawn.
    if (!im.complete) im.onload = () => draw(performance.now());
    return im.complete && im.naturalWidth ? im : undefined;
  };
  const icon = (name: string, x: number, y: number, size: number) => {
    const im = image(name);
    if (im) g.drawImage(im, x - size / 2, y - size / 2, size, size);
  };
  const oval = (x: number, y: number, rx: number, ry: number, fill: string) => {
    g.fillStyle = fill;
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, TAU);
    g.fill();
  };
  /** One cell of a sheet, its ground point on x, y. */
  function cell(name: string, n: number, x: number, y: number, s: number, flip: boolean) {
    const im = image(name);
    if (!im) return;
    const buggy = name === "buggy";
    const w = buggy ? 160 : CELL_W,
      h = buggy ? 192 : CELL_H;
    const cols = buggy ? 4 : 7;
    g.save();
    g.translate(x, y);
    if (flip) g.scale(-1, 1);
    g.drawImage(
      im,
      (n % cols) * w,
      Math.floor(n / cols) * h,
      w,
      h,
      (buggy ? -80 : -FOOT_X) * s,
      (buggy ? -157 : -FOOT_Y) * s,
      w * s,
      h * s,
    );
    g.restore();
  }

  /** How many paces along a racer is drawn now: a run is hopped, stone by stone. */
  function place(r: Runner, now: number) {
    let m = movers.get(r.id);
    if (!m) {
      m = { from: r.paces, to: r.paces, at: now, ms: 0, phase: scatter(r.paces + movers.size) };
      movers.set(r.id, m);
    }
    const t = m.ms ? Math.min(1, (now - m.at) / m.ms) : 1;
    const at = m.from + (m.to - m.from) * t;
    if (r.paces !== m.to) {
      const ms = still() ? 0 : (scene?.ms ?? 0);
      Object.assign(m, { from: ms ? at : r.paces, to: r.paces, at: now, ms });
    }
    const hops = Math.abs(m.to - m.from);
    const run = t < 1;
    return { m, at: m.ms ? at : m.to, run, hop: run && hops ? (t * hops) % 1 : 0 };
  }

  /** Where a racer stands: on its pace's stone, others a little aside so that the child is never under them. */
  function spot(at: number, course: number, seed: number) {
    const [x, y, dx, dy] = trail(along(at, course));
    // Home is past the line, round the pool.
    if (at >= course) {
      const k = Math.floor(seed * 9);
      return seed
        ? { x: 448 + (k - 4) * 50, y: 262 + (k % 3) * 26, dx: k % 2 ? 1 : -1 }
        : { x: 448, y: 300, dx };
    }
    if (!seed) return { x, y, dx };
    const side = (seed < 0.5 ? -1 : 1) * (34 + 30 * ((seed * 7.3) % 1)),
      back = (((seed * 31.7) % 1) - 0.5) * 90;
    return { x: x - dy * side + dx * back, y: y + dx * side * 0.75 + dy * back, dx };
  }

  function draw(now: number) {
    const s = scene;
    const width = host.clientWidth,
      height = host.clientHeight;
    if (!s || !width || !height) return;
    const calm = still();
    const d = Math.min(devicePixelRatio || 1, DENSITY[density] as number);
    const w = Math.round(width * d),
      h = Math.round(height * d);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const dt = calm ? 0 : Math.min(60, now - last);
    last = now;
    const { course, me } = s;
    const mine = place(me, now);
    const posing = now < until ? pose : "";
    const at = spot(mine.at, course, 0);

    // The camera looks a little ahead of the child, and stays on the board.
    const wide = width >= 560;
    const zoom = whole
      ? Math.min(width / BOARD_W, height / BOARD_H)
      : Math.min(wide ? (width - 100) / BOARD_W : width / 500, height / 300);
    const ahead = spot(mine.at + 2, course, 0);
    const hw = width / 2 / zoom,
      hh = height / 2 / zoom;
    const fit = (to: number, half: number, size: number) =>
      half * 2 > size ? size / 2 : Math.max(half, Math.min(size - half, to));
    const goal: [number, number, number] = [
      whole ? BOARD_W / 2 : fit((at.x + ahead.x) / 2, hw, BOARD_W),
      whole ? BOARD_H / 2 : fit(at.y * 0.55 + ahead.y * 0.45 - 30, hh, BOARD_H),
      zoom,
    ];
    const ease = !camera || calm || !s.ms ? 0 : Math.exp(-dt / 260);
    camera = goal.map((v, i) => v + ((camera?.[i] ?? v) - v) * ease) as typeof goal;
    const [cx, cy, z] = camera;
    const k = z * d;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = "#58cdf2";
    g.fillRect(0, 0, w, h);
    g.setTransform(k, 0, 0, k, w / 2 - cx * k, h / 2 - cy * k);
    const top = cy - height / 2 / z - 120,
      bottom = cy + height / 2 / z + 220;
    const board = image(course > 24 ? "board-56" : "board-24");
    if (board) {
      // Only the part in view: a phone without a graphics chip pays for every source pixel it samples.
      const x0 = Math.max(0, cx - width / 2 / z - 2),
        y0 = Math.max(0, cy - height / 2 / z - 2),
        x1 = Math.min(BOARD_W, cx + width / 2 / z + 2),
        y1 = Math.min(BOARD_H, cy + height / 2 / z + 2),
        f = board.naturalWidth / BOARD_W;
      g.drawImage(board, x0 * f, y0 * f, (x1 - x0) * f, (y1 - y0) * f, x0, y0, x1 - x0, y1 - y0);
    }

    if (s.fireflies)
      for (let i = 0; i < 12; i++) {
        const x = 285 + scatter(i + 10) * 326;
        const y = 110 + scatter(i + 40) * 220 + (calm ? 0 : 7 * Math.sin(now / 900 + i));
        oval(x, y, 8 / z, 8 / z, "#fff59b66");
        oval(x, y, 3 / z, 3 / z, "#fff59b");
      }

    // A wide screen shows sea beside the board; the fade hides the picture's straight edge there.
    for (const [x, w] of [
      [0, 30],
      [BOARD_W, -30],
    ] as const) {
      const fade = g.createLinearGradient(x, 0, x + w, 0);
      fade.addColorStop(0, "#58cdf2");
      fade.addColorStop(1, "#58cdf200");
      g.fillStyle = fade;
      g.fillRect(Math.min(x, x + w), top, Math.abs(w), bottom - top);
    }

    // One stone a pace, golden once passed.
    for (let i = 1; i < course; i++) {
      const [x, y] = trail(along(i, course));
      if (y < top || y > bottom) continue;
      const passed = i <= mine.at,
        next = !passed && i <= s.goal;
      oval(x, y + 3, 17, 10, "#78481e40");
      oval(x, y, next ? 19 : 16, next ? 12 : 9.5, passed ? SUN : next ? "#fff" : "#fff3d6");
    }

    const boost = whole ? 1.7 : wide ? 1.22 : 1;
    const small = (s.rivals.length > 7 ? 0.42 : 0.5) * boost;
    const tumbling = posing === "trip";
    /** One animal: it hops as it runs and while it waits, sits down dizzy on a fall and cheers at home. */
    function animal(
      r: Runner,
      p: ReturnType<typeof place>,
      q: ReturnType<typeof spot>,
      size: number,
    ) {
      const own = r === me;
      const home = p.at >= course && !p.run;
      const fast = p.run || (own && posing === "dash");
      const rate = !s?.running ? 0 : home ? 1.9 : fast ? 3 : own && s.held >= 3 ? 0.8 : 1.6;
      p.m.phase += (dt / 1000) * rate;
      const phase = p.run ? p.hop : p.m.phase % 1;
      const down = own && tumbling;
      const lift =
        down || !rate || calm
          ? 0
          : Math.sin(Math.PI * Math.max(0, Math.min(1, (phase - 0.18) / 0.64))) *
            (home ? 34 : fast ? 40 : 11) *
            boost;
      const n = down
        ? 9 + Math.min(5, calm ? 3 : Math.floor((now - posed) / 170))
        : home
          ? 15 + (calm ? 2 : Math.floor(phase * 6))
          : rate && !calm
            ? Math.round(phase * 8)
            : 0;
      // The child's own runner is enough to start on: the others' sheets are asked for once the race runs.
      if (own || s?.running) cell(ANIMALS[r.kind] as string, n, q.x, q.y - lift, size, q.dx < -0.2);
      return lift;
    }

    const others = [...(s.ghost ? [s.ghost] : []), ...s.rivals]
      .map((r) => {
        const p = place(r, now);
        // The last race is the child's own path, so it runs just behind them on the same stones.
        const q = spot(
          r === s.ghost ? p.at - 0.6 : p.at,
          course,
          r === s.ghost ? 0 : scatter(Number(r.id.slice(1))),
        );
        return { r, p, q };
      })
      .sort((a, b) => a.q.y - b.q.y);
    for (const { r, p, q } of others) {
      if (q.y < top || q.y > bottom) continue;
      oval(q.x, q.y, 50 * small, 13 * small, "#232d503d");
      g.globalAlpha = r === s.ghost ? 0.5 : 1;
      animal(r, p, q, r === s.ghost ? 0.6 * boost : small);
      g.globalAlpha = 1;
    }
    // Names under the feet, the nearest first; one that would cover another name or the child is left out.
    g.font = `800 ${13 / z}px "Baloo 2", sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "top";
    const taken: [number, number, number, number][] = [
      [at.x - 55, at.y - 110 * boost, at.x + 55, at.y + 20],
    ];
    if (!whole)
      for (const { r, q } of [...others].sort(
        (a, b) => Math.abs(a.p.at - mine.at) - Math.abs(b.p.at - mine.at),
      )) {
        const half = g.measureText(r.name).width / 2 + 5 / z;
        const [x0, y0, x1, y1] = [q.x - half, q.y + 4, q.x + half, q.y + 4 + 17 / z];
        if (taken.some(([l, t, r, b]) => x0 < r && x1 > l && y0 < b && y1 > t)) continue;
        taken.push([x0, y0, x1, y1]);
        g.fillStyle = "#17153bd9";
        g.beginPath();
        // Safari before 16 has no rounded rectangle; a square name tag does there.
        (g.roundRect ?? g.rect).call(g, x0, y0, half * 2, 17 / z, 9 / z);
        g.fill();
        g.fillStyle = "#fff";
        g.fillText(r.name, q.x, y0 + 2 / z);
      }

    if (s.held) {
      const u = along(mine.at, course) - (300 - 65 * Math.min(3, s.held)) / 4400;
      const [x, y, dx] = trail(u);
      oval(x, y + 4, 52, 14, "#232d503d");
      cell("buggy", calm ? 0 : Math.floor(now / 90) % 4, x, y, 0.92 * boost, dx < 0);
    }
    const scale = (mine.at >= course ? 0.75 : 0.66) * boost;
    const swing =
      posing === "swing" && !calm ? Math.sin((Math.PI * (now - posed)) / (until - posed)) : 0;
    const q = { x: at.x, y: at.y - 130 * swing, dx: at.dx };
    oval(at.x, at.y + 1, 32 * boost, 9 * boost, "#232d503d");
    g.strokeStyle = SUN;
    g.lineWidth = 5;
    g.beginPath();
    g.ellipse(at.x, at.y + 1, 36 * boost, 17 * boost, 0, 0, TAU);
    g.stroke();
    const mid = q.y - 52 * boost,
      r = 66 * boost;
    if (s.double) oval(q.x, mid, r, r, "#ffc9336b");
    const lift = animal(me, mine, q, scale);
    if (swing) icon("vine", q.x, q.y - 170 * boost, 90 * boost);
    // A leaf shield is a bubble; taking a miss, it bursts.
    const burst = posing === "guard" ? (now - posed) / (until - posed) : 0;
    if (s.shield || burst) {
      g.globalAlpha = 1 - burst;
      const size = r * (1 + burst);
      oval(q.x, mid - lift, size, size, "#2fd98221");
      g.strokeStyle = "#ffffffd9";
      g.lineWidth = 4;
      g.beginPath();
      g.arc(q.x, mid - lift, size, 0, TAU);
      g.stroke();
      for (let i = 0; i < 4; i++) {
        const a = (calm ? 0 : now / 620) + (i * TAU) / 4;
        icon("leaf", q.x + Math.cos(a) * size, mid - lift + Math.sin(a) * size * 0.4, 30 * boost);
      }
      g.globalAlpha = 1;
    }
    if (s.double) icon("acorn", q.x + r * 0.8, mid - lift - r * 0.6, 40 * boost);
    if (s.owl) icon("owl", q.x - r * 0.8, mid - lift - r * 0.5, 54 * boost);
    if (s.slow) icon("tortoise", q.x - r * 0.95, q.y - 14, 54 * boost);
    if (s.crate) {
      const [x, y] = trail(along(mine.at + 2.5, course));
      icon("crate", x, y - 28 - (calm ? 0 : Math.abs(Math.sin(now / 170)) * 12), 68 * boost);
    }
    if (tumbling)
      for (let j = 0; j < 3; j++) {
        const a = (calm ? 0 : now / 260) + (j * TAU) / 3;
        oval(q.x + Math.cos(a) * 36, q.y - 108 * boost + Math.sin(a) * 9, 7, 7, SUN);
      }
    if (posing === "dash" && !calm)
      for (let i = 1; i < 4; i++) {
        const v = (now / 420 + i / 3) % 1;
        oval(
          q.x - (at.dx < 0 ? -1 : 1) * (30 + 60 * v),
          q.y - 6 - 12 * v,
          8 + 6 * v,
          8 + 6 * v,
          `rgba(255,246,228,${1 - v})`,
        );
      }
    // The arrow over the child's own animal.
    const tip = q.y - 122 * boost - lift;
    g.fillStyle = SUN;
    g.strokeStyle = INK;
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(q.x - 13, tip - 10);
    g.lineTo(q.x + 13, tip - 10);
    g.lineTo(q.x, tip + 9);
    g.closePath();
    g.stroke();
    g.fill();
    if (mine.at >= course && !calm)
      for (let i = 0; i < 40; i++) {
        g.fillStyle = [SUN, "#3f3df5", "#2fd9a3", "#ff9d7a", "#ff5d8f"][i % 5] as string;
        g.fillRect(
          238 + scatter(i) * 420 + 14 * Math.sin(now / 300 + i),
          60 + ((now / 9 + scatter(i + 40) * 300) % 300),
          14,
          8,
        );
      }

    // What a child sees, for a screen's tests: the canvas itself says nothing.
    host.dataset.at = mine.at.toFixed(1);
    host.dataset.pose = posing || (mine.run ? "hop" : "");
  }

  function loop(now: number) {
    // A device that stays late for a second draws fewer pixels. Timed, not counted in frames: the slowest
    // device would otherwise wait the longest for help.
    const dt = Math.max(0, Math.min(100, now - last));
    slowness += (dt - slowness) * (dt / 500);
    if (slowness > 21 && now - changed > 1000 && density < DENSITY.length - 1) {
      density++;
      changed = now;
    }
    draw(now);
    frame = requestAnimationFrame(loop);
  }
  // A turned phone or a resized window places the camera afresh.
  const sizes = new ResizeObserver(() => {
    camera = undefined;
    draw(performance.now());
  });
  sizes.observe(host);

  return {
    set(next: Scene) {
      scene = next;
      const now = performance.now();
      draw(now);
      // Without motion the picture changes only when the race does.
      if (still()) {
        cancelAnimationFrame(frame);
        frame = 0;
      } else if (!frame) {
        last = changed = now;
        frame = requestAnimationFrame(loop);
      }
    },
    pose(next: Pose, ms: number) {
      pose = next;
      posed = performance.now();
      until = posed + ms;
    },
    /** The whole board, or back to the child's animal. */
    zoom() {
      whole = !whole;
      draw(performance.now());
      return whole;
    },
    stop() {
      cancelAnimationFrame(frame);
      sizes.disconnect();
    },
  };
}
