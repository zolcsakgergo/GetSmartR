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
/** The class screen's in-page trail: everyone a face, those level in columns of their own, the leader named. */
export function zooMap(racers: readonly Racer[], course: number, label: string): string {
  const paces = new Map<number, Racer[]>();
  for (const r of racers) paces.set(r.score, [...(paces.get(r.score) ?? []), r]);
  const lead = [...racers].sort((a, b) => b.score - a.score)[0];
  const marks: string[] = [];
  let rows = 7;
  for (const [score, level] of paces) {
    const ends = score === 0 || score === course;
    const cols = ends ? Math.ceil(level.length / 7) : level.length > 7 ? 2 : 1;
    rows = Math.max(rows, Math.ceil(level.length / cols));
    level.forEach((r, k) => {
      // Columns grow into the trail from either end of it, and to both sides of a pace between.
      const x = (k % cols) - (score === 0 ? 0 : score === course ? cols - 1 : (cols - 1) / 2);
      const name = r === lead && score ? `<em>${esc(r.nickname)}</em>` : "";
      marks.push(
        `<i class="${ANIMALS[zooAnimal(r)]}" data-id="${esc(r.id)}" style="--x:${score / course};--c:${x};--y:${Math.floor(k / cols)}">${name}</i>`,
      );
    });
  }
  return `<div class="zoo-map big" role="img" aria-label="${esc(label)}"><div style="--rows:${rows}">${marks.join("")}<b></b></div></div>`;
}
