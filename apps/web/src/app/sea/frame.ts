import { word } from "../i18n.ts";
import "./sea.css";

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
  const page = document.documentElement;
  let filled = false;
  let begun = false;

  /** The game over the whole page, with what it covers out of reach; true full screen takes a press of its own. */
  function fill(on: boolean) {
    if (!on && !filled) return;
    filled = on;
    panel.classList.toggle("sea-fill", on);
    page.classList.toggle("sea-lock", on);
    for (let el: Element = panel; el !== document.body && el.parentElement; el = el.parentElement)
      // The live region still has to speak.
      for (const other of el.parentElement.children)
        if (other !== el && other.id !== "status") (other as HTMLElement).inert = on;
    label();
  }
  function label() {
    shrink.textContent = filled ? "✕" : "⤢";
    shrink.setAttribute(
      "aria-label",
      filled
        ? word("Back to the page", "Vissza az oldalra")
        : word("Fill the page", "Teljes oldal"),
    );
    full.setAttribute("aria-label", word("Full screen", "Teljes képernyő"));
  }
  function leave() {
    fill(false);
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
  }
  full.hidden = !document.fullscreenEnabled;
  // The whole page, not the game: a redraw that moves the game would end a full screen of its own.
  full.onclick = () =>
    void (
      document.fullscreenElement
        ? document.exitFullscreen()
        : page.requestFullscreen({ navigationUI: "hide" })
    ).catch(() => {});
  shrink.onclick = () => (filled ? leave() : fill(true));

  get(".sea-pad")?.addEventListener("click", (e) => {
    const key = (e.target as HTMLElement).closest<HTMLElement>("[data-key]")?.dataset.key;
    if (key) onKey?.(key);
  });
  const keyboard = (e: KeyboardEvent) => {
    const at = e.target as Element;
    if (!root.isConnected) return;
    if (e.key === "Escape" && filled) return leave();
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
      } else if (filled) fill(true);
      else label();
    },
    remove() {
      document.removeEventListener("keydown", keyboard);
      // Full screen is left alone: the next round's board, or a room's results, keeps it.
      fill(false);
    },
  };
}
