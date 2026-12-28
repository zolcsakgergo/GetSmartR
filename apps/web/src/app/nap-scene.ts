import { word } from "./i18n.ts";
import { near, type Stage, sprite, stillPlease } from "./sea/stage.ts";
import { drift, onBoard, patch, put, snore, tag, toySparks } from "./sea/toy.ts";

/** Fish colours, by a child's place in the class. */
const FISH = ["orange", "pink", "yellow", "purple", "teal"];
// Places in board units. The cave and the heap of pearls are painted into the still picture.
const CAVE = { x: -114, y: 52 };
const HEAP = { x: -28, y: 84 };
const SHARK = { x: 84, y: 14 };
/** Where the fish that are out wait when there are few, clear of each other's names and of the shark's snore. */
const SPOTS = [
  [-10, -56],
  [-214, -28],
  [-84, -36],
  [-150, -82],
  [-232, -92],
  [-250, 30],
] as const;
/** A crowd waits on three rings around the shark: the first fish of each, its count and its two radii. */
const RINGS = [
  [0, 12, 150, 92],
  [12, 13, 198, 124],
  [25, 15, 250, 152],
] as const;

export type Fish = {
  id: string;
  name: string;
  out: boolean;
  carry: number;
  /** The child looking at this screen: drawn larger, with the pearls above. */
  me?: boolean;
};
export type Phase = "nap" | "stir" | "wake";

/** Where the `i`th fish waits while it is out. */
function waits(i: number, many: boolean): { x: number; y: number } {
  if (!many) {
    const [x, y] = SPOTS[i % SPOTS.length] as (typeof SPOTS)[number];
    return { x, y };
  }
  const [first, n, rx, ry] = RINGS[i < 12 ? 0 : i < 25 ? 1 : 2] as (typeof RINGS)[number];
  const a = 1.25 + (3.75 * (i - first + 0.5)) / n;
  return {
    x: SHARK.x + Math.cos(a) * rx,
    y: SHARK.y - Math.sin(a) * ry * (Math.sin(a) > 0 ? 1 : 0.8),
  };
}

/** The shark, its pearls, the cave and the fish. It keeps where each fish has swum to between frames. */
export function napScene() {
  const at = new Map<string, { x: number; y: number; dash: number; carry: number; out: boolean }>();
  const sparkle = toySparks();
  let shock = 0;
  let shake = 0;
  let was: Phase = "nap";

  function draw(s: Stage, ph: Phase, fish: readonly Fish[], big: boolean): void {
    const moving = !stillPlease();
    if (ph === "wake" && was !== "wake") shake = 0.5;
    was = ph;
    shake = Math.max(0, shake - s.dt);
    shock = near(shock, ph === "wake" ? 1 : 0, s.dt, 9);
    onBoard(s, "nap-back", moving ? shake * 14 : 0, (b) => {
      const { c, w, h, dt, t } = b;
      drift(b);
      patch(b, SHARK.x + 8, SHARK.y + 34, 150, 46, "#6b3a10", 0.45);
      const jitter = ph === "stir" && moving ? Math.sin(t * 34) * 1.5 : 0;
      const x = SHARK.x - shock * 24 + jitter;
      const breath = ph === "nap" && moving ? 0.016 * Math.sin(t * 1.9) : 0;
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
      c.save();
      c.translate(x, SHARK.y);
      c.scale(1 - breath, 1 + breath);
      sprite(b, "toy/shark-nap", 0, 0, 241.5 * (1 + 0.1 * shock), frame, true);
      c.restore();
      if (ph === "nap") snore(b, x - 42, SHARK.y - 74);
      const many = fish.length > 6;
      const me = fish.find((f) => f.me);
      // The child's own fish is drawn last, over the others; of those, the lower over the higher.
      const order = [...fish.entries()].sort(
        (a, z) =>
          Number(a[1].me) - Number(z[1].me) ||
          (at.get(a[1].id)?.y ?? 0) - (at.get(z[1].id)?.y ?? 0),
      );
      const mine = me && at.get(me.id);
      // The class screen's line over the water would cover the name of a fish that waits high up.
      const top = big && !many ? 78 : 34;
      for (const [i, f] of order) {
        const spot = f.out
          ? waits(i, many)
          : {
              x: CAVE.x + (f.me ? 0 : ((i % 5) - 2) * 11),
              y: CAVE.y + (f.me ? 14 : 4 + (i % 3) * 8),
            };
        let p = at.get(f.id);
        if (!p) {
          p = { ...spot, dash: 0, carry: f.carry, out: f.out };
          at.set(f.id, p);
        }
        // A new pearl sends the fish to the heap for a moment; a shark's catch scatters what it carried.
        if (f.carry > p.carry) p.dash = 0.4;
        if (ph === "wake" && p.out && !f.out && p.carry)
          sparkle.burst(p.x, p.y, Math.min(p.carry, 6), 1, "toy/pearl");
        p.carry = f.carry;
        p.out = f.out;
        p.dash = Math.max(0, p.dash - dt);
        const to =
          f.out && f.me
            ? { x: HEAP.x - (p.dash ? 6 : 30), y: HEAP.y - 34 }
            : f.out && p.dash
              ? { x: HEAP.x - 10, y: HEAP.y - 24 }
              : // A screen narrower or lower than the board still shows every fish.
                {
                  x: Math.max(34 - w / 2, Math.min(w / 2 - 34, spot.x)),
                  y: Math.max(top - h / 2, Math.min(h / 2 - 34, spot.y)),
                };
        p.x = near(p.x, to.x, dt, ph === "wake" ? 9 : p.dash ? 8 : 5);
        p.y = near(p.y, to.y, dt, 5);
        const swimming = Math.abs(to.x - p.x) > 5;
        // In a crowd, a fish that is home is hidden in the cave.
        if (!f.out && !swimming && !f.me && many) continue;
        const scale = f.me ? 0.98 : many ? (big ? 0.6 : 0.46) : 0.74;
        const y = p.y + (moving ? Math.sin(t * 3 + i) * 2.4 : 0);
        put(
          b,
          `fish-${FISH[i % FISH.length]}`,
          p.x,
          y,
          84.8,
          scale * (f.out || swimming ? 1 : 0.84),
          f.out ? 20 : 8,
          moving ? t * (swimming ? 16 : 7) + i : 0,
          swimming && to.x < p.x && !(f.me && f.out),
        );
        const pearls = Math.min(f.carry, f.me ? 9 : 5);
        for (let n = 0; n < pearls; n++) {
          // Over the child's own fish in an arc; under a classmate's in a row.
          const a = Math.PI * (1.12 + (0.76 * (n + 0.5)) / pearls);
          if (f.me) sprite(b, "toy/pearl", p.x + Math.cos(a) * 46, y + Math.sin(a) * 42, 19);
          else
            sprite(
              b,
              "toy/pearl",
              p.x + (n - (pearls - 1) / 2) * 12 * scale,
              y + 25 * scale,
              48 * (0.3 * scale + 0.06),
            );
        }
        if (f.me) tag(b, word("You", "Te"), p.x, y + 41, 14, "#3f3df5");
        else if (
          !many &&
          f.out &&
          !swimming &&
          !(mine && Math.hypot(p.x - mine.x, p.y - mine.y) < 64)
        ) {
          c.font = '800 11.5px "Baloo 2", sans-serif';
          const half = c.measureText(f.name).width / 2 + 10;
          tag(
            b,
            f.name,
            Math.max(half - w / 2, Math.min(w / 2 - half, p.x)),
            y - 32,
            11.5,
            "#17153bd0",
          );
        }
      }
      put(b, "chest", CAVE.x - 56, CAVE.y + 38, 86, 0.66, 4);
      if (ph === "stir") {
        c.fillStyle = `rgba(23,21,59,${moving ? 0.16 + 0.06 * Math.sin(t * 9) : 0.16})`;
        c.fillRect(-w / 2, -h / 2, w, h);
      }
      sparkle.draw(b);
    });
  }

  return {
    draw,
    /** A right answer: bubbles at the heap, and words high enough to clear the child's fish and its pearls. */
    got() {
      sparkle.burst(HEAP.x, HEAP.y, 6, 1);
      sparkle.say(HEAP.x, HEAP.y - 104, word("Got one!", "Megvan!"));
    },
    /** Pearls brought home, worth `points`. */
    banked(points: number) {
      sparkle.say(CAVE.x, CAVE.y - 44, `+${points}`);
      sparkle.burst(CAVE.x, CAVE.y, 10, 1, "toy/pearl");
    },
  };
}
