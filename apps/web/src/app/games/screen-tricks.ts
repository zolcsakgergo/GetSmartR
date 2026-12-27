import { type TricksPublicView, type TricksState, tricks } from "@getsmartr/core";
import "./strings.ts";
import { esc, stickerHtml } from "../dom.ts";
import { ui } from "../i18n.ts";
import { registerSlot, tableCards } from "../slots.ts";
import {
  fields,
  type GameUi,
  type HiddenQuestion,
  keysHtml,
  type Person,
  questionLine,
  typedValue,
} from "../table.ts";
import { teamOf } from "../teams.ts";
import "../teams-banner.ts";

interface View extends TricksPublicView {
  hand: HiddenQuestion[];
  powers: string[];
}

const who = (people: Readonly<Record<string, Person>>, id: string): string =>
  people[id]?.nickname ?? id;

function seatsHtml(
  v: TricksPublicView,
  me: string | null,
  seats: readonly string[],
  people: Readonly<Record<string, Person>>,
): string {
  return `<ul class="crowd tricks-seats">${seats
    .map((id) => {
      const c = v.counts[id];
      const state =
        v.turn === id ? ui("tricks.turn") : v.played.includes(id) ? ui("tricks.played") : "";
      return `<li class="${id === me ? "own" : ""}${v.turn === id ? " turn" : ""}">${people[id] ? stickerHtml(people[id]?.avatar ?? "", id) : ""}<span class="name">${esc(who(people, id))}${id === me ? ` <small>(${esc(ui("you"))})</small>` : ""}${id === v.leader ? ` <small>${esc(ui("tricks.leader"))}</small>` : ""}${state ? ` <small>${esc(state)}</small>` : ""}</span><span class="cnt" title="${esc(ui("tricks.counts"))}">${esc(ui("tricks.cards", { n: (c?.hand ?? 0) + (c?.deck ?? 0) }))}</span><b>${c?.score ?? 0}</b></li>`;
    })
    .join("")}</ul>`;
}

const need = (power: string): number => (power === "doubleTrouble" ? 2 : 1);

export const screen: GameUi = {
  key: (v) => `${(v as View).turn}.${(v as View).played.join()}.${(v as View).hand.length}`,
  play(view, cx) {
    const v = view as View;
    const { me, people, local: l } = cx;
    const seats = Object.keys(v.counts);
    const table = seatsHtml(v, me, seats, people);
    const last = v.lastTrick
      ? `<p class="hint">${esc(v.lastTrick.winner ? ui("tricks.won", { name: who(people, v.lastTrick.winner), n: v.lastTrick.cards }) : ui("tricks.nobody"))}</p>`
      : "";
    const power = v.power
      ? `<p class="note"><b>${esc(ui(`tricks.power.${v.power}`))}</b> · ${esc(ui(`tricks.power.${v.power}.info`))}</p>`
      : "";
    if (v.finished)
      return `<div class="panel center"><h2>${esc(ui("tricks.over"))}</h2>${cx.alone ? "" : `<p>${esc(ui("tableWait"))}</p>`}</div>${table}`;
    if (v.turn !== me) {
      const text = v.turn
        ? ui("tricks.waitFor", { name: who(people, v.turn) })
        : ui("conquest.waiting");
      return `<div class="panel center"><h2>${esc(text)}</h2></div>${power}${last}${table}`;
    }
    const team = teamOf(view);
    const staged = team?.need === "answer" ? team.staged : null;
    if (staged) {
      // The chooser has picked: every member answers the same cards, and the team plays them together.
      const cards = staged.cards as number[];
      const how = staged.power as string | undefined;
      fields(cx, cards.length, "number");
      const ready = l.typed.every((_, i) => typedValue(cx, i) !== null);
      const rows = cards
        .map(
          (c, i) =>
            `<li><button class="btn sumline${i === l.cur ? " on" : ""}" type="button" data-act="g:field" data-i="${i}" data-fid="f${i}" aria-pressed="${i === l.cur}"><span class="sum">${esc(questionLine(v.hand[c] as HiddenQuestion))}</span><b class="digit">${esc(l.typed[i] || "?")}</b></button></li>`,
        )
        .join("");
      const chosen = how
        ? `<p class="note"><b>${esc(ui(`tricks.power.${how}`))}</b> · ${esc(ui(`tricks.power.${how}.info`))}</p>`
        : "";
      return `<h2>${esc(ui("tricks.teamAnswer"))}</h2>${chosen}<ol class="sums">${rows}</ol>${keysHtml(cx, ready)}${last}${table}`;
    }
    const lead = v.leader === me;
    const count = need(l.power);
    const picks = l.sel.slice(0, count);
    const powers = lead
      ? `<div class="segs" role="group" aria-label="${esc(ui("tricks.powers"))}">${v.powers
          .map(
            (p) =>
              `<button class="btn" type="button" data-act="g:power" data-p="${p}" data-fid="p-${p}" aria-pressed="${l.power === p}"${cx.wait ? " disabled" : ""} title="${esc(ui(`tricks.power.${p}.info`))}">${esc(ui(`tricks.power.${p}`))}</button>`,
          )
          .join(
            "",
          )}</div>${l.power ? `<p class="hint">${esc(ui(`tricks.power.${l.power}.info`))}</p>` : ""}`
      : "";
    const hand = `<div class="hand" role="group" aria-label="${esc(ui("tricks.hand"))}">${v.hand
      .map(
        (q, i) =>
          `<button class="btn card" type="button" data-act="g:card" data-i="${i}" data-fid="h${i}" aria-pressed="${picks.includes(i)}"${cx.wait ? " disabled" : ""}><span class="eq">${esc(questionLine(q))}</span></button>`,
      )
      .join("")}</div>`;
    fields(cx, Math.max(1, picks.length), "number");
    const ready = picks.length === count && l.typed.every((_, i) => typedValue(cx, i) !== null);
    const answers = team
      ? `<button class="btn primary" type="button" data-act="g:pick" data-fid="pick"${picks.length === count && !cx.wait ? "" : " disabled"}>${esc(ui("tricks.pickTeam"))}</button>`
      : picks.length > 0
        ? `<ol class="sums">${picks
            .map(
              (c, i) =>
                `<li><button class="btn sumline${i === l.cur ? " on" : ""}" type="button" data-act="g:field" data-i="${i}" data-fid="f${i}" aria-pressed="${i === l.cur}"><span class="sum">${esc(questionLine(v.hand[c] as HiddenQuestion))}</span><b class="digit">${esc(l.typed[i] || "?")}</b></button></li>`,
            )
            .join("")}</ol>${keysHtml(cx, ready)}`
        : `<p class="hint">${esc(ui("tricks.pickCard", { n: count }))}</p>`;
    return `<h2>${esc(ui("tricks.yourTurn"))}</h2>${power}${powers}${hand}${answers}${last}${table}`;
  },
  act(name, el, view, cx) {
    const v = view as View;
    const l = cx.local;
    if (name === "g:field") {
      l.cur = Number(el.dataset.i);
      return null;
    }
    if (name === "g:power") {
      const p = el.dataset.p as string;
      l.power = l.power === p ? "" : p;
      l.sel = l.sel.slice(-need(l.power));
      l.cur = 0;
      return null;
    }
    if (name === "g:card") {
      const i = Number(el.dataset.i);
      l.sel = l.sel.includes(i)
        ? l.sel.filter((c) => c !== i)
        : [...l.sel, i].slice(-need(l.power));
      l.cur = 0;
      return null;
    }
    const team = teamOf(view);
    if (name === "g:pick" && l.sel.length === need(l.power))
      return { type: "pick", cards: l.sel, ...(l.power ? { power: l.power } : {}) };
    if (name === "submit" && team?.need === "answer" && team.staged) {
      const cards = team.staged.cards as number[];
      const answers = cards.map((_, i) => typedValue(cx, i));
      if (answers.some((a) => a === null)) return null;
      return { type: "play", cards, answers };
    }
    if (name === "submit" && !team && v.turn === cx.me && l.sel.length === need(l.power)) {
      const answers = l.sel.map((_, i) => typedValue(cx, i));
      if (answers.some((a) => a === null)) return null;
      return { type: "play", cards: l.sel, answers, ...(l.power ? { power: l.power } : {}) };
    }
    return null;
  },
  note(prev, view, cx) {
    const a = prev as View;
    const b = view as View;
    if (
      !b.lastTrick ||
      JSON.stringify(a.lastTrick) === JSON.stringify(b.lastTrick) ||
      a.hand.length === 0
    )
      return null;
    return b.lastTrick.winner === cx.me
      ? { good: true, text: ui("tricks.youWon", { n: b.lastTrick.cards }) }
      : {
          good: false,
          text: ui(b.lastTrick.winner ? "tricks.theyWon" : "tricks.nobody", {
            name: who(cx.people, b.lastTrick.winner ?? ""),
            n: b.lastTrick.cards,
          }),
        };
  },
  pub: (state) => tricks.publicView(state as TricksState),
  board(pub, seats, people) {
    return seatsHtml(pub as TricksPublicView, null, seats, people);
  },
};

registerSlot(
  "tricks",
  "table",
  tableCards(
    (pub, seats, people) => screen.board?.(pub, seats, people) ?? "",
    (n) => ui("tableN", { n }),
  ),
);
