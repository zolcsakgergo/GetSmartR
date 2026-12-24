import { type Catalog, defaultCatalog } from "@getsmartr/core";
import { type GameDriver, loadGame } from "@getsmartr/rooms";
import { esc, render } from "./dom.ts";
import { homeScreen } from "./home.ts";
import { addStrings, gameName, ui } from "./i18n.ts";
import { avatarSeat } from "./identity.ts";
import { finished } from "./picker.ts";
import { resultsHtml } from "./results.ts";
import type { Ctx, Screen } from "./screen.ts";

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

/** The beam tips towards the heavier pan; before a first try it hangs level. */
function scaleSvg(b: BalanceData, typed: string): string {
  const a = -(b.direction ?? 0) * 0.17;
  const dx = Math.cos(a) * 80;
  const dy = Math.sin(a) * 80;
  const pan = (x: number, y: number, text: string, label: string) =>
    `<g role="img" aria-label="${esc(label)}: ${esc(text)}"><path d="M${x} ${y}v34" stroke="currentColor" stroke-width="3"/><rect x="${x - 56}" y="${y + 34}" width="112" height="44" rx="10" fill="var(--paper)" stroke="currentColor" stroke-width="3"/><text x="${x}" y="${y + 64}" text-anchor="middle" font-size="22" font-weight="800" fill="currentColor">${esc(text)}</text></g>`;
  const left = sum(b, typed === "" ? (b.guess === null ? "▢" : String(b.guess)) : typed);
  return `<svg viewBox="0 0 320 190" width="100%" class="scales" data-dir="${b.direction ?? ""}"><path d="M160 60v110M120 170h80" stroke="currentColor" stroke-width="5" stroke-linecap="round"/><g style="transition:transform var(--dur-med,0.2s)"><path d="M${160 - dx} ${60 - dy}L${160 + dx} ${60 + dy}" stroke="currentColor" stroke-width="6" stroke-linecap="round"/>${pan(160 - dx, 60 - dy, left, ui("balance.left"))}${pan(160 + dx, 60 + dy, String(b.target), ui("balance.right"))}</g></svg>`;
}

/** One kid's Balance Scales screen: the same markup alone and in an arena, fed by the driver's view. */
export class BalanceView {
  private typed = "";
  private data: BalanceData | null = null;
  private frame = "";

  constructor(
    private readonly root: HTMLElement,
    private readonly hooks: BalanceHooks,
  ) {}

  sync(b: BalanceData): void {
    const was = this.data;
    this.data = b;
    const key = `${b.round}|${b.guess}|${b.attempts}|${b.done}`;
    if (key === this.frame) return;
    this.frame = key;
    this.typed = "";
    render(this.root, this.html(b));
    if (b.guess !== null && (was?.attempts !== b.attempts || was.round !== b.round))
      this.hooks.announce(
        ui(
          b.direction === 0
            ? "balance.level"
            : b.direction === 1
              ? "balance.heavy"
              : "balance.light",
        ),
      );
    this.submitState();
  }

  tick(): void {}

  private submitState(): void {
    const go = this.root.querySelector<HTMLButtonElement>("[data-act=submit]");
    if (go) go.disabled = !/^-?\d+$/.test(this.typed);
    const box = this.root.querySelector<HTMLElement>("[data-bind=typed]");
    if (box) box.textContent = this.typed === "" ? "?" : this.typed;
    const b = this.data;
    const svg = this.root.querySelector<SVGElement>(".scalebox");
    if (b && svg) svg.innerHTML = scaleSvg(b, this.typed);
  }

  act(name: string, el: HTMLElement): boolean {
    const b = this.data;
    if (!b || b.done) return false;
    if (name === "key")
      this.typed = (this.typed + (el.dataset.key ?? "")).slice(0, 4).replace(/^(-?)0+(?=\d)/, "$1");
    else if (name === "delete") this.typed = this.typed.slice(0, -1);
    else if (name === "submit") {
      if (!/^-?\d+$/.test(this.typed)) return true;
      this.hooks.act({ kind: "try", value: Number(this.typed) });
      this.typed = "";
    } else if (name === "next") this.hooks.act({ kind: "next" });
    else return false;
    this.submitState();
    return true;
  }

  key(ev: KeyboardEvent): void {
    if (ev.ctrlKey || ev.metaKey || ev.altKey || !this.data || this.data.done) return;
    const level = this.data.direction === 0;
    if (/^[0-9-]$/.test(ev.key) && !level)
      this.act("key", Object.assign(document.createElement("b"), { dataset: { key: ev.key } }));
    else if (ev.key === "Backspace") this.act("delete", this.root);
    else if (ev.key === "Enter" && !(ev.target as HTMLElement).closest("button"))
      this.act(level ? "next" : "submit", this.root);
  }

  private html(b: BalanceData): string {
    if (b.done)
      return `<div class="play"><p class="fb good" role="status">${esc(ui("balance.done"))}</p></div>`;
    const level = b.direction === 0;
    const note =
      b.direction === null
        ? ui("balance.q")
        : ui(level ? "balance.level" : b.direction === 1 ? "balance.heavy" : "balance.light");
    const keys = ["7", "8", "9", "4", "5", "6", "1", "2", "3", "-", "0"]
      .map(
        (k) =>
          `<button class="btn" type="button" data-act="key" data-key="${k}" data-fid="k${k}"${level ? " disabled" : ""}${k === "-" ? ` aria-label="${esc(ui("balance.minus"))}"` : ""}>${k === "-" ? "−" : k}</button>`,
      )
      .join("");
    const last = b.round >= 9;
    const pad = level
      ? `<button class="btn primary big" type="button" data-act="next" data-fid="next">${esc(ui(last ? "balance.finish" : "balance.next"))}</button>`
      : `<output class="typed" data-bind="typed" aria-label="${esc(ui("balance.box"))}">?</output><div class="pad">${keys}<button class="btn" type="button" data-act="delete" data-fid="del" aria-label="${esc(ui("delete"))}">⌫</button><button class="btn primary" type="button" data-act="submit" data-fid="submit" data-keep disabled>${esc(ui("submit"))}</button></div>`;
    return `<div class="play" data-game="balance"><p class="kind">${esc(ui("balance.round", { n: b.round + 1 }))}</p><div class="panel"><div class="scalebox">${scaleSvg(b, "")}</div></div><p class="fb ${level ? "good" : ""}" role="status">${esc(note)}</p><div class="answers">${pad}</div></div>`;
  }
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
    if (driver.finished(state)) draw();
    else view?.sync(driver.view(state, "solo") as unknown as BalanceData);
  };

  function draw(): void {
    const me = ctx.me();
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
        `<div class="narrow stack"><h1>${esc(ui("results"))}</h1><p class="lead">${esc(ui("balance.done"))}</p>${resultsHtml({ name: me.nickname, avatar: me.avatar, seat: avatarSeat(me.avatar), score: r.score, unit: "scales", right: r.right, wrong: r.wrong, bestStreak: 0, fastestRightMs: null })}${finished(ctx, "balance")}<button class="btn" type="button" data-act="again" data-fid="again">${esc(ui("playAgain"))}</button><button class="btn" type="button" data-act="home">${esc(ui("home"))}</button></div>`,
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
    render: draw,
    act(name, el) {
      if (view?.act(name, el)) return;
      if (name === "grade") {
        grade = lastGrade = Number(el.dataset.v);
        draw();
      } else if (name === "go" || name === "again") {
        if (name === "again") state = null;
        void start();
      } else if (name === "home") ctx.go(homeScreen);
    },
    keydown: (ev) => view?.key(ev),
    destroy() {},
  };
}
