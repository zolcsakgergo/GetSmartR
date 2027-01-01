import { createSticker } from "../kit/stickers.ts";
import { seatFill } from "./view.ts";

export const esc = (s: string | number): string =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string,
  );

const CONTROLS = "button,input,select,summary,[data-fid]";
const controls = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>(CONTROLS)];
/** Names a control across a redraw. */
const mark = ({ dataset: d }: HTMLElement) => d.fid ?? `${d.act} ${d.id}`;

/**
 * Replaces a region's markup and keeps the keyboard's place when it was inside: on the same control, else on the one
 * after the nearest earlier control still there, else at the top of the page's main part.
 */
export function render(root: HTMLElement, html: string): void {
  const old = controls(root);
  const at = old.indexOf(document.activeElement as HTMLElement);
  root.innerHTML = html;
  if (at < 0) return;
  const now = controls(root).filter((el) => !el.matches(":disabled"));
  for (let i = at; i >= 0; i--) {
    const j = now.findIndex((el) => mark(el) === mark(old[i] as HTMLElement));
    if (j < 0) continue;
    (i < at ? (now[j + 1] ?? now[j]) : now[j])?.focus();
    return;
  }
  root.closest("main")?.focus({ preventScroll: true });
}

/** A sticker as markup. `name` makes it an image for screen readers; without one it is decoration. */
export function stickerHtml(avatar: string, seat: number | string, name = ""): string {
  const fill = typeof seat === "number" ? seat : seatFill(seat);
  return createSticker(avatar, `var(--player-${(fill % 8) + 1})`, name).outerHTML;
}

export const dieIcon =
  '<svg aria-hidden="true" viewBox="0 0 32 32"><rect x="3" y="3" width="26" height="26" rx="6" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="10" cy="10" r="2"/><circle cx="22" cy="10" r="2"/><circle cx="16" cy="16" r="2"/><circle cx="10" cy="22" r="2"/><circle cx="22" cy="22" r="2"/></svg>';
export const tickIcon =
  '<svg aria-hidden="true" class="mark" viewBox="0 0 24 24"><path d="M4 13l5 5L20 6" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
export const crossIcon =
  '<svg aria-hidden="true" class="mark" viewBox="0 0 24 24"><path d="M5 5l14 14M19 5L5 19" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/></svg>';
export const flameIcon =
  '<svg aria-hidden="true" class="mark" viewBox="0 0 24 24"><path d="M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-4 3-6 1 1 1 2 2 2 0-3 0-5 1-8z" fill="currentColor" stroke="var(--ink)" stroke-width="2" stroke-linejoin="round"/></svg>';
export const heartIcon = (lost: boolean): string =>
  `<svg aria-hidden="true" class="heart${lost ? " lost" : ""}" viewBox="0 0 24 24"><path d="M12 21C4 14 2 10 2 7a5 5 0 0 1 10-1 5 5 0 0 1 10 1c0 3-2 7-10 14z" fill="${lost ? "none" : "currentColor"}" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" ${lost ? 'stroke-dasharray="3 3"' : ""}/></svg>`;

/** Wordmark with the tilted yellow R. */
export const wordmark = 'GetSmart<b aria-hidden="true">R</b>';

let live: HTMLElement | null = null;
/** Speaks a message through the page's polite live region. */
export function announce(text: string): void {
  live ??= document.getElementById("status");
  if (!live) return;
  live.textContent = "";
  // The region is emptied first so the same sentence is read again when it repeats.
  setTimeout(() => {
    if (live) live.textContent = text;
  }, 30);
}

/** Product Four's screen and words, fetched the first time a host, a kid or a practising child needs them. */
export const loadProduct4 = () => import("./product4.ts");

/**
 * The code of each game that brings a screen of its own, named here once: every place that writes such an import ships
 * its chunk's name and stylesheet list again.
 */
export const BOARDS = {
  zoo: () => import("./zoo.ts"),
  nap: () => import("./nap.ts"),
  gulp: () => import("./gulp.ts"),
  reef: () => import("./reef.ts"),
  juggle: () => import("./juggle.ts"),
  pinit: () => import("./pinit.ts"),
  pyramid: () => import("./pyramid.ts"),
  product4: loadProduct4,
  balance: () => import("./balance.ts"),
  target: () => import("./target.ts"),
  tug: () => import("./games/tug.ts"),
};
