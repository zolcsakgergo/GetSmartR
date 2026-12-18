import { rankScores } from "@getsmartr/core";
import type { BoardRow, Tiebreak, Unit } from "./protocol.ts";

/** The board goes out at most this often during a round. */
export const BOARD_INTERVAL_MS = 1000;

export function boardDue(lastSentAt: number | null, now: number, dirty: boolean): boolean {
  return dirty && (lastSentAt === null || now - lastSentAt >= BOARD_INTERVAL_MS);
}

export interface BoardInput {
  id: string;
  nickname: string;
  avatar: string;
  score: number;
  streak: number;
  unit: Unit;
  tiebreak: Tiebreak;
}

/** Ranks by score; ties share a rank (1, 1, 3) and are listed by name so every screen shows the same order. */
export function buildBoard(rows: readonly BoardInput[]): BoardRow[] {
  const byName = [...rows].sort(
    (a, b) => a.nickname.localeCompare(b.nickname) || a.id.localeCompare(b.id),
  );
  return rankScores(byName);
}
