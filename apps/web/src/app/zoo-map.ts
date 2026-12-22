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
 * Every racer on one trail, stacked where they share a pace. With `faces` (a child's own screen) only those
 * racers are faces and the rest are dots, so a full class still reads at 360 px; without it everyone is a face and
 * the leader is named (the class screen).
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
  const crowd = (r: Racer) => `${r.score}:${big || !face(r)}`;
  const size = new Map<string, number>();
  for (const r of racers) size.set(crowd(r), (size.get(crowd(r)) ?? 0) + 1);
  const seen = new Map<string, number>();
  const lead = big ? [...racers].sort((a, b) => b.score - a.score)[0] : undefined;
  const marks = racers.map((r) => {
    const key = crowd(r);
    const k = seen.get(key) ?? 0;
    seen.set(key, k + 1);
    // A crowd spreads into side-by-side columns: two between paces, as many as it needs where nothing is beside it.
    const stacks = big || !face(r);
    const n = stacks ? (size.get(key) as number) : 1;
    const rows = big ? 7 : 4;
    const edge = r.score === 0 || r.score === course;
    const cols = edge ? Math.ceil(n / rows) : Math.min(2, Math.ceil(n / rows));
    const tall = Math.ceil(n / cols);
    const col = stacks ? k % cols : 0;
    const row = stacks ? Math.floor(k / cols) : 0;
    const y = tall > rows ? (row * (rows - 1)) / (tall - 1) : row;
    // Columns grow away from the ends of the trail, and either side of a pace in between.
    const x = col - (r.score === 0 ? 0 : r.score === course ? cols - 1 : (cols - 1) / 2);
    const name = r === lead && r.score ? `<em>${esc(r.nickname)}</em>` : "";
    const cls = face(r) ? `${ANIMALS[zooAnimal(r)]}${r.id === me ? " me" : ""}` : "dot";
    return `<i class="${cls}" data-id="${esc(r.id)}" style="--x:${r.score / course};--c:${x};--y:${+y.toFixed(2)}">${name}</i>`;
  });
  return `<div class="zoo-map${big ? " big" : ""}" role="img" aria-label="${esc(label)}"><div>${marks.join("")}<b></b></div></div>`;
}
