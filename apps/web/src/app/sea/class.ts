import "./sea.css";
import { word } from "../i18n.ts";
import { formatClock } from "../view.ts";
import { type Stage, sea } from "./stage.ts";

/**
 * A sea game on the big screen: the whole page, kept in place while the host screen redraws under it. The page
 * behind is out of reach until `remove`, and `shut` is asked for by the ✕ and the Escape key.
 */
export function classOverlay(title: string, shut: () => void, look = "") {
  const root = document.createElement("section");
  root.className = `sea-class ${look}`;
  root.setAttribute("aria-label", title);
  root.innerHTML = `<header><h1></h1><b></b><time role="timer"></time><button type="button" class="full" aria-label="${word("Full screen", "Teljes képernyő")}">⛶</button><button type="button" class="shut" aria-label="${word("Back to the page", "Vissza az oldalra")}">✕</button></header><div class="sea-stage"><canvas aria-hidden="true"></canvas><p></p></div>`;
  const part = <T extends HTMLElement = HTMLElement>(q: string) => root.querySelector(q) as T;
  part("h1").textContent = title;
  const full = part<HTMLButtonElement>(".full");
  full.hidden = !document.fullscreenEnabled;
  full.addEventListener("click", () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen().catch(() => {});
  });
  part(".shut").addEventListener("click", shut);
  const onEscape = (e: KeyboardEvent) => {
    if (e.key === "Escape") shut();
  };
  document.addEventListener("keydown", onEscape);
  // The status line still speaks.
  const status = document.getElementById("status");
  const covered = [...(status?.parentElement ?? document.body).children].filter(
    (el): el is HTMLElement => el instanceof HTMLElement && !el.inert && el !== status,
  );
  for (const el of covered) el.inert = true;
  document.documentElement.classList.add("sea-lock");
  document.body.append(root);
  part(".shut").focus();
  // Only a change is written, or a screen reader would hear the same words every frame.
  const write = (el: HTMLElement, words: string) => {
    if (el.textContent !== words) el.textContent = words;
  };
  return {
    canvas: part<HTMLCanvasElement>("canvas"),
    head(total: string, leftMs: number, line: string) {
      write(part("header b"), total);
      write(part("time"), formatClock(Math.max(0, leftMs)));
      write(part(".sea-stage p"), line);
    },
    remove() {
      document.removeEventListener("keydown", onEscape);
      for (const el of covered) el.inert = false;
      document.documentElement.classList.remove("sea-lock");
      if (document.fullscreenElement) void document.exitFullscreen();
      const held = root.contains(document.activeElement);
      root.remove();
      if (held) document.getElementById("view")?.focus({ preventScroll: true });
    },
  };
}

/** A class screen that draws its own canvas every frame, until `remove`. */
export function seaClass(
  title: string,
  shut: () => void,
  look: string,
  draw: (s: Stage, head: ReturnType<typeof classOverlay>["head"]) => void,
) {
  const screen = classOverlay(title, shut, look);
  const { stop } = sea(screen.canvas, (s) => draw(s, screen.head));
  return {
    remove() {
      stop();
      screen.remove();
    },
  };
}
