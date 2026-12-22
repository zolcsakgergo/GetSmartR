import { MINIGAME_DEFAULTS, TUG_NOTCHES } from "@getsmartr/core";
import { esc } from "./dom.ts";
import * as art from "./drawings.ts";
import { gameName, lang, ui } from "./i18n.ts";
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
  solo: [...common, "tug", "bingo", ...extra, "target", "zoo"],
  host: [...common, ...extra, "tug", "target", "zoo"],
} as const;
export type PickerGame = (typeof catalog.solo)[number];
export type HostGame = (typeof catalog.host)[number];
type Context = keyof typeof catalog;
const illustrations: Record<PickerGame, (name: string) => string> = {
  sprint: (n) => art.sprintArt(n, "0:38", [140, 140, 150], lang() === "hu" ? "1,5 mp" : "1.5 s"),
  race: (n) => art.raceArt(n, 7, 10),
  survival: (n) => art.survivalArt(n, MINIGAME_DEFAULTS.lives, MINIGAME_DEFAULTS.levelEvery),
  fortune: (n) =>
    art.fortuneArt(n, [
      [2, 2],
      [6, 4],
      [12, 6],
    ]),
  archipelago: art.archipelagoArt,
  detectives: (n) => art.detectivesArt(n, [4, 0, 7, 1, 9, 3]),
  conquest: art.conquestArt,
  tricks: (n) => art.tricksArt(n, [42, 56, 63]),
  tug: (n) => art.tugArt(n, TUG_NOTCHES, 2),
  bingo: (n) => art.bingoArt(n, [12, 7, 30, 18, 9, 24, 15, 40, 6, 21, 36, 11, 27, 8, 16, 45]),
  pinit: (n) => art.pinitArt(n, 100, 70, 72, 3),
  balance: (n) => art.balanceArt(n, "3 × □ + 5", "20"),
  pyramid: (n) => art.pyramidArt(n, [[17], [8, null], [3, 5, 4]]),
  product4: (n) => art.product4Art(n, [6, 7]),
  target: (n) => art.targetArt(n, [7, 25, 5, 3, 2], "×+−+", 179),
  zoo: (n) => art.zooArt(n, 4, 10),
};
export function position(context: Context, id: PickerGame) {
  const list: readonly PickerGame[] = catalog[context];
  return ui("gamePosition", { n: list.indexOf(id) + 1, total: list.length });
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
export function picker(context: Context, id: PickerGame, disabled = false) {
  const host = context === "host";
  const title = gameName(id);
  const lock = disabled ? " disabled" : "";
  const arrow = (act: string, symbol: string) =>
    `<button class="btn pick-arrow ${act}" data-act="${act}" data-fid="${act}" type="button" aria-label="${esc(ui(act))}"${lock}>${symbol}</button>`;
  return `<div class="picker" data-picker><div class="pick-head"><label>${esc(ui("allGames"))}<select data-pick data-fid="jump"${lock}>${catalog[context].map((g) => `<option value="${g}"${g === id ? " selected" : ""}>${esc(gameName(g))}</option>`).join("")}</select></label></div><div class="panel pick-card"><div class="pick-nav"><span class="pick-count">${esc(position(context, id))}</span>${arrow("previousGame", "←")}<div class="pick-art">${illustrations[id](title)}</div>${arrow("nextGame", "→")}</div><h2>${esc(title)}</h2><p>${esc(ui(`${host && ["tug", "conquest", "tricks"].includes(id) ? "hostInfo" : "gameInfo"}.${id}`))}</p><div class="pick-actions">${host ? `<button type="button" class="btn" data-act="cancelGame" data-fid="cancelGame">${esc(ui("cancelGame"))}</button>` : ""}<button type="button" class="btn primary big" data-act="useGame" data-fid="useGame"${lock}>${esc(ui(host ? "useGame" : "play"))}</button></div></div></div>`;
}
