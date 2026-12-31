import {
  type AnswerValue,
  formatNumber,
  type LegacyGameId,
  parseAnswer,
  type Question,
  questionText,
} from "@getsmartr/core";
import { crossIcon, esc, flameIcon, heartIcon, render, stickerHtml, tickIcon } from "./dom.ts";
import { gameName, lang, ui } from "./i18n.ts";
import { slotHtml } from "./slots.ts";
import { formatClock, inputFor, keypadKeys, optionLabel, pressKey } from "./view.ts";

export interface PlaySnap {
  gameId: string;
  name: string;
  avatar: string;
  seat: number | string;
  stage: "countdown" | "play" | "wait";
  /** Used in the countdown stage: when play begins, in the page's clock. */
  startsAt: number;
  /** When the round's clock reaches zero, and how long it is in all. */
  endsAt: number;
  durationMs: number;
  question: Question | null;
  /** Answers given so far, and what the newest earned. */
  answered: number;
  lastRight: boolean | null;
  /** Null in a room, where only the referee's total is shown and it arrives a moment after the answer. */
  lastPoints: number | null;
  /** Null until the referee's total arrives. */
  score: number | null;
  /** What the score counts: points, or a table game's tokens, squares, missions or cards. */
  unit: string;
  /** A table-game seat whose first board has not arrived, so there is no score or rank to show yet. */
  pending: boolean;
  streak: number;
  right: number;
  target: number;
  lives: number | null;
  livesMax: number;
  pausedUntil: number;
  rank: { rank: number; total: number; tied: boolean } | null;
  /** A UI string key for the wait stage's message. */
  waitKey: string;
  /** Warm-up progress, when this is the solo warm-up. */
  warmup: { n: number; total: number } | null;
}

export interface PlayHooks {
  answer(value: AnswerValue): void;
  announce(text: string): void;
}

const answerText = (q: Question): string => {
  const a = q.answer;
  switch (a.kind) {
    case "number":
      return formatNumber(a.value, lang());
    case "choice":
      return a.options[a.correct] as string;
    case "truefalse":
      return ui(a.value ? "trueWord" : "falseWord");
    case "fraction":
      return `${a.n}/${a.d}`;
    case "ordering":
      return a.order.join(" ");
    case "code":
      return a.digits;
  }
};

const scoreText = (s: PlaySnap): string => (s.pending || s.score === null ? "–" : String(s.score));

/**
 * Draws one kid's play screen. The whole frame is redrawn when the question or stage changes; between those,
 * only the clock, score chips and pause state are updated, so focus and typed digits stay put.
 */
export class PlayView {
  #snap: PlaySnap | null = null;
  #frame = "";
  #typed = "";
  #seen = 0;
  #shown: Question | null = null;
  #fb: { right: boolean; points: number | null; asked: Question } | null = null;

  readonly #root: HTMLElement;
  readonly #hooks: PlayHooks;
  constructor(root: HTMLElement, hooks: PlayHooks) {
    this.#root = root;
    this.#hooks = hooks;
  }

  sync(snap: PlaySnap): void {
    const previous = this.#snap;
    this.#snap = snap;
    if (!previous || snap.answered < this.#seen) this.#seen = snap.answered;
    if (snap.answered > this.#seen && this.#shown) {
      this.#seen = snap.answered;
      const right = snap.lastRight === true;
      this.#fb = { right, points: snap.lastPoints, asked: this.#shown };
      this.#hooks.announce(this.#fbText());
    }
    const key = `${lang()}|${snap.stage}|${snap.question?.index ?? "-"}|${snap.waitKey}|${snap.unit}|${snap.pending}`;
    if (key !== this.#frame) {
      this.#frame = key;
      // A language change redraws the same question: what is half typed stays, with that language's decimal mark.
      this.#typed =
        snap.question?.index === this.#shown?.index
          ? this.#typed.replace(/[.,]/, lang() === "hu" ? "," : ".")
          : "";
      this.#shown = snap.question;
      render(this.#root, this.#html(snap));
    }
    this.tick();
  }

  /** Called a few times a second: moves the clock and releases the answer buttons after a wrong-answer pause. */
  tick(now = Date.now()): void {
    const s = this.#snap;
    if (!s) return;
    const set = (bind: string, text: string) => {
      const el = this.#root.querySelector<HTMLElement>(`[data-bind="${bind}"]`);
      if (el && el.textContent !== text) el.textContent = text;
    };
    if (s.stage === "countdown") {
      const n = Math.max(1, Math.ceil((s.startsAt - now) / 1000));
      set("count", String(n));
      return;
    }
    const left = Math.max(0, s.endsAt - now);
    set("clock", formatClock(left));
    set("score", scoreText(s));
    set("streak", String(s.streak));
    set("right", `${s.right} / ${s.target}`);
    if (s.rank) set("rank", this.#rankText(s));
    const bar = this.#root.querySelector<HTMLElement>("[data-bar]");
    if (bar) {
      const fraction = s.warmup
        ? (s.warmup.n - 1) / s.warmup.total
        : s.gameId === "race"
          ? s.right / s.target
          : s.gameId === "sprint"
            ? left / s.durationMs
            : 0;
      bar.style.width = `${Math.round(Math.min(1, Math.max(0, fraction)) * 100)}%`;
    }
    const paused = now < s.pausedUntil;
    this.#root.querySelector(".answers")?.toggleAttribute("data-paused", paused);
    for (const b of this.#root.querySelectorAll<HTMLButtonElement>(".answers button")) {
      if (b.dataset.keep === undefined) b.disabled = paused;
    }
    const pauseNote = this.#root.querySelector<HTMLElement>("[data-bind=pause]");
    if (pauseNote) pauseNote.hidden = !paused;
    this.#syncSubmit();
  }

  /** Written when shown, so a language change rewrites it. */
  #fbText(): string {
    const f = this.#fb;
    if (!f) return "";
    return f.right
      ? `${ui("right")}${f.points === null ? "" : ` ${ui("plusPoints", { n: f.points })}`}`
      : ui("wrong", { answer: answerText(f.asked) });
  }

  #rankText(s: PlaySnap): string {
    const r = s.rank;
    if (!r) return "";
    return ui(r.tied ? "placeTied" : "place", { rank: r.rank, total: r.total });
  }

  #syncSubmit(): void {
    const submit = this.#root.querySelector<HTMLButtonElement>("[data-act=submit]");
    const s = this.#snap;
    if (!submit || !s?.question) return;
    submit.disabled =
      Date.now() < s.pausedUntil ||
      parseAnswer(this.#typed, s.question.answer.kind, lang()) === null;
    const out = this.#root.querySelector<HTMLElement>("[data-bind=typed]");
    if (out) out.textContent = this.#typed === "" ? "?" : this.#typed;
  }

  /** Clicks inside the answer area. Returns true when the view used the click. */
  act(name: string, el: HTMLElement): boolean {
    const s = this.#snap;
    const q = s?.question;
    if (!s || !q || Date.now() < s.pausedUntil) return false;
    if (name === "choice") {
      const i = Number(el.dataset.i);
      this.#hooks.answer(q.answer.kind === "truefalse" ? i === 1 : i);
      return true;
    }
    if (name === "key") {
      this.#typed = pressKey(
        this.#typed,
        { key: el.dataset.key as string },
        q.answer.kind,
        q.signed,
      );
      this.#syncSubmit();
      return true;
    }
    if (name === "delete" || name === "clear") {
      this.#typed = pressKey(this.#typed, { op: name }, q.answer.kind);
      this.#syncSubmit();
      return true;
    }
    if (name === "submit") return this.#submit();
    return false;
  }

  /** Hardware keyboard: digits and the decimal key type, Backspace deletes, Enter answers. */
  key(ev: KeyboardEvent): void {
    const s = this.#snap;
    const q = s?.question;
    if (!s || !q || s.stage !== "play" || inputFor(q.answer) !== "keypad") return;
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.key === "Backspace")
      this.#typed = pressKey(this.#typed, { op: "delete" }, q.answer.kind);
    else if (ev.key === "Enter" && !(ev.target as HTMLElement).closest("button")) this.#submit();
    else if (ev.key.length === 1)
      this.#typed = pressKey(this.#typed, { key: ev.key }, q.answer.kind, q.signed);
    else return;
    this.#syncSubmit();
  }

  #submit(): boolean {
    const q = this.#snap?.question;
    if (!q) return false;
    const value = parseAnswer(this.#typed, q.answer.kind, lang());
    if (value === null) return false;
    this.#hooks.answer(value);
    return true;
  }

  #html(s: PlaySnap): string {
    const who = `<div class="who">${stickerHtml(s.avatar, s.seat)}<strong class="name">${esc(s.name)}</strong></div>`;
    if (s.stage === "countdown") {
      return `<div class="play">${who}<div class="panel center"><h2>${esc(ui("getReady"))}</h2><p class="count" data-bind="count" aria-hidden="true">3</p><p class="sr">${esc(ui("startsIn", { n: Math.ceil(Math.max(0, s.startsAt - Date.now()) / 1000) }))}</p></div></div>`;
    }
    const stats = `<div class="chips"><span class="chip sun">${flameIcon}<span class="sr">${esc(ui("streak"))}</span><b data-bind="streak">${s.streak}</b></span><span class="chip">${esc(s.unit === "points" ? ui("points") : ui(`unit.${s.unit}`))} <b data-bind="score">${scoreText(s)}</b></span></div>`;
    const head = `<div class="statbar">${who}${stats}</div>`;
    if (s.stage === "wait" || !s.question) {
      return `<div class="play">${head}<div class="panel center"><h2>${esc(ui(s.waitKey))}</h2>${this.#clockRow(s)}${s.rank ? `<p class="rank" data-bind="rank">${esc(this.#rankText(s))}</p>` : ""}</div></div>`;
    }
    const q = s.question;
    const n = s.warmup ? s.warmup.n : q.index + 1;
    const kind = s.warmup
      ? ui("warmupCount", { n: s.warmup.n, total: s.warmup.total })
      : ui("gameKind", { game: gameName(s.gameId), n });
    const pad = inputFor(q.answer) === "choice" ? this.#tiles(q) : this.#keypad(q);
    const fb = this.#fb
      ? `<p class="fb ${this.#fb.right ? "good" : "bad"}">${this.#fb.right ? tickIcon : crossIcon}<span>${esc(this.#fbText())}</span></p>`
      : `<p class="fb"></p>`;
    return `<div class="play" data-game="${s.gameId}">${head}${this.#clockRow(s)}${s.rank ? `<p class="rank" data-bind="rank">${esc(this.#rankText(s))}</p>` : ""}<div class="qa"><div class="qside"><p class="kind">${esc(kind)}</p><div class="panel qcard"><div class="eq" data-q="${q.skillId}" aria-label="${esc(questionText(q, lang()))}">${esc(questionText(q, lang()))}</div></div>${fb}<p class="hint" data-bind="pause" hidden>${esc(ui("wrongPause"))}</p></div><div class="answers"><h2 class="sr">${esc(ui(inputFor(q.answer) === "choice" ? "pickAnswer" : "typeAnswer"))}</h2>${pad}</div></div>${slotHtml("actions", { gameId: s.gameId, rows: [] })}</div>`;
  }

  #clockRow(s: PlaySnap): string {
    if (s.warmup) {
      const text = ui("warmupCount", { n: s.warmup.n, total: s.warmup.total });
      return `<div class="clockrow"><div class="timer grow" role="img" aria-label="${esc(text)}"><span data-bar></span></div><b class="clock-text">${s.warmup.n} / ${s.warmup.total}</b></div>`;
    }
    const label =
      s.gameId === "race"
        ? ui("progress", { n: s.right, total: s.target })
        : s.gameId === "survival"
          ? ui("livesLeft", { n: s.lives ?? 0, total: s.livesMax })
          : ui("timeLeft");
    const lives =
      s.gameId === "survival"
        ? `<span class="hearts" role="img" aria-label="${esc(ui("livesLeft", { n: s.lives ?? 0, total: s.livesMax }))}">${Array.from({ length: s.livesMax }, (_, i) => heartIcon(i >= (s.lives ?? 0))).join("")}</span>`
        : `<div class="timer grow" role="img" aria-label="${esc(label)}"><span data-bar></span></div>`;
    const race =
      s.gameId === "race"
        ? `<b class="clock-text" data-bind="right">${s.right} / ${s.target}</b>`
        : "";
    return `<div class="clockrow">${lives}${race}<strong class="clock-text" data-bind="clock" role="timer" aria-label="${esc(ui("timeLeft"))}">${formatClock(s.endsAt - Date.now())}</strong></div>`;
  }

  #tiles(q: Question): string {
    const a = q.answer;
    const options = a.kind === "choice" ? a.options : [ui("falseWord"), ui("trueWord")];
    const labels = a.kind === "choice" ? a.options.map(optionLabel) : options;
    return `<div class="tiles">${options
      .map(
        (o, i) =>
          `<button class="btn choice" type="button" data-act="choice" data-i="${i}" data-fid="c${i}" aria-label="${esc(labels[i] as string)}">${esc(o)}</button>`,
      )
      .join("")}</div>`;
  }

  #keypad(q: Question): string {
    return `<output class="typed" data-bind="typed" aria-label="${esc(ui("answerField"))}">?</output><div class="pad">${keypadKeys(
      q.answer.kind,
      lang(),
      q.signed,
    )
      .map(
        (k) =>
          `<button class="btn" type="button" data-act="key" data-key="${esc(k)}" data-fid="k${k === " " ? "sp" : k}">${k === " " ? "␣" : esc(k)}</button>`,
      )
      .join(
        "",
      )}<button class="btn" type="button" data-act="delete" data-fid="del" aria-label="${esc(ui("delete"))}">⌫</button><button class="btn primary" type="button" data-act="submit" data-fid="submit" data-keep disabled>${esc(ui("submit"))}</button></div>`;
  }
}
