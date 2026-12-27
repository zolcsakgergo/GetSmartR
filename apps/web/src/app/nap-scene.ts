import { word } from "./i18n.ts";
import {
  bubbles,
  near,
  pill,
  type Stage,
  sparks,
  sprite,
  stillPlease,
  text,
  water,
} from "./sea/stage.ts";

/** Fish colours, by a child's place in the class. */
const FISH = ["orange", "pink", "yellow", "purple", "teal"];
/** The class screen's columns of fish that are out. */
const COLUMNS = 8;

export type Fish = {
  id: string;
  name: string;
  out: boolean;
  carry: number;
  /** The child looking at this screen: drawn larger, with the pearls above. */
  me?: boolean;
};
export type Phase = "nap" | "stir" | "wake";

/** The shark, its pearls, the cave and the fish. It keeps where each fish has swum to between frames. */
export function napScene() {
  const at = new Map<string, { x: number; y: number; dash: number; carry: number; out: boolean }>();
  const sparkle = sparks();
  let shock = 0;
  let heap = { x: 0, y: 0, u: 1 };
  let home = { x: 0, y: 0 };

  function draw(s: Stage, ph: Phase, fish: readonly Fish[], big: boolean): void {
    const { c, w, h, dt, t } = s;
    const u = big ? Math.max(0.7, Math.min(w / 750, h / 400) * 1.25) : s.u;
    const floor = h * (big ? 0.86 : 0.88);
    const wide = w > 560;
    water(s, 0.74);
    bubbles(s);
    const cave = { x: wide ? 116 * u : w * 0.17, y: floor - (wide ? 62 : 54) * u };
    const size = Math.min(w * 0.62, 330 * u, h * 0.95);
    shock = near(shock, ph === "wake" ? 1 : 0, dt, 9);
    const jitter = ph === "stir" && !stillPlease() ? Math.sin(t * 34) * 1.6 : 0;
    // Beside the keys the water is narrower than it is tall enough for: the tail stays inside it.
    const lie = big ? w * 0.76 : Math.min(w * 0.76, w - size * 0.46);
    const shark = { x: lie - shock * 26 * u + jitter, y: floor - size * 0.23 };
    home = cave;
    heap = { x: shark.x - size * 0.36, y: floor - 12 * u, u };
    sprite(s, "cave", cave.x, cave.y, (wide ? 178 : 152) * u);
    for (let i = 0; i < 9; i++)
      sprite(s, "pearl", heap.x + (i - 3) * 13 * u, heap.y + (i % 3) * 5 * u, 19 * u);
    const moving = !stillPlease();
    const frame =
      ph === "nap"
        ? moving
          ? [0, 1, 2, 1][Math.floor(t * 1.6) % 4]
          : 0
        : ph === "stir"
          ? 3
          : moving
            ? 4 + (Math.floor(t * 7) % 3)
            : 5;
    sprite(s, "shark-nap", shark.x, shark.y, size * (1 + 0.1 * shock), frame, true);
    if (ph === "nap")
      for (let i = 0; i < 3; i++) {
        const k = moving ? (t * 0.34 + i / 3) % 1 : (i + 1) / 4;
        c.globalAlpha = Math.sin(k * Math.PI);
        const x = shark.x - size * 0.12 + k * 34 * u;
        text(s, "Z", x, shark.y - size * 0.28 - k * 52 * u, (13 + k * 15) * u);
        c.globalAlpha = 1;
      }
    const many = fish.length > 6;
    // The child's own fish is drawn last, over the others.
    const order = [...fish.entries()].sort((a, b) => Number(a[1].me) - Number(b[1].me));
    for (const [i, f] of order) {
      const spot = f.out
        ? many
          ? {
              x:
                w *
                ((big ? 0.07 : 0.05) +
                  ((i % COLUMNS) + (Math.floor(i / COLUMNS) % 2) * 0.5) * (big ? 0.058 : 0.064)),
              y: h * (big ? 0.23 : 0.2) + Math.floor(i / COLUMNS) * (big ? h * 0.078 : 19 * u),
            }
          : {
              x: w * ([0.2, 0.36, 0.14, 0.42][i % 4] as number),
              y: h * ((wide ? [0.24, 0.32, 0.42, 0.5] : [0.31, 0.36, 0.46, 0.5])[i % 4] as number),
            }
        : {
            x: cave.x + (f.me ? 0 : ((i % 5) - 2) * 14 * u),
            y: cave.y + (18 + (i % 3) * 9) * u,
          };
      let p = at.get(f.id);
      if (!p) {
        p = { ...spot, dash: 0, carry: f.carry, out: f.out };
        at.set(f.id, p);
      }
      // A new pearl sends the fish to the heap for a moment; a shark's catch scatters what it carried.
      if (f.carry > p.carry) p.dash = 0.4;
      if (ph === "wake" && p.out && !f.out && p.carry) sparkle.burst(p.x, p.y, 6, u, "pearl");
      p.carry = f.carry;
      p.out = f.out;
      p.dash = Math.max(0, p.dash - dt);
      const to =
        f.out && f.me
          ? { x: heap.x - (p.dash ? 14 : 48) * u, y: floor - 40 * u }
          : f.out && p.dash
            ? { x: heap.x - 20 * u, y: heap.y - 34 * u }
            : spot;
      p.x = near(p.x, to.x, dt, ph === "wake" ? 9 : p.dash ? 8 : 5);
      p.y = near(p.y, to.y, dt, 5);
      const swimming = Math.abs(to.x - p.x) > 6;
      // In a crowd, a fish that is home is hidden in the cave.
      if (!f.out && !swimming && !f.me && many) continue;
      const height = (f.me ? 74 : many ? (big ? 58 : 30) : 50) * u;
      const y = p.y + (moving ? Math.sin(t * 3 + i) * 2.5 * u : 0);
      sprite(
        s,
        `fish-${FISH[i % FISH.length]}`,
        p.x,
        y,
        height * (f.out || swimming ? 1 : 0.8),
        moving ? t * (swimming ? 16 : 7) + i : 0,
        swimming && to.x < p.x,
      );
      const pearls = Math.min(f.carry, f.me ? 9 : 5);
      for (let n = 0; n < pearls; n++)
        if (f.me)
          sprite(
            s,
            "pearl",
            p.x + ((n % 5) - (Math.min(pearls, 5) - 1) / 2) * 13 * u,
            y - 34 * u - Math.floor(n / 5) * 12 * u,
            17 * u,
          );
        else
          sprite(
            s,
            "pearl",
            p.x + (n - (pearls - 1) / 2) * height * 0.17,
            y + height * 0.33,
            height * 0.2,
          );
      if (f.me) pill(s, word("You", "Te"), p.x, y + 40 * u, 12 * u, "#3f3df5");
      else if (!many && f.out && !swimming)
        pill(s, f.name, Math.max(p.x, 44 * u), y - 25 * u, 10.5 * u);
    }
    sprite(s, "chest", cave.x - (wide ? 74 : 32) * u, floor - 8 * u, (wide ? 66 : 54) * u);
    if (ph === "stir") {
      c.fillStyle = `rgba(23,21,59,${moving ? 0.14 + 0.06 * Math.sin(t * 9) : 0.16})`;
      c.fillRect(0, 0, w, h);
    }
    sparkle.draw(s);
  }

  return {
    draw,
    /** A right answer: bubbles at the heap. */
    got() {
      sparkle.burst(heap.x, heap.y, 6, heap.u);
      sparkle.say(heap.x, heap.y - 46 * heap.u, word("Got one!", "Megvan!"));
    },
    /** Pearls brought home, worth `points`. */
    banked(points: number) {
      sparkle.say(home.x, home.y - 40 * heap.u, `+${points}`);
      sparkle.burst(home.x, home.y, 10, heap.u, "pearl");
    },
  };
}
