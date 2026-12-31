import {
  actBingo,
  BINGO_SOLO_MS,
  type BingoState,
  bingoCall,
  bingoDone,
  bingoLines,
  bingoScore,
  defaultCatalog,
  formatNumber,
  initBingo,
  type Learner,
  newLearner,
  questionText,
  unlockedSkills,
  warmupPool,
} from "@getsmartr/core";
import { randomToken } from "@getsmartr/rooms";
import { crossIcon, esc, render, stickerHtml, tickIcon } from "./dom.ts";
import { homeScreen } from "./home.ts";
import { gameName, lang, ui } from "./i18n.ts";
import { avatarSeat } from "./identity.ts";
import { finished } from "./picker.ts";
import type { Ctx, Screen } from "./screen.ts";
import { formatClock } from "./view.ts";

const WORDS = {
  en: {
    intro:
      "Each call is a sum. Tap its answer on your card. Fill a row, column or diagonal for a bonus.",
    call: "Call {n} of {total}",
    card: "Your card",
    hit: "Marked!",
    miss: "Not that one. It was {answer}.",
    done: "Card finished",
    marks: "Marked",
    lines: "Lines",
  },
  hu: {
    intro:
      "Minden hívás egy művelet. Koppints az eredményére a lapodon. Egy sor, oszlop vagy átló bónuszt ér.",
    call: "{n}. hívás / {total}",
    card: "A lapod",
    hit: "Jelölve!",
    miss: "Nem az volt. A válasz: {answer}.",
    done: "Kész a lap",
    marks: "Jelölve",
    lines: "Sorok",
  },
} as const;
const w = (key: keyof (typeof WORDS)["en"], vars: Record<string, string | number> = {}) =>
  WORDS[lang()][key].replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ""));

const MIN_ELAPSED_MS = 300;

/** The three-minute solo card: sixteen calls, one answer on the card each; the kid's own level sets the sums. */
export function bingoScreen(ctx: Ctx): Screen {
  let learner = (ctx.memory.get("learner") as Learner | undefined) ?? newLearner();
  let state: BingoState | null = null;
  let stage: "intro" | "play" | "done" = "intro";
  let startedAt = 0;
  let shownAt = 0;
  let fb: { right: boolean; answer: string } | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  /** Written when shown, so a language change rewrites it. */
  const fbText = () => (fb?.right ? w("hit") : w("miss", { answer: fb?.answer ?? "" }));

  const stop = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };

  function begin(): void {
    const pool = (
      learner.warmupLeft > 0
        ? warmupPool(defaultCatalog)
        : unlockedSkills(learner, defaultCatalog).map((s) => s.id)
    ).slice();
    state = initBingo({
      catalog: defaultCatalog,
      seed: randomToken(8),
      playerId: "solo",
      mode: "own-level",
      skillIds: pool,
      learner,
    });
    stage = "play";
    scrollTo(0, 0);
    fb = null;
    startedAt = shownAt = Date.now();
    draw();
    stop();
    timer = setInterval(tick, 250);
  }

  function finish(): void {
    stop();
    if (state) {
      learner = state.learner;
      ctx.memory.set("learner", learner);
    }
    stage = "done";
    scrollTo(0, 0);
    draw();
  }

  function tap(cell: number): void {
    if (!state) return;
    const call = bingoCall(state);
    if (!call) return;
    const now = Date.now();
    const next = actBingo(state, { kind: "tap", cell }, Math.max(MIN_ELAPSED_MS, now - shownAt));
    const right = next.right > state.right;
    const answer = call.answer.kind === "number" ? formatNumber(call.answer.value, lang()) : "";
    fb = { right, answer };
    ctx.announce(fbText());
    state = next;
    shownAt = now;
    if (bingoDone(state)) finish();
    else draw();
  }

  function tick(): void {
    const left = startedAt + BINGO_SOLO_MS - Date.now();
    if (left <= 0) {
      finish();
      return;
    }
    const el = ctx.root.querySelector<HTMLElement>("[data-bind=clock]");
    if (el) el.textContent = formatClock(left);
  }

  function draw(): void {
    const me = ctx.me();
    const who = `<div class="who">${stickerHtml(me.avatar, avatarSeat(me.avatar))}<strong class="name">${esc(me.nickname)}</strong></div>`;
    if (stage === "intro" || !state) {
      render(
        ctx.root,
        `<div class="narrow stack"><h1>${esc(gameName("bingo"))}</h1><p class="lead">${esc(w("intro"))}</p><button class="btn primary big" type="button" data-act="bingo-go" data-fid="go">${esc(ui("play"))}</button><button class="btn" type="button" data-act="home">${esc(ui("back"))}</button></div>`,
      );
      return;
    }
    const s = state;
    const score = bingoScore(s);
    if (stage === "done") {
      render(
        ctx.root,
        `<div class="narrow stack"><h1>${esc(w("done"))}</h1><div class="panel center">${who}<p class="chips"><span class="chip sun">${esc(ui("points"))} <b>${score}</b></span><span class="chip">${esc(w("marks"))} <b>${s.right}</b></span><span class="chip">${esc(w("lines"))} <b>${bingoLines(s.marked)}</b></span></p></div>${bingoCardHtml(s, false)}${finished(ctx, "bingo")}<button class="btn" type="button" data-act="bingo-go" data-fid="again">${esc(ui("playAgain"))}</button><button class="btn" type="button" data-act="home">${esc(ui("home"))}</button></div>`,
      );
      return;
    }
    const call = bingoCall(s);
    const text = call ? questionText(call, lang()) : "";
    const note = fb
      ? `<p class="fb ${fb.right ? "good" : "bad"}">${fb.right ? tickIcon : crossIcon}<span>${esc(fbText())}</span></p>`
      : `<p class="fb"></p>`;
    render(
      ctx.root,
      `<div class="play" data-game="bingo"><div class="statbar">${who}<div class="chips"><span class="chip">${esc(ui("points"))} <b>${score}</b></span><strong class="chip sun" data-bind="clock" role="timer" aria-label="${esc(ui("timeLeft"))}">${formatClock(startedAt + BINGO_SOLO_MS - Date.now())}</strong></div></div><p class="kind">${esc(w("call", { n: s.called + 1, total: s.calls.length }))}</p><div class="panel qcard"><div class="eq" aria-label="${esc(text)}">${esc(text)}</div></div>${note}<h2 class="sr">${esc(w("card"))}</h2>${bingoCardHtml(s, true)}</div>`,
    );
  }

  return {
    busy: () => stage === "play",
    render: draw,
    act(name, el) {
      if (name === "bingo-go") begin();
      else if (name === "bingo-cell" && stage === "play") tap(Number(el.dataset.i));
      else if (name === "home") ctx.go(homeScreen);
    },
    solo: true,
    destroy: stop,
  };
}

/** The 4×4 card: a marked cell shows a tick, and a cell is a button only while calls are still coming. */
function bingoCardHtml(s: BingoState, live: boolean): string {
  return `<div class="bingo-card">${s.card
    .map((n, i) => {
      const on = s.marked[i];
      const label = formatNumber(n, lang());
      return `<button class="btn bingo-cell${on ? " on" : ""}" type="button" data-act="bingo-cell" data-i="${i}" data-fid="b${i}"${live && !on ? "" : " disabled"}${on ? ' aria-pressed="true"' : ""}>${esc(label)}${on ? tickIcon : ""}</button>`;
    })
    .join("")}</div>`;
}
