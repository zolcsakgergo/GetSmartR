import "./sea.css";

/** The number pad's keys in two rows of six, as every sea game with typed answers lays them out. */
const KEYS = ["1", "2", "3", "4", "5", "⌫", "6", "7", "8", "9", "0", "go"];

/**
 * A sea game's board: the score bar, the water, and under it the sum, the number pad and one action button.
 * `onKey` hears the pad and a keyboard alike, as a digit, "⌫" or "go". A game with nothing to type passes none and
 * has the water alone: of what is returned, only the score bar's and the water's parts are then there.
 */
export function seaFrame(root: HTMLElement, onKey?: (key: string) => void) {
  // The template's lines end in a backslash and start at the margin: indentation would be sent to every child.
  root.innerHTML = `<section class="panel sea">\
<div class="sea-hud"><b></b><strong></strong><time></time></div>\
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
  get(".sea-pad")?.addEventListener("click", (e) => {
    const key = (e.target as HTMLElement).closest<HTMLElement>("[data-key]")?.dataset.key;
    if (key) onKey?.(key);
  });
  const keyboard = (e: KeyboardEvent) => {
    const at = e.target as Element;
    if (!onKey || !root.isConnected || e.metaKey || e.ctrlKey || e.altKey) return;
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
    remove: () => document.removeEventListener("keydown", keyboard),
  };
}
