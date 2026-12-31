import { type Catalog, defaultCatalog } from "@getsmartr/core";
import { type GameDriver, loadGame } from "@getsmartr/rooms";
import { balanceCrowd, balanceScene, type Kid } from "./balance-scene.ts";
import { esc, render } from "./dom.ts";
import { homeScreen } from "./home.ts";
import { addStrings, gameName, lang, ui } from "./i18n.ts";
import { avatarSeat } from "./identity.ts";
import { finished } from "./picker.ts";
import { againHtml, resultsHtml } from "./results.ts";
import type { Ctx, Screen } from "./screen.ts";
import { classOverlay } from "./sea/class.ts";
import { pageHold } from "./sea/stage.ts";
import "./balance.css";

// The words only this screen uses travel with it, so the page's first load stays under its limit.
addStrings(
  {
    "balance.round": "Scale {n} of 10",
    "balance.q": "Put a number in the box so both sides weigh the same.",
    "balance.heavy": "Too heavy. Try a smaller number.",
    "balance.light": "Too light. Try a bigger number.",
    "balance.level": "Level! The scale balances.",
    "balance.next": "Next scale",
    "balance.finish": "See results",
    "balance.done": "All ten scales done.",
    "balance.box": "your number",
    "balance.minus": "Minus sign",
    "balance.left": "Left pan",
    "balance.right": "Right pan",
  },
  {
    "balance.round": "{n}. mérleg a 10-ből",
    "balance.q": "Írj egy számot a dobozba, hogy mindkét oldal ugyanannyit nyomjon.",
    "balance.heavy": "Túl nehéz. Próbálj kisebb számot.",
    "balance.light": "Túl könnyű. Próbálj nagyobb számot.",
    "balance.level": "Egyensúlyban! A mérleg vízszintes.",
    "balance.next": "Következő mérleg",
    "balance.finish": "Eredmények",
    "balance.done": "Mind a tíz mérleg kész.",
    "balance.box": "a számod",
    "balance.minus": "Mínuszjel",
    "balance.left": "Bal serpenyő",
    "balance.right": "Jobb serpenyő",
  },
);

/** What the host's Balance Scales view tells one kid; the answer is never in it. */
export interface BalanceData {
  round: number;
  factor: number;
  addend: number;
  target: number;
  guess: number | null;
  attempts: number;
  balanced: number;
  points: number;
  /** Which way the left pan went for the last try: 1 heavy, -1 light, 0 level, null before any try. */
  direction: 1 | -1 | 0 | null;
  done: boolean;
}

export interface BalanceHooks {
  act(action: { kind: "try"; value: number } | { kind: "next" }): void;
  announce(text: string): void;
}

const sum = (b: BalanceData, shown: string): string =>
  `${b.factor === 1 ? "" : `${b.factor} × `}${shown}${b.addend ? ` + ${b.addend}` : ""}`;

/** A child's scales over the page. */
const page = pageHold();

/** One kid's Balance Scales screen: the same markup alone and in an arena, fed by the driver's view. */
export class BalanceView {
  #typed = "";
  #data: BalanceData | null = null;
  #frame = "";
  /** Kept across redraws, so the beam swings on from where it was. */
  #art: HTMLCanvasElement | null = null;

  readonly #root: HTMLElement;
  readonly #hooks: BalanceHooks;
  constructor(root: HTMLElement, hooks: BalanceHooks) {
    this.#root = root;
    this.#hooks = hooks;
  }

  sync(b: BalanceData): void {
    const was = this.#data;
    this.#data = b;
    const round = `${b.round}|${b.guess}|${b.attempts}|${b.done}`;
    const key = `${lang()}|${round}`;
    if (key === this.#frame) return;
    // The same try in another language keeps the digits typed so far.
    if (!this.#frame.endsWith(`|${round}`)) {
      this.#typed = "";
      if (!b.round && !b.attempts) page.renew();
    }
    this.#frame = key;
    render(this.#root, this.#html(b));
    this.#mount();
    if (b.guess !== null && (was?.attempts !== b.attempts || was.round !== b.round))
      this.#hooks.announce(
        ui(
          b.direction === 0
            ? "balance.level"
            : b.direction === 1
              ? "balance.heavy"
              : "balance.light",
        ),
      );
    this.#submitState();
  }

  /** Puts the scene where the new markup wants it, and the game over the page. */
  #mount(): void {
    const slot = this.#root.querySelector("canvas");
    if (!slot) return;
    if (this.#art) slot.replaceWith(this.#art);
    else {
      this.#art = slot;
      balanceScene(
        slot,
        () => {
          const b = this.#data as BalanceData;
          return { ...b, shown: this.#typed || String(b.guess ?? "?"), ask: sum(b, "▢") };
        },
        () => {
          // A screen made anew has covered the page itself by now.
          if (!document.querySelector(".bal")) page.give();
        },
      );
    }
    page.take(this.#root.querySelector(".sea") as HTMLElement);
  }

  #submitState(): void {
    const b = this.#data;
    const go = this.#root.querySelector<HTMLButtonElement>("[data-act=submit]");
    if (go) go.disabled = !/^-?\d+$/.test(this.#typed);
    const box = this.#root.querySelector<HTMLElement>("[data-bind=typed]");
    if (box) box.textContent = this.#typed || (b?.direction === 0 ? String(b.guess) : "?");
    if (!b) return;
    const [left, right] = this.#root.querySelectorAll("[data-pan]");
    const held = sum(b, this.#typed || String(b.guess ?? "▢"));
    left?.setAttribute("aria-label", `${ui("balance.left")}: ${held}`);
    right?.setAttribute("aria-label", `${ui("balance.right")}: ${b.target}`);
  }

  act(name: string, key = ""): boolean {
    const b = this.#data;
    if (!b || b.done) return false;
    if (name === "key")
      this.#typed = (this.#typed + key).slice(0, 4).replace(/^(-?)0+(?=\d)/, "$1");
    else if (name === "delete") this.#typed = this.#typed.slice(0, -1);
    else if (name === "submit") {
      if (!/^-?\d+$/.test(this.#typed)) return true;
      this.#hooks.act({ kind: "try", value: Number(this.#typed) });
      this.#typed = "";
    } else if (name === "next") this.#hooks.act({ kind: "next" });
    else return false;
    this.#submitState();
    return true;
  }

  key(ev: KeyboardEvent): void {
    if (ev.ctrlKey || ev.metaKey || ev.altKey || !this.#data || this.#data.done) return;
    const level = this.#data.direction === 0;
    if (/^[0-9-]$/.test(ev.key) && !level) this.act("key", ev.key);
    else if (ev.key === "Backspace") this.act("delete");
    else if (ev.key === "Enter" && !(ev.target as HTMLElement).closest("button"))
      this.act(level ? "next" : "submit");
  }

  #html(b: BalanceData): string {
    if (b.done)
      return `<div class="play"><p class="fb good" role="status">${esc(ui("balance.done"))}</p></div>`;
    const level = b.direction === 0;
    const note =
      b.direction === null
        ? ui("balance.q")
        : ui(level ? "balance.level" : b.direction === 1 ? "balance.heavy" : "balance.light");
    const off = level ? " disabled" : "";
    const keys = [..."789456123-0"]
      .map(
        (k) =>
          `<button type="button" data-act="key" data-key="${k}" data-fid="k${k}"${off}${k === "-" ? ` aria-label="${esc(ui("balance.minus"))}"` : ""}>${k === "-" ? "−" : k}</button>`,
      )
      .join("");
    // The last key is the next scale once this one hangs level, so nothing else moves.
    const [act, label, dim] = level
      ? ["next", b.round >= 9 ? "balance.finish" : "balance.next", ""]
      : ["submit", "submit", " disabled"];
    const go = `<button class="primary" type="button" data-act="${act}" data-fid="${act}"${dim}>${esc(ui(label))}</button>`;
    const pan = `<span class="sr" role="img" data-pan></span>`;
    return `<section class="panel sea bal" data-game="balance"><div class="sea-hud"><b>${esc(gameName("balance"))}</b><strong>${esc(ui("balance.round", { n: b.round + 1 }))}</strong><button type="button" class="sea-full" data-fid="full">⛶</button><button type="button" class="sea-shrink" data-fid="shrink"></button></div><div class="sea-stage"><canvas aria-hidden="true"></canvas>${pan}${pan}</div><div class="sea-panel"><p class="sea-hint fb ${level ? "good" : ""}" role="status">${esc(note)}</p><output data-bind="typed" aria-label="${esc(ui("balance.box"))}">?</output><div class="sea-pad">${keys}<button type="button" data-act="delete" data-fid="del" aria-label="${esc(ui("delete"))}"${off}>⌫</button>${go}</div></div></section>`;
  }
}

/** The class screen as the host runs it for a round: a crate for each child, with the scales they have made level. */
export function balanceClass(shut: () => void) {
  const over = classOverlay(gameName("balance"), shut, "toy");
  let kids: Kid[] = [];
  // The scene stops by itself once the overlay has left the page.
  balanceCrowd(over.canvas, () => kids);
  return {
    update(seats: Kid[], _startAt: number, endsAt: number) {
      kids = seats;
      over.head("", endsAt - Date.now(), "");
    },
    remove: over.remove,
  };
}

/** Kept for the page's life only; a kid's grade is not saved. */
let lastGrade = 3;
const GRADES = [1, 2, 3, 4, 5, 6, 7, 8];

/** Solo Balance Scales: pick a grade, play ten scales, see the result; it runs the same driver an arena host does. */
export function balanceScreen(ctx: Ctx): Screen {
  let driver: GameDriver | null = null;
  let state: unknown = null;
  let grade = lastGrade;
  let view: BalanceView | null = null;

  const catalog: Catalog = defaultCatalog;
  const start = async (): Promise<void> => {
    driver ??= await loadGame("balance");
    state = driver.init({
      seats: [{ id: "solo", levels: {}, learner: { ratings: {}, answered: 0, warmupLeft: 0 } }],
      seed: crypto.randomUUID(),
      catalog,
      skills: [],
      mode: "own-level",
      levels: {},
      settings: { grade },
    });
    draw();
  };
  const move = (action: Record<string, unknown>): void => {
    if (!driver) return;
    state = driver.act(state, "solo", action, 0);
    if (driver.finished(state)) {
      scrollTo(0, 0);
      draw();
    } else view?.sync(driver.view(state, "solo") as unknown as BalanceData);
  };

  function draw(): void {
    const me = ctx.me();
    // Still playing: the board redraws itself, keeping what is typed.
    if (view && driver && !driver.finished(state)) {
      view.sync(driver.view(state, "solo") as unknown as BalanceData);
      return;
    }
    view = null;
    if (!driver || state === null) {
      render(
        ctx.root,
        `<div class="narrow stack"><h1>${esc(gameName("balance"))}</h1><p class="lead">${esc(ui("gameInfo.balance"))}</p><p class="lbl">${esc(ui("balance.grade"))}</p><div class="segs" role="group" aria-label="${esc(ui("balance.grade"))}">${GRADES.map((g) => `<button class="btn" type="button" data-act="grade" data-v="${g}" aria-pressed="${g === grade}" data-fid="grade-${g}">${g}</button>`).join("")}</div><button class="btn primary big" type="button" data-act="go" data-fid="go">${esc(ui("play"))}</button><button class="btn" type="button" data-act="home">${esc(ui("back"))}</button></div>`,
      );
    } else if (driver.finished(state)) {
      const r = driver.result(state, "solo");
      render(
        ctx.root,
        `<div class="narrow stack"><h1>${esc(ui("results"))}</h1><p class="lead">${esc(ui("balance.done"))}</p>${resultsHtml({ name: me.nickname, avatar: me.avatar, seat: avatarSeat(me.avatar), score: r.score, unit: "scales", right: r.right, wrong: r.wrong, bestStreak: 0, fastestRightMs: null })}${finished(ctx, "balance")}${againHtml()}</div>`,
      );
    } else {
      render(ctx.root, `<div data-play></div>`);
      view = new BalanceView(ctx.root.querySelector("[data-play]") as HTMLElement, {
        act: move,
        announce: ctx.announce,
      });
      view.sync(driver.view(state, "solo") as unknown as BalanceData);
    }
  }

  return {
    busy: () => !!view && !driver?.finished(state),
    render: draw,
    act(name, el) {
      if (view?.act(name, el.dataset.key)) return;
      if (name === "grade") {
        grade = lastGrade = Number(el.dataset.v);
        draw();
      } else if (name === "go" || name === "again") {
        if (name === "again") state = null;
        scrollTo(0, 0);
        void start();
      } else if (name === "home") ctx.go(homeScreen);
    },
    keydown: (ev) => view?.key(ev),
    solo: true,
    destroy() {},
  };
}
