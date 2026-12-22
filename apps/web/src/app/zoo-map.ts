import "./zoo-map.css";
import { esc } from "./dom.ts";

export interface Racer {
  id: string;
  nickname: string;
  score: number;
}
export const ANIMALS = ["fox", "rabbit", "panda", "elephant", "lion"] as const;
const NAMED = [["Fox", "Róka"], ["Rabbit", "Nyuszi"], ["Panda"]] as const;
/** A nickname that names one of the animals gets it; the rest take turns by seat, the same on every screen. */
export function zooAnimal(r: { id: string; nickname: string }): number {
  const word = r.nickname.split(" ")[1] ?? "";
  const named = NAMED.findIndex((words) => (words as readonly string[]).includes(word));
  return named < 0 ? (Number(r.id.slice(1)) - 1) % ANIMALS.length : named;
}
/**
 * Every racer on one trail, those level with each other in lanes of their own at that pace. With `faces` (a
 * child's own screen) only those racers are faces and the rest are dots, so a full class still reads at 360 px;
 * without it everyone is a face and the leader is named (the class screen).
 */
export function zooMap(
  racers: readonly Racer[],
  course: number,
  label: string,
  me?: string,
  faces?: ReadonlySet<string>,
): string {
  const big = !faces;
  const face = (r: Racer) => big || r.id === me || faces.has(r.id);
  const paces = new Map<number, Racer[]>();
  for (const r of racers) paces.set(r.score, [...(paces.get(r.score) ?? []), r]);
  const lead = big ? [...racers].sort((a, b) => b.score - a.score)[0] : undefined;
  // Fixed for the race, so the keypad below never shifts under a finger.
  const height = Math.min(96, 44 + 12 * racers.length);
  const marks: string[] = [];
  let rows = 7;
  for (const [score, level] of paces) {
    const ends = score === 0 || score === course;
    const put = (r: Racer, x: number, y: number) => {
      const name = r === lead && score ? `<em>${esc(r.nickname)}</em>` : "";
      const cls = face(r) ? `${ANIMALS[zooAnimal(r)]}${r.id === me ? " me" : ""}` : "dot";
      marks.push(
        `<i class="${cls}" data-id="${esc(r.id)}" style="--x:${score / course};--c:${x};--y:${+y.toFixed(2)}">${name}</i>`,
      );
    };
    // Columns grow into the trail from either end of it, and to both sides of a pace between.
    const column = (k: number, cols: number) =>
      (k % cols) - (score === 0 ? 0 : score === course ? cols - 1 : (cols - 1) / 2);
    if (big) {
      const cols = ends ? Math.ceil(level.length / 7) : level.length > 7 ? 2 : 1;
      rows = Math.max(rows, Math.ceil(level.length / cols));
      level.forEach((r, k) => {
        put(r, column(k, cols), Math.floor(k / cols));
      });
      continue;
    }
    // Faces first, the child's own at the bottom, each a lane up; `y` is in pixels above the trail's foot.
    const own = level.find((r) => r.id === me);
    const named = level.filter((r) => r !== own && face(r));
    if (own) put(own, 0, -3);
    named.forEach((r, k) => {
      put(r, 0, (own ? 20 : 1) + k * 12);
    });
    const dots = level.filter((r) => !face(r));
    const lanes = named.length + Number(!!own);
    const base = lanes ? (own ? 20 : 1) + named.length * 12 + 14 : 29;
    const fit = Math.max(2, Math.floor((height - base) / 8));
    // Never a third column: it would draw a crowd at the gate over children who have moved.
    const cols = Math.min(2, Math.ceil(dots.length / fit));
    const tall = Math.ceil(dots.length / cols);
    dots.forEach((r, k) => {
      const row = Math.floor(k / cols);
      put(r, column(k, cols), base + 8 * (tall > fit ? (row * (fit - 1)) / (tall - 1) : row));
    });
  }
  return `<div class="zoo-map${big ? " big" : ""}" role="img" aria-label="${esc(label)}"><div style="${big ? `--rows:${rows}` : `height:${height}px`}">${marks.join("")}<b></b></div></div>`;
}
