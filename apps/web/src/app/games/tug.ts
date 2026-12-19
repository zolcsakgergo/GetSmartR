import { TUG_NOTCHES, type TugPublic, type TugState, tugPublic } from "@getsmartr/core";
import { esc } from "../dom.ts";
import { addStrings, ui } from "../i18n.ts";
import { registerSlot, tableCards } from "../slots.ts";
import {
  answerFrom,
  answerHtml,
  type GameUi,
  type HiddenQuestion,
  type Person,
  questionLine,
} from "../table.ts";

addStrings(
  {
    "tug.rope": "The rope",
    "tug.level": "The rope is level.",
    "tug.leads": "{name} leads by {n}.",
    "tug.won": "{name} pulled the rope all the way over!",
    "tug.pulled": "Pulled! Next question.",
    "tug.missed": "Not that one. Next question.",
    "tug.over": "The rope is won. Wait for the results.",
    "tug.side": "{name}: {n} right answers",
  },
  {
    "tug.rope": "A kötél",
    "tug.level": "A kötél középen áll.",
    "tug.leads": "{name} {n} jeggyel vezet.",
    "tug.won": "{name} áthúzta a kötelet!",
    "tug.pulled": "Húztál! Jön a következő kérdés.",
    "tug.missed": "Nem az volt. Jön a következő kérdés.",
    "tug.over": "A kötél eldőlt. Várd meg az eredményt.",
    "tug.side": "{name}: {n} jó válasz",
  },
);

interface View extends TugPublic {
  you: { right: number; wrong: number };
  question: HiddenQuestion | null;
  asked: number;
}

const name = (people: Readonly<Record<string, Person>>, id: string) => people[id]?.nickname ?? id;
const MARKS = ["●", "■"];

/** The rope as a drawing: the knot sits one tick from the middle for each notch of lead, and the posts are the win. */
function ropeHtml(p: TugPublic, people: Readonly<Record<string, Person>>, mine?: string): string {
  const [a, b] = p.sides;
  const lead = p.knot === 0 ? null : p.knot > 0 ? a : b;
  const text = lead
    ? ui(p.over ? "tug.won" : "tug.leads", { name: name(people, lead.id), n: Math.abs(p.knot) })
    : ui("tug.level");
  const ticks = Array.from({ length: 2 * TUG_NOTCHES + 1 }, (_, i) => {
    const x = 10 + i * 10;
    return `<line x1="${x}" y1="${i % 5 === 0 ? 12 : 17}" x2="${x}" y2="${i % 5 === 0 ? 38 : 33}" />`;
  }).join("");
  const side = (s: TugPublic["sides"][number] | undefined, k: number) =>
    s
      ? `<li class="tug-s q${k}${s.id === mine ? " mine" : ""}"><i aria-hidden="true">${MARKS[k]}</i><span class="name">${esc(name(people, s.id))}</span><b aria-label="${esc(ui("tug.side", { name: name(people, s.id), n: s.right }))}">${s.right}</b></li>`
      : "";
  return `<figure class="tug" aria-label="${esc(ui("tug.rope"))}"><ul class="tug-sides">${side(a, 0)}${side(b, 1)}</ul><svg viewBox="0 0 220 50" role="img" aria-label="${esc(text)}"><g class="tug-ticks">${ticks}</g><line class="tug-line" x1="10" y1="25" x2="210" y2="25" /><circle class="tug-post q0" cx="10" cy="25" r="7" /><rect class="tug-post q1" x="203" y="18" width="14" height="14" /><circle class="tug-knot" cx="${110 - p.knot * 10}" cy="25" r="9" /></svg><figcaption role="status">${esc(text)}</figcaption></figure>`;
}

export const screen: GameUi = {
  key: (v) => String((v as View).asked),
  play(view, cx) {
    const v = view as View;
    const rope = ropeHtml(v, cx.people, cx.me);
    if (!v.question || v.over)
      return `${rope}<div class="panel center"><h2>${esc(ui("tug.over"))}</h2></div>`;
    return `${rope}<div class="panel qcard"><div class="eq">${esc(
      questionLine(v.question),
    )}</div></div>${answerHtml(cx, v.question)}`;
  },
  act(name, el, view, cx) {
    const v = view as View;
    if (!v.question) return null;
    const value = answerFrom(name, el, v.question, cx);
    return value === null ? null : { kind: "answer", value };
  },
  note(prev, view) {
    const a = prev as View;
    const b = view as View;
    if (b.you.right > a.you.right) return { good: true, text: ui("tug.pulled") };
    if (b.you.wrong > a.you.wrong) return { good: false, text: ui("tug.missed") };
    return null;
  },
  pub: (state) => tugPublic(state as TugState),
  board: (pub, _seats, people) => ropeHtml(pub as TugPublic, people),
};

registerSlot(
  "tug",
  "table",
  tableCards(
    (pub, seats, people) => screen.board?.(pub, seats, people) ?? "",
    () => ui("tug.rope"),
  ),
);
