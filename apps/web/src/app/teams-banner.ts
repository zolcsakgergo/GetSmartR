import { esc, stickerHtml } from "./dom.ts";
import { addStrings, ui } from "./i18n.ts";
import { type TeamInfo, teamName } from "./teams.ts";

type People = Readonly<Record<string, { nickname: string; avatar: string }>>;

addStrings(
  {
    "team.members": "Team members",
    "team.chooser": "chooses",
    "team.answeredTag": "answered",
    "team.youChoose": "You choose for the team.",
    "team.chooses": "{name} chooses for the team.",
    "team.answerNow": "Everyone answers. The team moves when {needed} of you are right.",
    "tricks.pickTeam": "Pick these cards",
    "tricks.teamAnswer": "Your team plays this card. Answer it.",
    "team.answered": "Your answer is in ({n} of {total} answered). Waiting for your team.",
  },
  {
    "team.members": "A csapat tagjai",
    "team.chooser": "dönt",
    "team.answeredTag": "válaszolt",
    "team.youChoose": "Te döntesz a csapat nevében.",
    "team.chooses": "{name} dönt a csapat nevében.",
    "team.answerNow": "Mindenki válaszol. A csapat lép, ha közületek {needed} jól válaszol.",
    "tricks.pickTeam": "Kártyák kiválasztása",
    "tricks.teamAnswer": "A csapat ezt a kártyát játssza ki. Válaszolj rá.",
    "team.answered": "A válaszod megvan ({n}/{total} válaszolt). Várunk a csapatra.",
  },
);

/** Who is on the team, who chooses and who has answered, with a line on what the team needs now. */
export function teamBanner(team: TeamInfo, people: People): string {
  const name = (id: string) => people[id]?.nickname ?? id;
  const status =
    team.need === "direct" || team.need === "stage"
      ? team.chooser === team.you
        ? ui("team.youChoose")
        : ui("team.chooses", { name: name(team.chooser) })
      : team.need === "answer"
        ? team.voted.includes(team.you)
          ? ui("team.answered", { n: team.voted.length, total: team.members.length })
          : ui("team.answerNow", { needed: team.needed })
        : "";
  const items = team.members
    .map((id) => {
      const tag =
        team.need === "answer"
          ? team.voted.includes(id)
            ? ` <small>${esc(ui("team.answeredTag"))}</small>`
            : ""
          : team.chooser === id && team.need
            ? ` <small>${esc(ui("team.chooser"))}</small>`
            : "";
      return `<li class="${id === team.you ? "own" : ""}">${people[id] ? stickerHtml(people[id]?.avatar ?? "", id) : ""}<span class="name">${esc(name(id))}${id === team.you ? ` <small>(${esc(ui("you"))})</small>` : ""}${tag}</span></li>`;
    })
    .join("");
  return `<section class="panel teamcard" aria-label="${esc(ui("team.members"))}"><h2>${esc(teamName(team.id))}</h2><ul class="crowd">${items}</ul>${status ? `<p class="hint" role="status">${esc(status)}</p>` : ""}</section>`;
}
