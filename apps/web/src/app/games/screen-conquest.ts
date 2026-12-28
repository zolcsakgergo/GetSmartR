import { type ConquestAction, type ConquestState, conquest, type Tile } from "@getsmartr/core";
import "./strings.ts";
import { esc, stickerHtml } from "../dom.ts";
import { ui } from "../i18n.ts";
import { registerSlot, tableCards } from "../slots.ts";
import {
  answerFrom,
  answerHtml,
  type GameUi,
  type HiddenQuestion,
  type Person,
  questionLine,
} from "../table.ts";
import { seatFill } from "../view.ts";

type Difficulty = "easy" | "medium" | "hard";
type Move = Exclude<ConquestAction, { type: "choose" | "answer" }>;
interface View {
  round: number;
  phase: "choose" | "answer" | "move" | "finished";
  tiles: Tile[];
  scores: Record<string, number>;
  correct: Record<string, number>;
  wrong: Record<string, number>;
  current: string | null;
  question: HiddenQuestion | null;
  difficulty: Difficulty | null;
  answered: boolean;
}

const ROUNDS = 15;
const DIFFICULTIES: Difficulty[] = ["easy", "medium", "hard"];

/** The moves this seat may make now. The game's own rules decide, from the tiles and the seat's difficulty alone. */
function movesOf(v: View, me: string): Move[] {
  if (v.phase !== "move" || v.current !== me || !v.difficulty) return [];
  const state = {
    config: { seats: [me] },
    phase: "move",
    order: [me],
    turn: 0,
    round: v.round,
    tiles: v.tiles,
    players: { [me]: { difficulty: v.difficulty } },
  } as unknown as ConquestState;
  return (conquest.legal(state, me) as ConquestAction[]).filter(
    (m): m is Move => m.type !== "choose" && m.type !== "answer",
  );
}

const who = (people: Readonly<Record<string, Person>>, id: string): string =>
  people[id]?.nickname ?? id;

function tileLabel(t: Tile, people: Readonly<Record<string, Person>>): string {
  return [
    ui("conquest.tile", { row: t.row + 1, col: t.col + 1 }),
    t.owner ? ui("conquest.ownedBy", { name: who(people, t.owner) }) : ui("conquest.free"),
    t.gold ? ui("conquest.gold") : "",
    t.castle ? ui("conquest.castle") : "",
    t.home ? ui("conquest.home") : "",
    t.siege ? ui("conquest.siege") : "",
  ]
    .filter(Boolean)
    .join(", ");
}

/** The map: rows are offset like the printed board, so a tile touches the same neighbours the rules use. */
export function mapHtml(
  tiles: readonly Tile[],
  people: Readonly<Record<string, Person>>,
  pick: ReadonlySet<number> = new Set(),
  chosen: number | null = null,
): string {
  const rows = Math.max(...tiles.map((t) => t.row)) + 1;
  const line = (r: number) =>
    tiles
      .map((t, i) => [t, i] as const)
      .filter(([t]) => t.row === r)
      .map(([t, i]) => {
        const mark = `${t.gold ? "★" : ""}${t.castle ? "♜" : ""}${t.siege ? "⚔" : ""}`;
        const cls = `hex${t.owner ? " owned" : ""}${t.home ? " base" : ""}${pick.has(i) ? " pick" : ""}${chosen === i ? " chosen" : ""}`;
        const style = t.owner ? ` style="--own:var(--player-${(seatFill(t.owner) % 8) + 1})"` : "";
        const art =
          t.owner && people[t.owner] ? stickerHtml(people[t.owner]?.avatar ?? "", t.owner) : "";
        const inner = `${art}<b aria-hidden="true">${mark}</b>`;
        return pick.size > 0
          ? `<button class="${cls}" type="button" data-act="g:tile" data-i="${i}" data-fid="t${i}"${pick.has(i) ? "" : " disabled"} aria-label="${esc(tileLabel(t, people))}"${style}>${inner}</button>`
          : `<span class="${cls}" role="img" aria-label="${esc(tileLabel(t, people))}"${style}>${inner}</span>`;
      })
      .join("");
  return `<div class="hexmap" role="group" aria-label="${esc(ui("conquest.map"))}">${Array.from({ length: rows }, (_, r) => `<div class="hexrow${r % 2 ? " odd" : ""}">${line(r)}</div>`).join("")}</div>`;
}

function scoresHtml(v: View, me: string, people: Readonly<Record<string, Person>>): string {
  return `<ul class="crowd conq-scores">${Object.keys(v.scores)
    .map(
      (id) =>
        `<li class="${id === me ? "own" : ""}${v.current === id ? " turn" : ""}">${people[id] ? stickerHtml(people[id]?.avatar ?? "", id) : ""}<span class="name">${esc(who(people, id))}${id === me ? ` <small>(${esc(ui("you"))})</small>` : ""}</span><b>${v.scores[id]}</b></li>`,
    )
    .join("")}</ul>`;
}

const typesOf = (moves: readonly Move[]): Move["type"][] =>
  [...new Set(moves.map((m) => m.type))].filter((t) => t !== "pass");

function pickable(moves: readonly Move[], mode: string, first: number | null): Set<number> {
  const out = new Set<number>();
  for (const m of moves) {
    if (m.type !== mode) continue;
    if (m.type === "double") {
      if (first === null) out.add(m.first);
      else if (m.first === first) out.add(m.second);
    } else if ("tile" in m) out.add(m.tile);
  }
  return out;
}

export const screen: GameUi = {
  key: (v) => `${(v as View).round}.${(v as View).phase}.${(v as View).current}`,
  play(view, cx) {
    const v = view as View;
    const { me, people, local: l } = cx;
    const head = `<p class="kind">${esc(ui("conquest.round", { n: v.round, total: ROUNDS }))}${v.difficulty ? ` · ${esc(ui(`conquest.${v.difficulty}`))}` : ""}</p>`;
    const scores = `<section class="panel"><h2>${esc(ui("liveBoard"))}</h2>${scoresHtml(v, me, people)}</section>`;
    if (v.phase === "finished")
      return `${head}${mapHtml(v.tiles, people)}<div class="panel center"><h2>${esc(ui("conquest.over"))}</h2>${cx.alone ? "" : `<p>${esc(ui("tableWait"))}</p>`}</div>${scores}`;
    if (v.phase === "choose" && v.difficulty === null && !v.answered)
      return `${head}<h2>${esc(ui("conquest.pick"))}</h2><div class="risks">${DIFFICULTIES.map(
        (d) =>
          `<button class="btn big risk" type="button" data-act="g:level" data-d="${d}" data-fid="d-${d}"${cx.wait ? " disabled" : ""}><strong>${esc(ui(`conquest.${d}`))}</strong><span>${esc(ui(`conquest.${d}Info`))}</span></button>`,
      ).join(
        "",
      )}</div><button class="btn" type="button" data-act="g:skip" data-fid="skip"${cx.wait ? " disabled" : ""}>${esc(ui("conquest.skip"))}</button>${mapHtml(v.tiles, people)}${scores}`;
    if (v.phase === "answer" && v.question) {
      return `${head}<div class="qa"><div class="qside"><div class="panel qcard"><div class="eq" aria-label="${esc(questionLine(v.question))}">${esc(questionLine(v.question))}</div></div></div><div class="answers"><h2 class="sr">${esc(ui("typeAnswer"))}</h2>${answerHtml(cx, v.question)}</div></div>`;
    }
    if (v.phase === "move" && v.current === me) {
      const moves = movesOf(v, me);
      const types = typesOf(moves);
      const mode = types.includes(l.mode as Move["type"]) ? l.mode : (types[0] ?? "");
      const first = mode === "double" && l.sel.length > 0 ? (l.sel[0] ?? null) : null;
      const picks = pickable(moves, mode, first);
      const kinds =
        types.length > 1
          ? `<div class="segs" role="group" aria-label="${esc(ui("conquest.move"))}">${types.map((t) => `<button class="btn" type="button" data-act="g:mode" data-m="${t}" data-fid="m-${t}" aria-pressed="${t === mode}">${esc(ui(`conquest.do.${t}`))}</button>`).join("")}</div>`
          : "";
      return `${head}<h2>${esc(ui(types.length ? "conquest.yourMove" : "conquest.noMove"))}</h2>${kinds}${mapHtml(v.tiles, people, cx.wait ? new Set() : picks, first)}<button class="btn" type="button" data-act="g:pass" data-fid="pass"${cx.wait ? " disabled" : ""}>${esc(ui("conquest.pass"))}</button>${scores}`;
    }
    const text =
      v.phase === "move" && v.current
        ? ui("conquest.moving", { name: who(people, v.current) })
        : ui("conquest.waiting");
    return `${head}<div class="panel center"><h2>${esc(text)}</h2></div>${mapHtml(v.tiles, people)}${scores}`;
  },
  act(name, el, view, cx) {
    const v = view as View;
    const l = cx.local;
    if (name === "g:level") return { type: "choose", difficulty: el.dataset.d };
    if (name === "g:skip" || name === "g:pass") return { type: "pass" };
    if (name === "g:mode") {
      l.mode = el.dataset.m as string;
      l.sel = [];
      return null;
    }
    if (name === "g:tile") {
      const i = Number(el.dataset.i);
      const mode = l.mode || (typesOf(movesOf(v, cx.me))[0] ?? "");
      if (mode === "double") {
        if (l.sel.length === 0 || l.sel[0] === i) {
          l.sel = l.sel[0] === i ? [] : [i];
          return null;
        }
        return { type: "double", first: l.sel[0], second: i };
      }
      return { type: mode, tile: i };
    }
    if (v.question) {
      const value = answerFrom(name, el, v.question, cx);
      return value === null ? null : { type: "answer", value };
    }
    return null;
  },
  note(prev, view, cx) {
    const a = prev as View;
    const b = view as View;
    if ((b.correct[cx.me] ?? 0) > (a.correct[cx.me] ?? 0))
      return { good: true, text: ui("conquest.right") };
    if ((b.wrong[cx.me] ?? 0) > (a.wrong[cx.me] ?? 0))
      return { good: false, text: ui("conquest.wrongAnswer") };
    return null;
  },
  pub: (state) => conquest.publicView(state as ConquestState),
  board(pub, seats, people) {
    const v = pub as Omit<View, "question" | "difficulty" | "answered">;
    return `${mapHtml(v.tiles, people)}<ul class="crowd conq-scores">${seats
      .map(
        (id) =>
          `<li class="${v.current === id ? "turn" : ""}">${people[id] ? stickerHtml(people[id]?.avatar ?? "", id) : ""}<span class="name">${esc(who(people, id))}</span><b>${v.scores[id] ?? 0}</b></li>`,
      )
      .join("")}</ul>`;
  },
};

registerSlot(
  "conquest",
  "table",
  tableCards(
    (pub, seats, people) => screen.board?.(pub, seats, people) ?? "",
    (n) => ui("tableN", { n }),
  ),
);
