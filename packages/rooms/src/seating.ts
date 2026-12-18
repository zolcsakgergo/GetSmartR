import { rngFromString } from "@getsmartr/core";

export interface Sitter {
  id: string;
  /** Where the kid stands: higher is further along. Used when seating by level. */
  level: number;
}

/** Table sizes for `n` kids when a table holds `min` to `max`: as few tables as the limit allows, as even as possible. */
export function tableSizes(n: number, min: number, max: number): number[] | null {
  if (n < min) return null;
  const tables = Math.ceil(n / max);
  const base = Math.floor(n / tables);
  if (base < min) return null;
  const extra = n - base * tables;
  return Array.from({ length: tables }, (_, i) => base + (i < extra ? 1 : 0));
}

const byId = (a: Sitter, b: Sitter) => a.id.localeCompare(b.id, "en", { numeric: true });

/**
 * Splits the arena into tables. `random` shuffles from the round's seed, so the host can rebuild the same seating after
 * a reload; `level` seats neighbours in level order together, with ties broken by id so the split never depends on
 * the order kids joined in.
 */
export function seatTables(
  kids: readonly Sitter[],
  size: { min: number; max: number },
  by: "random" | "level",
  seed: string,
): string[][] | null {
  const sizes = tableSizes(kids.length, size.min, size.max);
  if (!sizes) return null;
  const ordered =
    by === "level"
      ? [...kids].sort((a, b) => b.level - a.level || byId(a, b))
      : rngFromString(`${seed}|seating`).shuffle([...kids].sort(byId));
  const out: string[][] = [];
  let at = 0;
  for (const n of sizes) {
    out.push(ordered.slice(at, at + n).map((k) => k.id));
    at += n;
  }
  return out;
}
