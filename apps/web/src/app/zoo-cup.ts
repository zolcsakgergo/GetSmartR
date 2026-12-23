/** The Zoo Escape knockout as the teacher's page runs it, a round at a time. */
import type { RoundConfig } from "@getsmartr/rooms";

/** Half of those still in go through, rounded up; five or fewer race a final. */
export const cupPlaces = (still: number) => (still > 5 ? Math.ceil(still / 2) : 1);

/** Who goes through a finished round, best first, and the round that follows unless that leaves a winner. */
export function cupNext(config: RoundConfig, rows: readonly { id: string }[]) {
  const cup = config.cup as NonNullable<RoundConfig["cup"]>;
  const places = Number(config.settings?.places);
  // Results are ranked, and the ranks settle ties by who got there first.
  const through = rows
    .filter((r) => cup.in.includes(r.id))
    .slice(0, places)
    .map((r) => r.id);
  const next: RoundConfig | undefined =
    places === 1 || through.length < 2
      ? undefined
      : {
          ...config,
          cup: { in: through, path: [...cup.path, cup.in.length] },
          settings: { ...config.settings, places: cupPlaces(through.length) },
        };
  return { through, next };
}
