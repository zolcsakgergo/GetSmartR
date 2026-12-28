import { type TugPublic, type TugState, tugPublic } from "@getsmartr/core";
import { esc } from "../dom.ts";
import { addStrings, gameName, ui } from "../i18n.ts";
import { classOverlay } from "../sea/class.ts";
import { coverPage, pageButtons } from "../sea/stage.ts";
import { registerSlot, tableCards } from "../slots.ts";
import {
  answerFrom,
  answerHtml,
  type GameUi,
  type HiddenQuestion,
  type Person,
  questionLine,
} from "../table.ts";
import { teamName } from "../teams.ts";
import { tugScene } from "./tug-scene.ts";
import "./tug.css";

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

const chips = (p: TugPublic, label: (id: string) => string, mine?: string) =>
  `<ul class="tug-sides">${p.sides
    .map(
      (s, k) =>
        `<li class="tug-s q${k}${s.id === mine ? " mine" : ""}"><i aria-hidden="true">${MARKS[k]}</i><span class="name">${esc(label(s.id))}</span><b aria-label="${esc(ui("tug.side", { name: label(s.id), n: s.right }))}">${s.right}</b></li>`,
    )
    .join("")}</ul>`;

function line(p: TugPublic, label: (id: string) => string): string {
  const lead = p.knot === 0 ? null : p.knot > 0 ? p.sides[0] : p.sides[1];
  return lead
    ? ui(p.over ? "tug.won" : "tug.leads", { name: label(lead.id), n: Math.abs(p.knot) })
    : ui("tug.level");
}

/** What a scene on the page reads; the screens redraw their markup, the canvas goes on. */
type Shown = { pub: TugPublic; crowd: boolean; label: (id: string) => string };
type Scene = { canvas: HTMLCanvasElement; now: Shown; cheers: boolean; stop(): void };
let scene: Scene | undefined;
/** Gives the page back while a child's game covers it. */
let uncover: (() => void) | undefined;
/** The child asked for the page back; a new rope takes it again. */
let shrunk = false;
/** The open class screen's rope. */
let big: { remove(): void } | undefined;

/** Puts the running canvas where the new markup wants it, and the child's game over the page. */
function mount(now: Shown): void {
  const slot = document.querySelector<HTMLCanvasElement>(".tug canvas");
  if (!slot) return;
  if (scene) {
    scene.now = now;
    if (slot !== scene.canvas) slot.replaceWith(scene.canvas);
  } else {
    const made: Scene = { canvas: slot, now, cheers: false, stop: () => {} };
    scene = made;
    made.stop = tugScene(
      slot,
      // Under the class screen the host's board is out of sight, and drawing it would cost the screen its frames.
      () => (big ? undefined : made.now),
      () => leave(made),
    ).stop;
  }
  scene.canvas.setAttribute("aria-label", line(now.pub, now.label));
  const panel = scene.canvas.closest<HTMLElement>(".tug-page");
  uncover?.();
  uncover = undefined;
  // A child in a room: the host's board has its class screen, and a child alone keeps the scene until they leave it.
  scene.cheers = !!panel && !panel.querySelector("[data-act=stopTable]");
  if (!panel) return;
  if (now.pub.sides.every((s) => !s.right)) shrunk = false;
  // While the teacher is away the board is locked, so the page stays within reach.
  if (!shrunk && !panel.closest("[inert]")) uncover = coverPage(panel);
  buttons(panel);
}

function buttons(panel: HTMLElement): void {
  const full = panel.querySelector(".sea-full") as HTMLButtonElement;
  const fit = panel.querySelector(".sea-shrink") as HTMLButtonElement;
  pageButtons(full, fit, !!uncover);
  fit.onclick = () => {
    shrunk = !!uncover;
    uncover?.();
    uncover = shrunk ? undefined : coverPage(panel);
    if (shrunk && document.fullscreenElement) void document.exitFullscreen();
    buttons(panel);
  };
}

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && uncover)
    scene?.canvas.closest(".tug-page")?.querySelector<HTMLElement>(".sea-shrink")?.click();
});

/** The scene has left the page. A rope just won is shown a little longer: the results follow the last pull at once. */
function leave(left: Scene): void {
  if (scene !== left) return;
  scene = undefined;
  uncover?.();
  uncover = undefined;
  const { pub, label } = left.now;
  if (pub.over && left.cheers) bigRope(() => {}).finish(pub, label);
}

/** The rope as a toy scene: two teams of animals, the knot moving a step for each notch of lead. */
function ropeHtml(
  p: TugPublic,
  people: Readonly<Record<string, Person>>,
  mine?: string,
  stage = "",
): string {
  const label = (id: string) => name(people, id);
  const text = line(p, label);
  // The class sees one animal for each child; a child's own page shows the two teams by three.
  queueMicrotask(() => mount({ pub: p, crowd: !mine, label }));
  return `<figure class="tug ${stage}" aria-label="${esc(ui("tug.rope"))}">${chips(p, label, mine)}<canvas role="img" aria-label="${esc(text)}"></canvas><figcaption role="status">${esc(text)}</figcaption></figure>`;
}

/** How long a won rope stays up over the results. */
const CHEER_MS = 4500;

/** The rope over the whole class screen. */
export function bigRope(shut: () => void) {
  big?.remove();
  let pub: TugPublic | undefined;
  let after: ReturnType<typeof setTimeout> | undefined;
  let stop = () => {};
  const close = () => {
    clearTimeout(after);
    stop();
    over.remove();
    big = undefined;
  };
  const over = classOverlay(ui("tug.rope"), () => {
    close();
    shut();
  });
  over.canvas.closest(".sea-class")?.classList.add("tug-big");
  const sides = document.createElement("div");
  over.canvas.after(sides);
  const view = {
    remove: close,
    update(next: TugPublic, label: (id: string) => string, leftMs: number) {
      if (!pub) stop = tugScene(over.canvas, () => ({ pub: pub as TugPublic, crowd: true })).stop;
      pub = next;
      const html = chips(next, label);
      if (sides.innerHTML !== html) sides.innerHTML = html;
      over.head("", leftMs, line(next, label));
    },
    /** The round is over. */
    finish(last: TugPublic, label: (id: string) => string) {
      view.update(last, label, 0);
      after = setTimeout(close, CHEER_MS);
    },
  };
  big = view;
  return view;
}

/** The class screen as the host runs it for a round, from the table's state. */
export function tugClass(shut: () => void) {
  const view = bigRope(shut);
  let last: TugPublic | undefined;
  return {
    update(seats: { state: unknown }[], _startAt: number, endsAt: number) {
      last = tugPublic(seats[0]?.state as TugState);
      view.update(last, teamName, endsAt - Date.now());
    },
    remove() {
      if (last?.over) view.finish(last, teamName);
      else view.remove();
    },
  };
}

export const screen: GameUi = {
  key: (v) => String((v as View).asked),
  play(view, cx) {
    const v = view as View;
    if (!v.question || v.over)
      return `<div class="panel center"><h2>${esc(ui("tug.over"))}</h2></div>`;
    return `<div class="eq">${esc(questionLine(v.question))}</div>${answerHtml(cx, v.question)}`;
  },
  page(view, cx, { head, squad, note, body }) {
    const v = view as View;
    const act = cx.alone
      ? `<button class="btn sea-act" type="button" data-act="stopTable" data-fid="stop">${esc(ui(v.over || cx.wait ? "seeResults" : "finishGame"))}</button>`
      : "";
    return `<section class="panel sea tug-page tbl" data-game="tug"><div class="sea-hud"><b>${esc(gameName("tug"))}</b><div class="statbar">${head}</div><button type="button" class="sea-full" data-fid="full">⛶</button><button type="button" class="sea-shrink" data-fid="shrink"></button></div>${ropeHtml(v, cx.people, cx.me, "sea-stage")}<div class="sea-panel">${squad}${note || '<p class="tug-gap"></p>'}${body}${act}</div></section>`;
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
