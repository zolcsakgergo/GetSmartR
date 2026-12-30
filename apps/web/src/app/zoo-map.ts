import "./zoo-map.css";

export function starMeter(root: HTMLElement, count: number, goal: number, label: string) {
  root.hidden = !goal;
  if (!goal) return;
  (root.firstElementChild as HTMLElement).textContent = `★ ${count} / ${goal}`;
  const bar = root.lastElementChild as HTMLProgressElement;
  bar.max = goal;
  bar.value = count;
  bar.setAttribute("aria-label", label);
}

export interface Racer {
  id: string;
  nickname: string;
  score: number;
}
export const ANIMALS = ["fox", "rabbit", "panda", "elephant", "lion"] as const;
// The empty elephant slot keeps the nickname indexes aligned with ANIMALS.
const NAMED = [["Fox", "Róka"], ["Rabbit", "Nyuszi"], ["Panda"], [], ["Lion", "Oroszlán"]] as const;
/** A nickname that names one of the animals gets it; the rest take turns by seat, the same on every screen. */
export function zooAnimal(r: { id: string; nickname: string }): number {
  const word = r.nickname.split(" ")[1] ?? "";
  const named = NAMED.findIndex((words) => (words as readonly string[]).includes(word));
  return named < 0 ? (Number(r.id.slice(1)) - 1) % ANIMALS.length : named;
}
