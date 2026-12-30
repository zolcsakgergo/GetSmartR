import { word } from "../i18n.ts";
import "./sea.css";
import { coverPage, pageButtons } from "./stage.ts";

/** The number pad's keys three across, as every sea game with typed answers lays them out. */
const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "⌫", "0", "go"];

/**
 * A sea game's board: the score bar, the water, and under it the sum, the number pad and one action button.
 * `onKey` hears the pad and a keyboard alike, as a digit, "⌫" or "go". A game with nothing to type passes none and
 * has the water alone: of what is returned, only the score bar's and the water's parts are then there.
 */
export function seaFrame(root: HTMLElement, onKey?: (key: string) => void) {
  // The template's lines end in a backslash and start at the margin: indentation would be sent to every child.
  root.innerHTML = `<section class="panel sea">\
<div class="sea-hud"><b></b><strong></strong><time></time><button type="button" class="sea-full">⛶</button><button type="button" class="sea-shrink" hidden></button></div>\
<div class="sea-stage"><canvas aria-hidden="true"></canvas><div class="sea-chips" aria-hidden="true"></div><div class="sea-big" aria-hidden="true"></div></div>\
${
  onKey
    ? `\
<div class="sea-panel"><div class="sea-ask" role="status"><span data-fact></span> <output></output></div><p class="sea-hint" role="status"></p><button type="button" class="btn sea-act"></button>\
<div class="sea-pad">${KEYS.map((k) => `<button type="button" data-key="${k}">${k === "go" ? "" : k}</button>`).join("")}</div></div>`
    : ""
}\
<div class="sea-over" hidden></div></section>`;
  const get = <T extends HTMLElement = HTMLElement>(q: string) => root.querySelector(q) as T;
  const panel = get(".sea");
  const full = get<HTMLButtonElement>(".sea-full");
  const shrink = get<HTMLButtonElement>(".sea-shrink");
  let uncover: (() => void) | undefined;
  let begun = false;
  let shout: ReturnType<typeof setTimeout> | undefined;
  let clock: ReturnType<typeof setInterval> | undefined;

  /** The game over the whole page, with what it covers out of reach; true full screen takes a press of its own. */
  function fill(on: boolean) {
    if (!on && !uncover) return;
    uncover?.();
    uncover = on ? coverPage(panel) : undefined;
    label();
  }
  function label() {
    pageButtons(full, shrink, !!uncover);
  }
  function leave() {
    fill(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }
  label();
  shrink.onclick = () => (uncover ? leave() : fill(true));

  get(".sea-pad")?.addEventListener("click", (e) => {
    const key = (e.target as HTMLElement).closest<HTMLElement>("[data-key]")?.dataset.key;
    if (key) onKey?.(key);
  });
  const keyboard = (e: KeyboardEvent) => {
    const at = e.target as Element;
    if (!root.isConnected) return;
    if (e.key === "Escape" && uncover) return leave();
    if (!onKey || e.metaKey || e.ctrlKey || e.altKey) return;
    if (at.closest("input, textarea, select")) return;
    // Enter on a focused button presses that button; on a pad key it sends the answer.
    if (e.key === "Enter" && at.closest("button:not([data-key])")) return;
    const key = e.key === "Enter" ? "go" : e.key === "Backspace" ? "⌫" : e.key;
    if (!KEYS.includes(key)) return;
    e.preventDefault();
    onKey(key);
  };
  document.addEventListener("keydown", keyboard);
  return {
    title: get(".sea-hud b"),
    score: get(".sea-hud strong"),
    time: get(".sea-hud time"),
    canvas: get<HTMLCanvasElement>("canvas"),
    chips: get(".sea-chips"),
    big: get(".sea-big"),
    over: get(".sea-over"),
    fact: get("[data-fact]"),
    typed: get<HTMLOutputElement>("output"),
    hint: get(".sea-hint"),
    act: get<HTMLButtonElement>(".sea-act"),
    pad: get(".sea-pad"),
    go: get('[data-key="go"]'),
    /** Big words over the water for `ms`. */
    say(words: string, ms: number, cls = "sea-big on"): void {
      const big = get(".sea-big");
      clearTimeout(shout);
      big.textContent = words;
      big.className = cls;
      shout = setTimeout(() => {
        big.className = "sea-big";
      }, ms);
    },
    /** The words of the pad's two named keys, in the page's language. */
    keys(): void {
      get('[data-key="go"]').textContent = word("Go", "Kész");
      get('[data-key="⌫"]').setAttribute("aria-label", word("Delete", "Törlés"));
    },
    /** The count-in over the board. */
    count({ started, startsAt }: { started: boolean; startsAt: number }): void {
      const over = get(".sea-over");
      over.hidden = started;
      over.textContent = started
        ? ""
        : String(Math.max(1, Math.ceil((startsAt - Date.now()) / 1000)));
    },
    /** Redraws every `ms`; a round whose count-in has run out is started here, without waiting to be told. */
    tick(
      ms: number,
      round: () => { started: boolean; startsAt: number } | undefined,
      show: () => void,
    ): void {
      clock = setInterval(() => {
        const r = round();
        if (r && !r.started && Date.now() >= r.startsAt) r.started = true;
        show();
      }, ms);
    },
    /**
     * Takes the page when the count-in begins, once, so a child who left it is not pulled back. Called on every
     * redraw: a room's page moves the board, and what now lies beside it has to be put out of reach again.
     */
    follow(startsAt: number) {
      const starts = Number.isFinite(startsAt);
      shrink.hidden = !starts;
      if (starts && !begun) {
        begun = true;
        fill(true);
      } else if (uncover) fill(true);
      else label();
    },
    remove() {
      clearInterval(clock);
      clearTimeout(shout);
      document.removeEventListener("keydown", keyboard);
      // Full screen is left alone: the next round's board, or a room's results, keeps it.
      fill(false);
    },
  };
}
