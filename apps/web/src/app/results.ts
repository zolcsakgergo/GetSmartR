import { formatNumber } from "@getsmartr/core";
import { esc, stickerHtml } from "./dom.ts";
import { lang, ui } from "./i18n.ts";
import { boardView, type RankedRow } from "./view.ts";

interface Seated extends RankedRow {
  nickname: string;
  avatar: string;
  score: number;
  /** What the score counts: every row names it, and the legacy games' rows say points. */
  unit: string;
}

/** One kid's own results: sticker, name, score and the figures behind it. */
export function resultsHtml(r: {
  name: string;
  avatar: string;
  seat: number | string;
  score: number;
  /** The unit the score counts in; the legacy games count points. */
  unit?: string;
  right: number;
  wrong?: number | undefined;
  /** Solo practice of the hosted games has no streak or answer time to show. */
  bestStreak?: number;
  fastestRightMs?: number | null;
  rank?: { rank: number; tied: boolean; total: number };
}): string {
  const fastest =
    r.fastestRightMs == null
      ? "–"
      : ui("seconds", { n: formatNumber(Math.round(r.fastestRightMs / 100) / 10, lang()) });
  const timed =
    r.bestStreak === undefined
      ? ""
      : `<div><dt>${esc(ui("bestStreak"))}</dt><dd>${r.bestStreak}</dd></div><div><dt>${esc(ui("fastest"))}</dt><dd>${esc(fastest)}</dd></div>`;
  return `<section class="panel result"><div class="who">${stickerHtml(r.avatar, r.seat)}<strong class="name">${esc(r.name)}</strong></div>${r.rank ? `<p class="rank">${esc(ui(r.rank.tied ? "placeTied" : "place", { rank: r.rank.rank, total: r.rank.total }))}</p>` : ""}<p class="bigscore"><b>${r.score}</b> <span>${esc(ui(`unit.${r.unit ?? "points"}`, { n: r.score }))}</span></p><dl class="facts"><div><dt>${esc(ui("rightCount"))}</dt><dd>${r.right}</dd></div>${r.wrong === undefined ? "" : `<div><dt>${esc(ui("wrongCount"))}</dt><dd>${r.wrong}</dd></div>`}${timed}</dl></section>`;
}

/**
 * A ranked list. Ties share a rank and show an equals sign as well as being named in the label, so the
 * meaning does not rest on colour. A kid's own row is marked and always reachable, even below the top eight.
 */
export function boardHtml(
  rows: readonly Seated[],
  opts: { ownId: string | null; showAll?: boolean; limit?: number },
): string {
  const view = boardView(rows, opts.ownId, opts.limit ?? 8);
  const shown = opts.showAll ? rows : view.top;
  const item = (r: Seated, own: boolean) => {
    const tied = view.tiedIds.has(r.id);
    const label = ui(tied ? "rankLabelTied" : "rankLabel", { rank: r.rank });
    return `<li class="score${own ? " own" : ""}" data-id="${esc(r.id)}"><span class="badge" aria-label="${esc(label)}">${r.rank}${tied ? '<sup aria-hidden="true">=</sup>' : ""}</span>${stickerHtml(r.avatar, r.id, "")}<strong class="name">${esc(r.nickname)}${own ? ` <small>(${esc(ui("you"))})</small>` : ""}</strong><b class="pts">${r.score} <small>${esc(ui(`unit.${r.unit}`, { n: r.score }))}</small></b></li>`;
  };
  const own = view.own && !view.own.shown && !opts.showAll ? item(view.own.row, true) : "";
  const rest = opts.showAll ? 0 : view.rest;
  return `<ol class="scores" data-board>${shown.map((r) => item(r, r.id === opts.ownId)).join("")}</ol>${rest > 0 ? `<p class="more">${esc(ui("more", { n: rest }))}</p>` : ""}${own ? `<ol class="scores own-row" aria-label="${esc(ui("you"))}">${own}</ol>` : ""}`;
}

interface AwardValue {
  playerIds: string[];
  value: number;
}

/** Only awards somebody earned are drawn. */
export function awardsHtml(
  awards: {
    bestStreak: AwardValue | null;
    fastestRight: AwardValue | null;
    mostImproved: AwardValue | null;
  },
  rows: readonly Seated[],
  emptyKey = "noAwards",
): string {
  const named = (a: AwardValue) =>
    a.playerIds.map((id) => rows.find((r) => r.id === id)).filter((r): r is Seated => !!r);
  const entries: [string, AwardValue | null, (v: number) => string][] = [
    ["bestStreak", awards.bestStreak, (v) => ui("inARow", { n: v })],
    [
      "fastest",
      awards.fastestRight,
      (v) => ui("seconds", { n: formatNumber(Math.round(v / 100) / 10, lang()) }),
    ],
    ["improved", awards.mostImproved, (v) => ui("plusPoints", { n: v })],
  ];
  const cards = entries
    .filter(
      (e): e is [string, AwardValue, (v: number) => string] =>
        e[1] !== null && named(e[1]).length > 0,
    )
    .map(([key, a, fmt]) => {
      const who = named(a);
      return `<li class="panel award"><span class="art">${who
        .slice(0, 3)
        .map((r) => stickerHtml(r.avatar, r.id))
        .join(
          "",
        )}</span><div><small>${esc(ui(key))}</small><strong class="name">${who.map((r) => esc(r.nickname)).join(", ")}</strong><span>${esc(fmt(a.value))}</span></div></li>`;
    });
  return cards.length > 0
    ? `<ul class="awards" aria-label="${esc(ui("awards"))}">${cards.join("")}</ul>`
    : `<p class="note">${esc(ui(emptyKey))}</p>`;
}

export const againHtml = (): string =>
  `<button class="btn" type="button" data-act="again" data-fid="again">${esc(ui("playAgain"))}</button><button class="btn" type="button" data-act="home">${esc(ui("home"))}</button>`;
