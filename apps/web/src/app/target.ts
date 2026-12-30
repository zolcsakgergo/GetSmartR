import {
  actTarget,
  defaultCatalog,
  evalTarget,
  initTarget,
  type Learner,
  newLearner,
  nextTarget,
  TARGET_ROUNDS,
  type TargetAction,
  type TargetOp,
  type TargetState,
  targetText,
} from "@getsmartr/core";
import { randomToken } from "@getsmartr/rooms";
import { esc, render } from "./dom.ts";
import { homeScreen } from "./home.ts";
import { gameName, lang, scored, ui } from "./i18n.ts";
import { avatarSeat } from "./identity.ts";
import { finished } from "./picker.ts";
import { againHtml, resultsHtml } from "./results.ts";
import type { Ctx, Screen } from "./screen.ts";

/** What the screen shows of a round, from the engine when playing alone and from the host's view in a room. */
export interface TargetSnap {
  tiles: number[];
  target: number;
  round: number;
  stars: number;
  last: { value: number; stars: number; solution: string } | null;
}

const TEXT = {
  en: {
    goal: "Target: {n}",
    round: "Round {n} of {total}",
    undo: "Undo",
    last: "You made {v}: +{n}. One way: {s}",
  },
  hu: {
    goal: "Cél: {n}",
    round: "{n}. kör / {total}",
    undo: "Vissza",
    last: "Ennyi lett: {v}: +{n}. Egy megoldás: {s}",
  },
};
/** This screen's own words live in its chunk, so the first load does not carry them. */
const say = (key: keyof (typeof TEXT)["en"], vars: Record<string, string | number> = {}): string =>
  TEXT[lang()][key].replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k]));

/** How the last round went: what the tiles made, the stars for it and a way to hit the target. */
const lastRound = (r: NonNullable<TargetSnap["last"]>): string =>
  esc(say("last", { v: r.value, n: scored(r.stars, "stars"), s: r.solution }));

const SIGNS: Record<TargetOp, string> = { "+": "+", "-": "−", "*": "×", "/": "÷" };

/** Draws a round and builds the kid's expression tile by tile: a tile, a sign, a tile, until every tile is used. */
export class TargetView {
  #order: number[] = [];
  #ops: TargetOp[] = [];
  #snap: TargetSnap | null = null;
  #frame = "";

  readonly #root: HTMLElement;
  readonly #send: (action: Record<string, unknown>) => void;
  constructor(root: HTMLElement, send: (action: Record<string, unknown>) => void) {
    this.#root = root;
    this.#send = send;
    // The view takes its own clicks, so a screen that hosts it needs no hook for them.
    root.addEventListener("click", (e) => {
      const el = (e.target as Element).closest<HTMLElement>("[data-act]");
      if (el) this.act(el.dataset.act as string, el);
    });
  }

  show(snap: TargetSnap): void {
    this.#snap = snap;
    const round = `${snap.round}|${snap.tiles.join(",")}`;
    const key = `${lang()}|${round}`;
    if (key === this.#frame) return;
    // The same round in another language keeps the sum half built.
    if (!this.#frame.endsWith(`|${round}`)) {
      this.#order = [];
      this.#ops = [];
    }
    this.#frame = key;
    this.#draw();
  }

  /** The host's view of a seat: a round to play, or the stars once the five rounds are done. */
  sync(view: Record<string, unknown> | null | undefined): void {
    if (!view) return;
    const v = view as unknown as TargetSnap & {
      step: { kind: string; tiles: number[]; target: number };
    };
    if (v.step.kind === "round") this.show({ ...v, tiles: v.step.tiles, target: v.step.target });
    else
      render(
        this.#root,
        `<div class="panel center"><h2>${esc(ui("roundOver"))}</h2><p class="bigscore"><b>${v.stars}</b> ${esc(ui("unit.stars", { n: v.stars }))}</p></div>`,
      );
  }

  #text(): string {
    const s = this.#snap as TargetSnap;
    return this.#order.length ? targetText(s.tiles, this.#order, this.#ops) : "?";
  }

  #draw(): void {
    const s = this.#snap as TargetSnap;
    const n = s.tiles.length;
    const nextTile = this.#order.length === this.#ops.length;
    const live = this.#order.length === n ? evalTarget(s.tiles, this.#order, this.#ops) : null;
    const tiles = s.tiles
      .map(
        (t, i) =>
          `<button class="btn choice" type="button" data-act="tile" data-i="${i}" data-fid="t${i}"${nextTile && !this.#order.includes(i) ? "" : " disabled"}>${t}</button>`,
      )
      .join("");
    const signs = (Object.keys(SIGNS) as TargetOp[])
      .map(
        (o) =>
          `<button class="btn" type="button" data-act="sign" data-op="${o}" data-fid="o${o}"${!nextTile && this.#order.length < n ? "" : " disabled"}>${SIGNS[o]}</button>`,
      )
      .join("");
    const last = s.last
      ? `<p class="fb ${s.last.stars === 3 ? "good" : ""}">${lastRound(s.last)}</p>`
      : `<p class="fb"></p>`;
    render(
      this.#root,
      `<div class="play" data-game="target"><div class="statbar"><div class="chips"><span class="chip sun">★ <b>${s.stars}</b></span><span class="chip">${esc(say("round", { n: Math.min(s.round + 1, TARGET_ROUNDS), total: TARGET_ROUNDS }))}</span></div></div><div class="qa"><div class="qside"><p class="kind">${esc(gameName("target"))}</p><div class="panel qcard"><div class="eq">${esc(say("goal", { n: s.target }))}</div></div><output class="typed" data-fid="expr" aria-live="polite">${esc(this.#text())}${live === null ? "" : ` = ${live}`}</output>${last}</div><div class="answers tgt"><div class="tiles">${tiles}</div><div class="tiles">${signs}</div><div class="tiles"><button class="btn" type="button" data-act="undo" data-fid="undo"${this.#order.length ? "" : " disabled"}>${esc(say("undo"))}</button><button class="btn primary" type="button" data-act="go" data-fid="go"${live === null ? " disabled" : ""}>${esc(ui("submit"))}</button></div></div></div></div>`,
    );
  }

  /** Returns true when the click was this view's. */
  act(name: string, el: HTMLElement): boolean {
    if (!this.#snap) return false;
    if (name === "tile" && this.#order.length === this.#ops.length)
      this.#order.push(Number(el.dataset.i));
    else if (name === "sign" && this.#order.length > this.#ops.length)
      this.#ops.push(el.dataset.op as TargetOp);
    else if (name === "undo") {
      if (this.#ops.length === this.#order.length - 1) this.#order.pop();
      else this.#ops.pop();
    } else if (name === "go") {
      if (this.#order.length !== this.#snap.tiles.length) return true;
      const order = this.#order;
      const ops = this.#ops;
      this.#order = [];
      this.#ops = [];
      this.#send({ kind: "answer", order, ops });
      return true;
    } else return false;
    this.#draw();
    return true;
  }
}

/** Solo Hit the Target: five rounds at the kid's own level, then the stars. */
export function targetSoloScreen(ctx: Ctx): Screen {
  let state: TargetState = start();
  const save = () => ctx.memory.set("learner", state.learner);
  let shownAt = Date.now();
  let view: TargetView | null = null;

  function start(): TargetState {
    return initTarget({
      gameId: "target",
      catalog: defaultCatalog,
      seed: randomToken(8),
      playerId: "solo",
      mode: "own-level",
      skillIds: ["expr.steps"],
      learner: (ctx.memory.get("learner") as Learner | undefined) ?? newLearner(),
    });
  }

  function snap(): TargetSnap {
    const step = nextTarget(state);
    return {
      tiles: step.kind === "round" ? step.round.tiles : [],
      target: step.kind === "round" ? step.round.target : 0,
      round: state.round,
      stars: state.stars,
      last: state.last,
    };
  }

  function draw(): void {
    if (nextTarget(state).kind === "done") {
      const me = ctx.me();
      render(
        ctx.root,
        `<div class="narrow stack"><h1>${esc(ui("results"))}</h1>${resultsHtml({ name: me.nickname, avatar: me.avatar, seat: avatarSeat(me.avatar), score: state.stars, unit: "stars", right: state.exact, wrong: TARGET_ROUNDS - state.exact, bestStreak: 0, fastestRightMs: null })}<p class="fb">${lastRound(state.last as NonNullable<typeof state.last>)}</p>${finished(ctx, "target")}${againHtml()}</div>`,
      );
      view = null;
      return;
    }
    if (view && ctx.root.querySelector("[data-play]")) {
      view.show(snap());
      return;
    }
    render(ctx.root, `<div data-play></div>`);
    view = new TargetView(ctx.root.querySelector("[data-play]") as HTMLElement, (action) => {
      state = actTarget(state, action as unknown as TargetAction, Date.now() - shownAt);
      shownAt = Date.now();
      save();
      if (nextTarget(state).kind === "done") {
        scrollTo(0, 0);
        draw();
      } else view?.show(snap());
    });
    view.show(snap());
  }

  return {
    busy: () => nextTarget(state).kind !== "done",
    render: draw,
    act(name) {
      if (name === "again") {
        state = start();
        shownAt = Date.now();
        scrollTo(0, 0);
        draw();
      } else if (name === "home") ctx.go(homeScreen);
    },
    solo: true,
    destroy() {},
  };
}
