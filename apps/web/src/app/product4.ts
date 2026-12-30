import {
  type Product4Action,
  type Product4State,
  type Product4View,
  product4,
  product4Computer,
} from "@getsmartr/core";
import { randomToken } from "@getsmartr/rooms";
import { esc, render } from "./dom.ts";
import { homeScreen } from "./home.ts";
import { addStrings, gameName, lang, ui } from "./i18n.ts";
import { finished } from "./picker.ts";
import type { Ctx, Screen } from "./screen.ts";

// The words of this game live with its code, so the first page load does not carry them.
const WORDS = {
  en: {
    mine: "Your turn: pick a clip and a factor, then tap the product.",
    theirs: "{name} is moving.",
    sum: "{a} × {b} = ?",
    wrong: "Not quite. The turn passes.",
    line: "{name} made four in a row!",
    more: "Grid done. {name} has more squares.",
    tie: "A tie.",
    cpu: "Computer",
    clip: "Clip {c}",
    free: "free",
    yours: "taken by {name}",
    easy: "Factors 1 to 9",
    neg: "Factors −9 to 9",
    wait: "Waiting for the table.",
  },
  hu: {
    mine: "Te jössz: válassz egy kapcsot és egy tényezőt, majd koppints a szorzatra.",
    theirs: "{name} lép.",
    sum: "{a} × {b} = ?",
    wrong: "Nem talált. A kör átadódik.",
    line: "{name} négyet kötött egy sorba!",
    more: "Vége a játéknak. {name} több mezőt szerzett.",
    tie: "Döntetlen.",
    cpu: "Gép",
    clip: "{c}. kapocs",
    free: "szabad",
    yours: "{name} mezője",
    easy: "Tényezők 1–9",
    neg: "Tényezők −9–9",
    wait: "Várakozás az asztalra.",
  },
};
// The host's setup words for this game, added when the host first picks it.
addStrings(
  {
    p4Even: "Product Four needs an even number of kids.",
    p4Negatives: "Include negative factors (grades 6–8)",
  },
  {
    p4Even: "A Négyes szorzathoz páros számú gyerek kell.",
    p4Negatives: "Negatív tényezőkkel (6–8. osztály)",
  },
);

const w = (key: keyof typeof WORDS.en, vars: Record<string, string | number> = {}): string =>
  WORDS[lang()][key].replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ""));
const MARKS = ["●", "■"];

export interface BoardHooks {
  act(action: Product4Action): void;
  /** Seat id to the name shown for it. */
  names: Record<string, string>;
  announce(text: string): void;
}

/** The Product Four table: two clips on the factor strip, the grid of products and who holds each square. */
export class Board {
  #clip: 0 | 1 = 0;
  #to: number | null = null;
  #view: Product4View | null = null;
  #seen = "";

  #el: HTMLElement;
  #hooks: BoardHooks;
  constructor(el: HTMLElement, hooks: BoardHooks) {
    this.#el = el;
    this.#hooks = hooks;
    el.addEventListener("click", (e) => {
      const b = (e.target as Element).closest<HTMLButtonElement>("[data-p4]");
      if (!b || b.disabled || !this.#view) return;
      const n = Number(b.dataset.v);
      if (b.dataset.p4 === "clip") {
        this.#clip = n as 0 | 1;
        this.#to = null;
      } else if (b.dataset.p4 === "f") this.#to = n;
      else if (this.#to !== null) {
        hooks.act({ type: "move", clip: this.#clip, to: this.#to, square: n });
        this.#to = null;
      }
      this.#draw();
    });
  }

  set(v: Product4View): void {
    // The room sends state every second; redrawing an unchanged table would replace the buttons under a child's finger.
    const seen = lang() + JSON.stringify(v);
    if (seen === this.#seen) return;
    this.#seen = seen;
    const was = this.#view;
    if (v.turn !== v.you || was?.turn !== v.turn) this.#to = null;
    this.#view = v;
    this.#draw();
    if (was && was.turn !== v.turn) {
      const lost = (v.wrong[was.turn ?? ""] ?? 0) > (was.wrong[was.turn ?? ""] ?? 0);
      this.#hooks.announce(lost && was.turn === v.you ? w("wrong") : this.#status(v));
    }
  }

  #name = (seat: string) => this.#hooks.names[seat] ?? seat;

  #status(v: Product4View): string {
    if (v.line) return w("line", { name: this.#name(v.line.seat) });
    if (v.finished) {
      const [a, b] = v.seats;
      const n = (s: string) => v.owner.filter((o) => o === s).length;
      return n(a) === n(b) ? w("tie") : w("more", { name: this.#name(n(a) > n(b) ? a : b) });
    }
    return v.turn === v.you ? w("mine") : w("theirs", { name: this.#name(v.turn ?? "") });
  }

  #draw(): void {
    const v = this.#view;
    if (!v) return;
    const mine = v.turn === v.you && !v.finished;
    const other = v.clips[this.#clip === 0 ? 1 : 0];
    const who = v.seats
      .map(
        (s, i) =>
          `<span class="p4-who q${i}${v.turn === s ? " on" : ""}"><span aria-hidden="true">${MARKS[i]}</span> ${esc(this.#name(s))} <b>${v.owner.filter((o) => o === s).length}</b></span>`,
      )
      .join("");
    const clips = ([0, 1] as const)
      .map(
        (c) =>
          `<button class="btn" type="button" data-p4="clip" data-v="${c}" data-fid="p4-k${c}" aria-pressed="${this.#clip === c}" aria-label="${esc(w("clip", { c: "AB"[c] as string }))}"${mine ? "" : " disabled"}>${"AB"[c]} · ${v.clips[c]}</button>`,
      )
      .join("");
    const strip = v.factors
      .map((f) => {
        const ok = mine && v.legal.some((m) => m.clip === this.#clip && m.to === f);
        return `<button class="btn p4-f" type="button" data-p4="f" data-v="${f}" data-fid="p4-f${f}" aria-pressed="${this.#to === f}"${ok ? "" : " disabled"}>${f}</button>`;
      })
      .join("");
    const grid = v.grid
      .map((p, i) => {
        const o = v.owner[i] ?? null;
        const k = o === null ? -1 : v.seats.indexOf(o);
        const state = o === null ? w("free") : w("yours", { name: this.#name(o) });
        return `<button class="p4-c${k >= 0 ? ` q${k}` : ""}${v.line?.squares.includes(i) ? " win" : ""}" type="button" data-p4="sq" data-v="${i}" data-fid="p4-c${i}" aria-label="${p}, ${esc(state)}"${mine && this.#to !== null && o === null ? "" : " disabled"}>${k >= 0 ? `<i aria-hidden="true">${MARKS[k]}</i>` : ""}${p}</button>`;
      })
      .join("");
    render(
      this.#el,
      `<div class="p4"><div class="p4-top">${who}</div><p class="p4-status" role="status">${esc(this.#status(v))}</p><div class="row p4-clips">${clips}</div><div class="p4-strip">${strip}</div><p class="p4-sum">${this.#to === null ? "" : esc(w("sum", { a: this.#to, b: other }))}</p><div class="p4-grid">${grid}</div></div>`,
    );
  }
}

/** Solo practice: you against the computer, with the factors 1 to 9 or, at the upper grades, −9 to 9. */
export function product4Solo(ctx: Ctx): Screen {
  let state: Product4State | null = null;
  let board: Board | null = null;
  let negatives = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const stop = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  function show(): void {
    if (state) board?.set(product4.view(state, "you"));
    const done = ctx.root.querySelector("[data-done]");
    if (done && state?.finished) done.innerHTML = finished(ctx, "product4");
    if (state && !state.finished && state.turn === "cpu") {
      timer = setTimeout(() => {
        if (!state) return;
        state = product4.act(state, "cpu", product4Computer(state));
        show();
      }, 800);
    }
  }

  const names = { you: "", cpu: "" };

  function begin(): void {
    stop();
    // A language change keeps the board, and with it the clip and factor picked for the move.
    const kept = board && ctx.root.querySelector("[data-p4]");
    Object.assign(names, { you: ctx.me().nickname, cpu: w("cpu") });
    if (!kept) scrollTo(0, 0);
    state ??= product4.init({ seats: ["you", "cpu"], seed: randomToken(8), negatives });
    render(
      ctx.root,
      `<div class="narrow stack"><div data-p4></div><div class="stack" data-done></div><div class="row"><button class="btn" type="button" data-act="p4new" data-fid="p4-new">${esc(ui("playAgain"))}</button><button class="btn" type="button" data-act="p4back" data-fid="p4-back">${esc(ui("back"))}</button></div></div>`,
    );
    const at = ctx.root.querySelector("[data-p4]") as HTMLElement;
    if (kept) {
      at.replaceWith(kept);
      show();
      return;
    }
    board = new Board(at, {
      names,
      announce: ctx.announce,
      act: (a) => {
        if (!state || state.turn !== "you") return;
        state = product4.act(state, "you", a);
        show();
      },
    });
    show();
  }

  function setup(): void {
    stop();
    render(
      ctx.root,
      `<div class="narrow stack"><h1>${esc(gameName("product4"))}</h1><p class="lead">${esc(ui("gameInfo.product4"))}</p><button class="btn primary big" type="button" data-act="p4go" data-v="0" data-fid="p4-easy">${esc(w("easy"))}</button><button class="btn big" type="button" data-act="p4go" data-v="1" data-fid="p4-neg">${esc(w("neg"))}</button><button class="btn" type="button" data-act="p4back" data-fid="p4-back">${esc(ui("back"))}</button></div>`,
    );
  }

  return {
    busy: () => !!state && !state.finished,
    render: () => (state ? begin() : setup()),
    act(name, el) {
      if (name === "p4go") {
        negatives = el.dataset.v === "1";
        begin();
      } else if (name === "p4new") {
        state = null;
        board = null;
        begin();
      } else if (name === "p4back") ctx.go(homeScreen);
    },
    solo: true,
    destroy: stop,
  };
}
