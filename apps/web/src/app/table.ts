import {
  type AnswerSpec,
  type AnswerValue,
  parseAnswer,
  type Question,
  questionText,
} from "@getsmartr/core";
import { crossIcon, esc, render, stickerHtml, tickIcon } from "./dom.ts";
import { lang, ui } from "./i18n.ts";
import { teamLocked, teamOf } from "./teams.ts";
import { formatClock, keypadKeys, optionLabel, pressKey } from "./view.ts";

/**
 * The play area of the games the host runs (Fortune, Archipelago, Detectives, Conquest, Tricks). One view of the
 * game, as the host's driver builds it, is drawn the same way in solo practice and in a Brain Arena; each game's own
 * drawing and rules for turning a tap into a move live in `games/screen-<game>.ts`, loaded when that game starts.
 */

export type Action = Record<string, unknown>;
export type Kind = AnswerSpec["kind"];

export interface Person {
  nickname: string;
  avatar: string;
}

/** The five games these screens play; the others that run in rooms bring their own screens. */
export const MATERIAL_GAMES = [
  "fortune",
  "archipelago",
  "detectives",
  "conquest",
  "tricks",
  "tug",
] as const;
export type MaterialGame = (typeof MATERIAL_GAMES)[number];
export const isMaterial = (id: string): id is MaterialGame =>
  (MATERIAL_GAMES as readonly string[]).includes(id);

/** What a kid has typed or picked but not sent yet. It is cleared whenever the game moves on to its next prompt. */
export interface Local {
  typed: string[];
  cur: number;
  kind: Kind;
  signed?: boolean | undefined;
  max: number;
  sel: number[];
  mode: string;
  power: string;
}

export interface PlayCx {
  me: string;
  people: Readonly<Record<string, Person>>;
  local: Local;
  /** A move is on its way to the host; controls stay off until the next view arrives. */
  wait: boolean;
  /** Played by one kid on this page, with nobody else to wait for. */
  alone?: boolean | undefined;
}

export interface Note {
  text: string;
  good: boolean;
}

export interface GameUi {
  /** The identity of the current prompt: typed text is cleared when it changes. */
  key(view: unknown): string;
  play(view: unknown, cx: PlayCx): string;
  /** A game with a page of its own: the whole of it, given the parts every table game shows around `play`. */
  page?(
    view: unknown,
    cx: PlayCx,
    parts: { head: string; squad: string; note: string; body: string },
  ): string;
  /** Turns a tap into the move to send, or null when it only changes what is drawn. */
  act(name: string, el: HTMLElement, view: unknown, cx: PlayCx): Action | null;
  /** What the newest view says about the last move, for the feedback line and the live region. */
  note?(prev: unknown, view: unknown, cx: PlayCx): Note | null;
  /** The part of a table's state every seat may see, for the host's shared screen. */
  pub?(state: unknown): unknown;
  /** The shared drawing of one table from its public part. */
  board?(pub: unknown, seats: readonly string[], people: Readonly<Record<string, Person>>): string;
}

const loaders: Record<string, () => Promise<{ screen: GameUi }>> = {
  fortune: () => import("./games/screen-fortune.ts"),
  archipelago: () => import("./games/screen-archipelago.ts"),
  detectives: () => import("./games/screen-detectives.ts"),
  conquest: () => import("./games/screen-conquest.ts"),
  tricks: () => import("./games/screen-tricks.ts"),
  tug: () => import("./games/tug.ts"),
};
const loaded = new Map<string, Promise<GameUi>>();
/** The game's screen code, fetched once on first use. */
export function loadScreen(game: string): Promise<GameUi> {
  let p = loaded.get(game);
  if (!p) {
    const load = loaders[game];
    if (!load) throw new RangeError(`No screen for ${game}`);
    p = load().then((m) => m.screen);
    loaded.set(game, p);
  }
  return p;
}

export const freshLocal = (): Local => ({
  typed: [""],
  cur: 0,
  kind: "number",
  max: 12,
  sel: [],
  mode: "",
  power: "",
});

/** A question as the kid sees it: the host's view without its answer. */
export interface HiddenQuestion {
  op: string;
  answerKind?: Kind;
  signed?: boolean;
  choices?: string[];
}
export const questionLine = (q: HiddenQuestion): string =>
  questionText(q as unknown as Question, lang());
export const kindOf = (q: HiddenQuestion): Kind =>
  q.answerKind ?? (q.choices ? "choice" : "number");

/** Makes room for `n` answer boxes of one kind, each at most `max` characters, and keeps what was typed. */
export function fields(cx: PlayCx, n: number, kind: Kind, max = 12): void {
  const l = cx.local;
  l.kind = kind;
  l.max = max;
  while (l.typed.length < n) l.typed.push("");
  l.typed.length = n;
  if (l.cur >= n) l.cur = 0;
}

export const typedValue = (cx: PlayCx, i = 0): AnswerValue | null =>
  parseAnswer(cx.local.typed[i] ?? "", cx.local.kind, lang());

/** The answer a tapped tile stands for. */
export const pickValue = (kind: Kind, i: number): AnswerValue =>
  kind === "truefalse" ? i === 1 : i;

/** Tiles for a question that offers choices. */
export function tilesHtml(cx: PlayCx, q: HiddenQuestion): string {
  const labels = q.choices ?? [ui("falseWord"), ui("trueWord")];
  return `<div class="tiles">${labels
    .map(
      (o, i) =>
        `<button class="btn choice" type="button" data-act="pick" data-i="${i}" data-fid="c${i}"${cx.wait ? " disabled" : ""}>${esc(q.choices ? optionLabel(o) : o)}</button>`,
    )
    .join("")}</div>`;
}

/** The keys for the box being typed into, delete, and a submit button that wakes once every box reads as an answer. */
export function keysHtml(cx: PlayCx, ready: boolean, keys?: string[]): string {
  const k = keys ?? keypadKeys(cx.local.kind, lang(), cx.local.signed);
  const off = cx.wait ? " disabled" : "";
  return `<div class="pad">${k
    .map(
      (c) =>
        `<button class="btn" type="button" data-act="key" data-key="${esc(c)}" data-fid="k${c === " " ? "sp" : c}"${off}>${c === " " ? "␣" : esc(c)}</button>`,
    )
    .join(
      "",
    )}<button class="btn" type="button" data-act="delete" data-fid="del" aria-label="${esc(ui("delete"))}"${off}>⌫</button><button class="btn primary" type="button" data-act="submit" data-fid="submit"${ready && !cx.wait ? "" : " disabled"}>${esc(ui("submit"))}</button></div>`;
}

export const typedHtml = (text: string): string =>
  `<output class="typed" aria-label="${esc(ui("answerField"))}">${esc(text === "" ? "?" : text)}</output>`;

/** One answer box: tile or keypad for a question, whichever its kind needs. Returns the markup and whether it is ready to send. */
export function answerHtml(cx: PlayCx, q: HiddenQuestion): string {
  const kind = kindOf(q);
  if (kind === "choice" || kind === "truefalse") return tilesHtml(cx, q);
  fields(cx, 1, kind);
  cx.local.signed = q.signed;
  return `${typedHtml(cx.local.typed[0] ?? "")}${keysHtml(cx, typedValue(cx) !== null)}`;
}

/** The move that sends the single box's answer for an `answer` action, or null while it is not readable. */
export function answerFrom(
  name: string,
  el: HTMLElement,
  q: HiddenQuestion,
  cx: PlayCx,
): AnswerValue | null {
  if (name === "pick") return pickValue(kindOf(q), Number(el.dataset.i));
  if (name === "submit") return typedValue(cx);
  return null;
}

export interface TableSnap {
  view: unknown | null;
  me: string;
  people: Readonly<Record<string, Person>>;
  /** Markup above the game: who is playing, the score and the clock. */
  head: string;
  endsAt: number;
  wait: boolean;
  /** A UI string key for what to say while there is no view yet. */
  idle: string;
  alone?: boolean;
}

export interface TableHooks {
  send(action: Action): void;
  announce(text: string): void;
}

/** Draws one seat of a hosted game and turns its taps into moves. The whole play area is redrawn on every change, which is cheap for a view this small. */
let banner: typeof import("./teams-banner.ts").teamBanner | null = null;

export class TableView {
  #snap: TableSnap | null = null;
  #screen: GameUi | null = null;
  #local = freshLocal();
  #key = "";
  #prev: unknown = null;
  #shown: unknown = null;
  /** The two views the last note came from, so it is written again in the language the page has now. */
  #noted: [unknown, unknown] | null = null;
  #loadFailed = false;

  readonly #root: HTMLElement;
  readonly #game: string;
  readonly #hooks: TableHooks;
  constructor(root: HTMLElement, game: string, hooks: TableHooks) {
    this.#root = root;
    this.#game = game;
    this.#hooks = hooks;
    loadScreen(game).then(
      (s) => {
        this.#screen = s;
        this.#draw();
      },
      () => {
        this.#loadFailed = true;
        this.#draw();
      },
    );
  }

  sync(snap: TableSnap): void {
    this.#snap = snap;
    if (snap.view !== this.#shown) {
      this.#shown = snap.view;
      this.#watch();
    }
    this.#draw();
  }

  /** Called a few times a second: moves the round clock only. */
  tick(now = Date.now()): void {
    const s = this.#snap;
    const el = this.#root.querySelector<HTMLElement>("[data-bind=clock]");
    if (s && el) el.textContent = formatClock(s.endsAt - now);
  }

  #cx(): PlayCx {
    const s = this.#snap as TableSnap;
    return {
      me: s.me,
      people: s.people,
      local: this.#local,
      wait: s.wait || teamLocked(teamOf(s.view)),
      alone: s.alone,
    };
  }

  #watch(): void {
    const s = this.#snap;
    if (!s || !this.#screen || s.view === null) return;
    const team = teamOf(s.view);
    const key = `${this.#screen.key(s.view)}|${team?.need ?? ""}|${JSON.stringify(team?.staged ?? null)}`;
    if (key !== this.#key) {
      this.#key = key;
      this.#local = { ...freshLocal(), typed: [""] };
    }
    if (this.#prev !== null) {
      const note = this.#screen.note?.(this.#prev, s.view, this.#cx()) ?? null;
      if (note) {
        this.#noted = [this.#prev, s.view];
        this.#hooks.announce(note.text);
      }
    }
    this.#prev = s.view;
  }

  #draw(): void {
    const s = this.#snap;
    if (!s) return;
    if (this.#screen && this.#prev === null && s.view !== null) this.#watch();
    const body = this.#loadFailed
      ? `<p class="alert" role="alert">${esc(ui("hostFailed"))}</p>`
      : !this.#screen
        ? `<div class="panel center"><p class="lead" role="status">${esc(ui("loading"))}</p></div>`
        : s.view === null
          ? `<div class="panel center"><h2>${esc(ui(s.idle))}</h2></div>`
          : this.#screen.play(s.view, this.#cx());
    const team = teamOf(s.view);
    // The banner's code and strings load with the first team view, so classes without teams never fetch them.
    const squad = team && banner ? banner(team, s.people) : "";
    if (team && !banner)
      void import("./teams-banner.ts").then((m) => {
        banner = m.teamBanner;
        this.#draw();
      });
    const note = this.#noted && this.#screen?.note?.(...this.#noted, this.#cx());
    const fb = note
      ? `<p class="fb ${note.good ? "good" : "bad"}">${note.good ? tickIcon : crossIcon}<span>${esc(note.text)}</span></p>`
      : "";
    render(
      this.#root,
      s.view !== null && this.#screen?.page
        ? this.#screen.page(s.view, this.#cx(), { head: s.head, squad, note: fb, body })
        : `<div class="play tbl" data-game="${esc(this.#game)}"><div class="statbar">${s.head}</div>${squad}${fb}${body}</div>`,
    );
  }

  /** A tap inside the play area. Returns true when the view used it. */
  act(name: string, el: HTMLElement): boolean {
    const mine = ["key", "delete", "pick", "submit"].includes(name) || name.startsWith("g:");
    const s = this.#snap;
    if (!mine) return false;
    if (!s || !this.#screen || s.view === null || this.#cx().wait) return true;
    if (name === "key") return this.#typeKey(el.dataset.key as string);
    if (name === "delete") return this.#erase();
    const action = this.#screen.act(name, el, s.view, this.#cx());
    if (action) this.#hooks.send(action);
    else this.#draw();
    return true;
  }

  #erase(): boolean {
    const l = this.#local;
    if ((l.typed[l.cur] ?? "") === "" && l.cur > 0) l.cur--;
    l.typed[l.cur] = pressKey(l.typed[l.cur] ?? "", { op: "delete" }, l.kind);
    this.#draw();
    return true;
  }

  #typeKey(key: string): boolean {
    const l = this.#local;
    const cur = l.typed[l.cur] ?? "";
    const next = pressKey(cur, { key }, l.kind, l.signed);
    if (next.length > l.max) return true;
    l.typed[l.cur] = next;
    // A one-character box hands over to the next empty box.
    if (l.max === 1 && next !== cur && l.cur < l.typed.length - 1) l.cur++;
    this.#draw();
    return true;
  }

  /** Hardware keyboard: digits and the decimal key type, Backspace deletes, Enter sends. */
  keydown(ev: KeyboardEvent): void {
    if (!this.#screen || !this.#snap || this.#snap.view === null || this.#cx().wait) return;
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    const target = ev.target as HTMLElement;
    if (ev.key === "Enter") {
      if (target.closest?.("button")) return;
      this.#root.querySelector<HTMLButtonElement>("[data-act=submit]:not(:disabled)")?.click();
    } else if (ev.key === "Backspace") this.#erase();
    else if (ev.key.length === 1 && !target.closest?.("button, input, select")) {
      // Firefox opens its quick find on a slash, which would take the rest of a fraction.
      if (ev.key === "/") ev.preventDefault();
      this.#typeKey(ev.key);
    }
  }
}

/** Who is playing, what the score counts and, in a round, the clock: the strip above every hosted game. */
export function tableHead(o: {
  name: string;
  avatar: string;
  seat: number | string;
  score: number | null;
  unit: string;
  endsAt: number | null;
}): string {
  const clock = o.endsAt
    ? `<span class="chip sun big" role="timer" aria-label="${esc(ui("timeLeft"))}"><span data-bind="clock">${formatClock(o.endsAt - Date.now())}</span></span>`
    : "";
  return `<div class="who">${stickerHtml(o.avatar, o.seat)}<strong class="name">${esc(o.name)}</strong></div><div class="chips"><span class="chip">${esc(ui(`unit.${o.unit}`))} <b>${o.score ?? "–"}</b></span>${clock}</div>`;
}
