export interface PointsConfig {
  base: number;
  maxSpeedBonus: number;
  streakStep: number;
  maxStreakBonus: number;
  wrongPauseMs: number;
}

/** Starting values, meant to be tuned after classroom trials. */
export const DEFAULT_POINTS: PointsConfig = {
  base: 100,
  maxSpeedBonus: 50,
  streakStep: 10,
  maxStreakBonus: 50,
  wrongPauseMs: 1500,
};

export interface PointsResult {
  right: boolean;
  base: number;
  speedBonus: number;
  streakBonus: number;
  total: number;
  /** Streak after this answer. */
  streak: number;
  pauseMs: number;
}

/**
 * Right: base + speed bonus (maxSpeedBonus * (1 - t / limit), rounded) + streak bonus
 * (streakStep for each right answer in a row after the second, capped). Wrong: no points and a pause.
 */
export function scoreAnswer(
  input: { right: boolean; elapsedMs: number; timeLimitMs: number; streakBefore: number },
  cfg: PointsConfig = DEFAULT_POINTS,
): PointsResult {
  if (!input.right) {
    return {
      right: false,
      base: 0,
      speedBonus: 0,
      streakBonus: 0,
      total: 0,
      streak: 0,
      pauseMs: cfg.wrongPauseMs,
    };
  }
  const streak = input.streakBefore + 1;
  const fraction = Math.min(1, Math.max(0, input.elapsedMs / input.timeLimitMs));
  const speedBonus = Math.round(cfg.maxSpeedBonus * (1 - fraction));
  const streakBonus = Math.min(cfg.maxStreakBonus, Math.max(0, streak - 2) * cfg.streakStep);
  return {
    right: true,
    base: cfg.base,
    speedBonus,
    streakBonus,
    total: cfg.base + speedBonus + streakBonus,
    streak,
    pauseMs: 0,
  };
}

export interface PlayerRoundStats {
  playerId: string;
  score: number;
  bestStreak: number;
  /** Fastest right answer in ms, if the player gave one. */
  fastestRightMs: number | null;
  /** Score in the player's previous round, if there was one. */
  previousScore: number | null;
}

export interface RoundAwards {
  bestStreak: { playerIds: string[]; value: number } | null;
  fastestRight: { playerIds: string[]; value: number } | null;
  mostImproved: { playerIds: string[]; value: number } | null;
}

function best(
  stats: readonly PlayerRoundStats[],
  value: (s: PlayerRoundStats) => number | null,
  better: (a: number, b: number) => boolean,
  qualifies: (v: number) => boolean,
): { playerIds: string[]; value: number } | null {
  let top: number | null = null;
  let ids: string[] = [];
  for (const s of stats) {
    const v = value(s);
    if (v === null || !qualifies(v)) continue;
    if (top === null || better(v, top)) {
      top = v;
      ids = [s.playerId];
    } else if (v === top) ids.push(s.playerId);
  }
  return top === null ? null : { playerIds: ids, value: top };
}

/** Ties share an award. Improvement is measured against each player's own previous round. */
export function roundAwards(stats: readonly PlayerRoundStats[]): RoundAwards {
  return {
    bestStreak: best(
      stats,
      (s) => s.bestStreak,
      (a, b) => a > b,
      (v) => v > 0,
    ),
    fastestRight: best(
      stats,
      (s) => s.fastestRightMs,
      (a, b) => a < b,
      () => true,
    ),
    mostImproved: best(
      stats,
      (s) => (s.previousScore === null ? null : s.score - s.previousScore),
      (a, b) => a > b,
      (v) => v > 0,
    ),
  };
}

/** Standard competition ranking: ties share a rank and the next rank skips (1, 1, 3). */
export function rankScores<T extends { score: number }>(
  rows: readonly T[],
): (T & { rank: number })[] {
  const sorted = [...rows].sort((x, y) => y.score - x.score);
  const out: (T & { rank: number })[] = [];
  sorted.forEach((row, i) => {
    const prev = out[i - 1];
    out.push({ ...row, rank: prev && prev.score === row.score ? prev.rank : i + 1 });
  });
  return out;
}
