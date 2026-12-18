/**
 * Team play. A team holds one seat of a table game, so the game itself never learns that a seat is several kids:
 * the host lets every member answer, acts for the seat once most of them are right, and lets one member at a time,
 * in rotation, make the team's choice.
 */

export interface Ballot {
  /** The seat's own action this member's answer makes, with the staged choice joined to it. */
  action: Record<string, unknown>;
  right: boolean;
}

export interface TeamRun {
  /** The seat the team holds at its table. */
  id: string;
  members: string[];
  /** The chooser's pending choice (Tricks' cards) while the members answer; null when there is none. */
  staged: Record<string, unknown> | null;
  /** Each member's answer to what the seat needs now. A member answers once; the team's next need clears them. */
  ballots: Record<string, Ballot>;
  /** Choices the team has made, which picks the next chooser. */
  turns: number;
  /** What each member answered over the round, which is theirs to keep whatever the team scores. */
  stats: Record<string, { right: number; wrong: number }>;
}

export const TEAM_ID = (i: number): string => `team${i + 1}`;

/** Most members must be right: for 1, 2, 3, 4 and 5 members that is 1, 2, 2, 3 and 3. */
export const rightNeeded = (members: number): number => Math.floor(members / 2) + 1;

/** The member whose turn it is to choose, skipping a member whose connection dropped. */
export function chooserOf(team: TeamRun, away: Readonly<Record<string, number>>): string {
  const n = team.members.length;
  for (let k = 0; k < n; k++) {
    const id = team.members[(team.turns + k) % n] as string;
    if (away[id] === undefined) return id;
  }
  return team.members[team.turns % n] as string;
}

export type TeamTally = "wait" | "act" | "fail";

/** Whether the ballots settle the seat's move: enough are right, or too many are wrong for enough ever to be. */
export function tally(team: TeamRun): TeamTally {
  const votes = Object.values(team.ballots);
  const right = votes.filter((b) => b.right).length;
  const wrong = votes.length - right;
  const needed = rightNeeded(team.members.length);
  if (right >= needed) return "act";
  return wrong > team.members.length - needed ? "fail" : "wait";
}
