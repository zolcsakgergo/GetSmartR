import "./zoo-map.css";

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
