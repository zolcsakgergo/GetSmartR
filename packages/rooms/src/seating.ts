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

/**
 * Splits the arena into `count` teams of near-equal size. `random` shuffles from the round's seed; `level` deals
 * kids in level order back and forth across the teams (1-2-3-3-2-1), so each team gets a mix of strong and
 * weaker kids instead of one team holding the strongest. Null when there are fewer kids than teams.
 */
export function splitTeams(
  kids: readonly Sitter[],
  count: number,
  by: "random" | "level",
  seed: string,
): string[][] | null {
  if (!Number.isInteger(count) || count < 1 || kids.length < count) return null;
  const teams: string[][] = Array.from({ length: count }, () => []);
  if (by === "level") {
    const ordered = [...kids].sort((a, b) => b.level - a.level || byId(a, b));
    ordered.forEach((kid, i) => {
      const lap = Math.floor(i / count);
      const at = i % count;
      (teams[lap % 2 === 0 ? at : count - 1 - at] as string[]).push(kid.id);
    });
    return teams;
  }
  const ordered = rngFromString(`${seed}|teams`).shuffle([...kids].sort(byId));
  ordered.forEach((kid, i) => {
    (teams[i % count] as string[]).push(kid.id);
  });
  return teams;
}
