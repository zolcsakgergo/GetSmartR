import { addStrings, ui } from "./i18n.ts";

addStrings(
  {
    "team.name": "Team {n}",
    "team.standings": "Teams",
    setPlay: "Play as",
    playTables: "Tables",
    playTeams: "Teams",
    setTeams: "Number of teams",
    "team.won": "Winner: {name}",
    "team.draw": "A draw: {name}",
  },
  {
    "team.name": "{n}. csapat",
    "team.standings": "Csapatok",
    setPlay: "Játékmód",
    playTables: "Asztalok",
    playTeams: "Csapatok",
    setTeams: "Csapatok száma",
    "team.won": "Győztes: {name}",
    "team.draw": "Döntetlen: {name}",
  },
);

/** What the host adds to a member's view of a team seat. */
export interface TeamInfo {
  id: string;
  members: string[];
  you: string;
  chooser: string;
  need: "direct" | "stage" | "answer" | null;
  staged: Record<string, unknown> | null;
  voted: string[];
  needed: number;
}

type People = Readonly<Record<string, { nickname: string; avatar: string }>>;

export const teamOf = (view: unknown): TeamInfo | null =>
  (view as { team?: TeamInfo } | null)?.team ?? null;

export const teamName = (id: string): string => ui("team.name", { n: id.replace(/\D/g, "") });

/** Which team came first, over the results of a team round; nothing for any other round. */
export function winnerHtml(rows: readonly { rank: number; team?: string | undefined }[]): string {
  const first = [...new Set(rows.flatMap((r) => (r.rank === 1 && r.team ? [r.team] : [])))].sort();
  if (first.length === 0) return "";
  const name = first.map(teamName).join(", ");
  return `<h2 class="winner">${ui(first.length > 1 ? "team.draw" : "team.won", { name })}</h2>`;
}

/** The people map with each team added as one seat, wearing its first member's sticker. */
export function withTeams(
  people: People,
  teams: readonly { id: string; seats: readonly string[] }[] | undefined,
): People {
  if (!teams) return people;
  return {
    ...people,
    ...Object.fromEntries(
      teams.map((t) => [
        t.id,
        { nickname: teamName(t.id), avatar: people[t.seats[0] ?? ""]?.avatar ?? "" },
      ]),
    ),
  };
}

/** True when this member may not act now: a choice is another member's, or their own answer is already in. */
export function teamLocked(team: TeamInfo | null): boolean {
  if (!team) return false;
  if (team.need === "direct" || team.need === "stage") return team.chooser !== team.you;
  return team.need === "answer" && team.voted.includes(team.you);
}
