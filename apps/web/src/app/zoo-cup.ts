/** The Zoo Escape knockout as the teacher's page runs it, a round at a time. */
import type { RoundConfig } from "@getsmartr/rooms";

/** Half of those still in go through, rounded up; five or fewer race a final. */
export const cupPlaces = (still: number) => (still > 5 ? Math.ceil(still / 2) : 1);

/** How many are still in at each knockout round from this one on, ending with the winner. */
const ahead = (still: number): number[] =>
  still > 5 ? [still, ...ahead(cupPlaces(still))] : still > 1 ? [still, 1] : [still];

/** The knockout's round count, as the class screen announces it: the rounds already run, then those still to come. */
export const cupRounds = (still: number, done: number) =>
  done + Math.max(1, ahead(still).length - 1);

/** Who goes through a finished round, best first, and the round that follows unless that leaves a winner. */
export function cupNext(
  config: RoundConfig,
  rows: readonly { id: string; bestStreak?: number; fastestRightMs?: number | null }[],
) {
  const cup = config.cup as NonNullable<RoundConfig["cup"]>;
  const places = Number(config.settings?.places);
  // The host's order also resolves zero-pace ties without changing the shared class rank.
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
          settings: {
            ...config.settings,
            places: cupPlaces(through.length),
            ...(rows[0]?.fastestRightMs == null
              ? {}
              : { starBase: rows[0].bestStreak ?? 0, starSeats: rows[0].fastestRightMs }),
          },
        };
  return { through, next };
}
