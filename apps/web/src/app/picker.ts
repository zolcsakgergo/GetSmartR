import { MINIGAME_DEFAULTS, TUG_NOTCHES } from "@getsmartr/core";
import { esc } from "./dom.ts";
import * as art from "./drawings.ts";
import { gameName, lang, ui } from "./i18n.ts";
import type { Ctx } from "./screen.ts";
import "./drawings.css";

const common = [
  "sprint",
  "race",
  "survival",
  "fortune",
  "archipelago",
  "detectives",
  "conquest",
  "tricks",
] as const;
const extra = ["pinit", "balance", "pyramid", "product4"] as const;
export const catalog = {
  solo: [...common, "tug", "bingo", ...extra, "target", "nap", "gulp", "reef", "juggle", "zoo"],
  host: [...common, ...extra, "tug", "target", "nap", "gulp", "reef", "juggle", "zoo"],
} as const;
export type PickerGame = (typeof catalog.solo)[number];
export type HostGame = (typeof catalog.host)[number];
type Context = keyof typeof catalog;
export const KINDS = ["quick", "adventure", "versus", "puzzle"] as const;
interface Game {
  /** Which tab of a phone's deck holds the game, and which colour its card wears. */
  kind: (typeof KINDS)[number];
  /** Kept on the game so another subject's games can sit beside these behind a switch. */
  subject: "maths";
  art: (name: string) => string;
}
/** Listed kind by kind, in the order a phone's deck runs. */
export const games: Record<PickerGame, Game> = {
  sprint: {
    kind: "quick",
    subject: "maths",
    art: (n) => art.sprintArt(n, "0:38", [140, 140, 150], lang() === "hu" ? "1,5 mp" : "1.5 s"),
  },
  race: {
    kind: "quick",
    subject: "maths",
    art: (n) => art.raceArt(n, 7, 10),
  },
  survival: {
    kind: "quick",
    subject: "maths",
    art: (n) => art.survivalArt(n, MINIGAME_DEFAULTS.lives, MINIGAME_DEFAULTS.levelEvery),
  },
  bingo: {
    kind: "quick",
    subject: "maths",
    art: (n) => art.bingoArt(n, [12, 7, 30, 18, 9, 24, 15, 40, 6, 21, 36, 11, 27, 8, 16, 45]),
  },
  gulp: {
    kind: "quick",
    subject: "maths",
    art: art.gulpArt,
  },
  juggle: {
    kind: "quick",
    subject: "maths",
    art: art.juggleArt,
  },
  zoo: {
    kind: "adventure",
    subject: "maths",
    art: (n) => art.zooArt(n, 4, 10),
  },
  nap: {
    kind: "adventure",
    subject: "maths",
    art: art.napArt,
  },
  archipelago: {
    kind: "adventure",
    subject: "maths",
    art: art.archipelagoArt,
  },
  detectives: {
    kind: "adventure",
    subject: "maths",
    art: (n) => art.detectivesArt(n, [4, 0, 7, 1, 9, 3]),
  },
  fortune: {
    kind: "adventure",
    subject: "maths",
    art: (n) =>
      art.fortuneArt(n, [
        [2, 2],
        [6, 4],
        [12, 6],
      ]),
  },
  conquest: {
    kind: "versus",
    subject: "maths",
    art: art.conquestArt,
  },
  tricks: {
    kind: "versus",
    subject: "maths",
    art: (n) => art.tricksArt(n, [42, 56, 63]),
  },
  product4: {
    kind: "versus",
    subject: "maths",
    art: (n) => art.product4Art(n, [6, 7]),
  },
  tug: {
    kind: "versus",
    subject: "maths",
    art: (n) => art.tugArt(n, TUG_NOTCHES, 2),
  },
  pinit: {
    kind: "puzzle",
    subject: "maths",
    art: (n) => art.pinitArt(n, 100, 70, 72, 3),
  },
  balance: {
    kind: "puzzle",
    subject: "maths",
    art: (n) => art.balanceArt(n, "3 × □ + 5", "20"),
  },
  pyramid: {
    kind: "puzzle",
    subject: "maths",
    art: (n) => art.pyramidArt(n, [[17], [8, null], [3, 5, 4]]),
  },
  target: {
    kind: "puzzle",
    subject: "maths",
    art: (n) => art.targetArt(n, [7, 25, 5, 3, 2], "×+−+", 179),
  },
  reef: {
    kind: "puzzle",
    subject: "maths",
    art: art.reefArt,
  },
};
const deck = Object.keys(games) as PickerGame[];
/** Phones swipe a deck of every card; wider screens keep one card with its arrows. */
const narrow = matchMedia("(max-width:599px)");
export const phone = (): boolean => narrow.matches;
/** The games in the order the child meets them: kind by kind on a phone, the catalogue's order beside the arrows. */
const soloOrder = (): readonly PickerGame[] => (narrow.matches ? deck : catalog.solo);
/** A game's drawing as decoration, where its name is written beside it. */
export const gameArt = (id: PickerGame) =>
  `<span class="pick-art" aria-hidden="true">${games[id].art("")}</span>`;
export const kindClass = (id: PickerGame) => `k-${games[id].kind}`;

export function position(context: Context, id: PickerGame) {
  const { kind } = games[id];
  let list: readonly PickerGame[] = catalog[context];
  if (context === "solo" && narrow.matches) list = deck.filter((g) => games[g].kind === kind);
  const at = ui("gamePosition", { n: list.indexOf(id) + 1, total: list.length });
  return context === "solo" ? `${ui(`kind.${kind}`)} · ${at}` : at;
}
export function pickerStep<T extends PickerGame>(list: readonly T[], id: T, act: string) {
  return list[
    (list.indexOf(id) + (act === "previousGame" ? -1 : 1) + list.length) % list.length
  ] as T;
}
export function pickerKey(ev: KeyboardEvent) {
  if (
    !(ev.target instanceof Element) ||
    !ev.target.matches("[data-picker] button") ||
    ev.altKey ||
    ev.ctrlKey ||
    ev.metaKey
  )
    return;
  const act = ev.key === "ArrowLeft" ? "previousGame" : ev.key === "ArrowRight" ? "nextGame" : null;
  if (act) ev.preventDefault();
  return act;
}

/** The card a child was last on, kept while the page lives so Home returns to it. */
export const chosen = new WeakMap<Ctx, PickerGame>();
/** The games finished alone in this tab; Forget me wipes them with the rest of its memory. */
const stamps = (ctx: Ctx): string[] => ctx.memory.get("stamps") ?? [];
export const stampCount = (ctx: Ctx) => ui("stamps", { n: stamps(ctx).length, total: deck.length });
const star = (ctx: Ctx, id: PickerGame) =>
  `<i class="stamp${stamps(ctx).includes(id) ? " on" : ""}" aria-hidden="true"></i>`;

/** Stamps a game just finished and returns what its results add: the stamp count and the next game. */
export function finished(ctx: Ctx, id: PickerGame): string {
  if (!stamps(ctx).includes(id)) ctx.memory.set("stamps", [...stamps(ctx), id]);
  const next = pickerStep(soloOrder(), id, "nextGame");
  return `<p class="stamps">${star(ctx, id)}${esc(stampCount(ctx))}</p><button class="btn primary big up-next" type="button" data-next="${next}">${gameArt(next)}<span><small>${esc(ui("nextGame"))}</small><b>${esc(gameName(next))}</b></span></button>`;
}

export const firstOfKind = (kind: string) => deck.find((g) => games[g].kind === kind) as PickerGame;
/** A phone's four kind tabs; pressing one brings in that kind's first game. */
const tabs = (id: PickerGame) =>
  `<div class="kinds" role="group" aria-label="${esc(ui("kinds"))}">${KINDS.map(
    (k) =>
      `<button type="button" class="btn k-${k}" data-act="kind" data-kind="${k}" data-fid="k-${k}" aria-pressed="${k === games[id].kind}">${esc(ui(`kind.${k}`))}</button>`,
  ).join("")}</div>`;

/** Every game as a picture tile, grouped by kind. */
export const sheet = (ctx: Ctx) =>
  `<dialog class="games" data-games aria-label="${esc(ui("allGames"))}"><div class="stack"><div class="row between"><h2>${esc(ui("allGames"))}</h2><button type="button" class="btn" data-act="closeGames">${esc(ui("close"))}</button></div>${KINDS.map(
    (k) =>
      `<h3>${esc(ui(`kind.${k}`))}</h3><div class="tiles">${deck
        .filter((g) => games[g].kind === k)
        .map(
          (g) =>
            `<button type="button" class="btn k-${k}" data-act="jump" data-to="${g}">${star(ctx, g)}${gameArt(g)}${esc(gameName(g))}</button>`,
        )
        .join("")}</div>`,
  ).join("")}</div></dialog>`;

/** `ctx` marks the solo picker, whose cards carry stamps; without it this is the host's. */
export function picker(context: Context, id: PickerGame, disabled = false, ctx?: Ctx) {
  const host = context === "host";
  const lock = disabled ? " disabled" : "";
  const arrow = (act: string, symbol: string) =>
    `<button class="btn pick-arrow ${act}" data-act="${act}" data-fid="${act}" type="button" aria-label="${esc(ui(act))}"${lock}>${symbol}</button>`;
  const card = (id: PickerGame) => {
    const title = gameName(id);
    return `<div class="panel pick-card ${kindClass(id)}" data-game="${id}">${ctx ? star(ctx, id) : ""}<div class="pick-nav"><span class="pick-count">${esc(position(context, id))}</span>${arrow("previousGame", "←")}<div class="pick-art">${games[id].art(title)}</div>${arrow("nextGame", "→")}</div><h2>${esc(title)}</h2><p>${esc(ui(`${host && ["tug", "conquest", "tricks"].includes(id) ? "hostInfo" : "gameInfo"}.${id}`))}</p><div class="pick-actions">${host ? `<button type="button" class="btn" data-act="cancelGame" data-fid="cancelGame">${esc(ui("cancelGame"))}</button>` : ""}<button type="button" class="btn primary big" data-act="useGame" data-fid="useGame"${lock}>${esc(ui(host ? "useGame" : "play"))}</button></div></div>`;
  };
  // A phone's solo deck has tabs and the sheet of tiles in place of the list.
  const tabbed = !host && narrow.matches;
  const head = tabbed
    ? tabs(id)
    : `<div class="pick-head"><label>${esc(ui("allGames"))}<select data-pick data-fid="jump"${lock}>${catalog[context].map((g) => `<option value="${g}"${g === id ? " selected" : ""}>${esc(gameName(g))}</option>`).join("")}</select></label></div>`;
  const list = tabbed ? deck : catalog[context];
  return `<div class="picker" data-picker>${head}${narrow.matches ? `<div data-deck>${list.map(card).join("")}</div>` : card(id)}</div>`;
}
// A momentum scroll reports every frame, so this long without one and with no finger down, the cards are at rest.
const REST_MS = 150;
let rest: ReturnType<typeof setTimeout>;
let swiping = false;
let waiting: (() => void) | undefined;
/** Runs `redraw` now, or once a swipe under way is over: a redraw replaces the cards under the finger. */
export function afterSwipe(redraw: () => void): void {
  if (swiping) waiting = redraw;
  else redraw();
}
/**
 * Puts the deck on the chosen card and reports each card a swipe reaches. A swipe must not redraw, which would pull the
 * cards from under the finger, so `select` is told when the deck already shows the card.
 */
export function followDeck(
  root: HTMLElement,
  id: PickerGame,
  select: (id: PickerGame, swiped?: boolean) => void,
) {
  let last = id;
  // Turning a phone can cross the width between the deck and the single card.
  narrow.onchange = () => root.querySelector("[data-picker]") && select(last);
  // These are new cards, drawn from the latest state: nothing is waiting on a swipe of them.
  clearTimeout(rest);
  swiping = false;
  waiting = undefined;
  const deck = root.querySelector<HTMLElement>("[data-deck]");
  if (!deck) return;
  const cards = [...deck.children] as HTMLElement[];
  const step = () => (cards[1] as HTMLElement).offsetLeft - (cards[0] as HTMLElement).offsetLeft;
  const at = () => Math.round(deck.scrollLeft / step());
  const shown = deck.querySelector<HTMLElement>(`[data-game=${id}]`) as HTMLElement;
  // A redraw hands focus back to the first card's button of that name; it belongs on the card shown.
  if (deck.contains(document.activeElement))
    shown.querySelector<HTMLElement>(".primary")?.focus({ preventScroll: true });
  deck.scrollTo({
    left: shown.offsetLeft - (cards[0] as HTMLElement).offsetLeft,
    behavior: "instant",
  });
  let held = false;
  const moved = () => {
    swiping = true;
    clearTimeout(rest);
    rest = setTimeout(() => {
      // A finger holding the cards still: its lifting starts the wait again.
      if (held) return;
      swiping = false;
      waiting?.();
    }, REST_MS);
  };
  deck.onscroll = () => {
    moved();
    // Widening the screen scrolls the old deck before narrow.onchange fires; that is not the child's choice.
    if (!narrow.matches) return;
    const now = cards[at()]?.dataset.game as PickerGame | undefined;
    if (!now || now === last) return;
    last = now;
    const list = root.querySelector<HTMLSelectElement>("[data-pick]");
    if (list) list.value = now;
    for (const tab of root.querySelectorAll<HTMLElement>("[data-kind]"))
      tab.ariaPressed = String(tab.dataset.kind === games[now].kind);
    select(now, true);
  };
  // Chromium picks a flick's stop a few frames after the finger lifts, counting from where the cards are by then: a quick
  // or wide flick is past the next card already, and scroll-snap-stop holds it at the one after. So from a finger's
  // landing until the cards rest, only the card it landed on and its neighbours are stops.
  const stops = () => {
    // Chromium only, the one engine with userAgentData (over https and on localhost). WebKit remembers the card it
    // rests on by its place among the stops, so fewer stops would send the iPhone's deck to another card.
    if (!("userAgentData" in navigator)) return;
    const from = at();
    cards.forEach((card, i) => {
      card.classList.toggle("far", held && Math.abs(i - from) > 1);
    });
  };
  deck.ontouchstart =
    deck.ontouchend =
    deck.ontouchcancel =
      (ev) => {
        // Only fingers on the cards: one resting elsewhere lifts without telling the deck.
        held = [...ev.touches].some((t) => deck.contains(t.target as Node));
        if (held) stops();
        moved();
      };
  // Catching cards still on the move ends their scroll under the new finger, so this can come while it is held. A touch
  // that scrolled nothing has no scroll end, and the next key may take the focus to any card. Told of the key, not the
  // focus: the browser has already aimed its scroll by the time the focus event comes.
  deck.onscrollend = window.onkeydown = stops;
  // A tap on a card that only peeks in brings it over, and does nothing else.
  deck.onclick = (ev) => {
    const tapped = (ev.target as Element).closest<HTMLElement>("[data-game]");
    if (!tapped || tapped.dataset.game === last) return;
    ev.stopPropagation();
    tapped.scrollIntoView({ inline: "center", block: "nearest" });
  };
}
