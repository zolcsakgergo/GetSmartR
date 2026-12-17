import { rngFromString } from "./prng.ts";

/** A draw pile is finite: exhausting it does not silently reshuffle the pack. */
export function deck<T>(
  cards: readonly T[],
  order: "printed" | "random",
  seed: string,
): Iterator<T> {
  const pile = order === "random" ? rngFromString(seed).shuffle(cards) : [...cards];
  return pile[Symbol.iterator]();
}
