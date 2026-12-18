import {
  type AnswerValue,
  defaultCatalog,
  type GameState,
  type Learner,
  type LegacyGameId,
  minigames,
  newLearner,
  unlockedSkills,
  WARMUP_QUESTIONS,
  warmupPool,
} from "@getsmartr/core";
import { randomToken } from "@getsmartr/rooms";
import { esc, render } from "./dom.ts";
import { homeScreen } from "./home.ts";
import { gameName, ui } from "./i18n.ts";
import { avatarSeat } from "./identity.ts";
import { type PlaySnap, PlayView } from "./play.ts";
import { resultsHtml } from "./results.ts";
import type { Ctx, Screen } from "./screen.ts";

const GAMES: LegacyGameId[] = ["sprint", "race", "survival"];
/** Longest a solo Race or Survival may run, as in a room. */
const SOLO_CAP_MS: Record<LegacyGameId, number> = {
  sprint: 60_000,
  race: 180_000,
  survival: 300_000,
};
/** The warm-up has no clock of its own: it ends after the engine's warm-up questions, so its game clock is set far out. */
const WARMUP_CLOCK_MS = 3_600_000;
/** A kid's answer time is never counted as faster than this, as in a room. */
const MIN_ELAPSED_MS = 300;

/** Pin It has its own screen, loaded the first time it is played so the first load does not carry it. */
function pinSolo(ctx: Ctx): Screen {
  let inner: Screen | null = null;
  let gone = false;
  void import("./pinit.ts").then((m) => {
    if (gone) return;
    inner = m.pinSoloScreen(ctx);
    inner.render();
  });
  return {
    render: () => inner?.render(),
    act: (name, el, ev) => inner?.act?.(name, el, ev),
    destroy() {
      gone = true;
      inner?.destroy();
    },
  };
}

type Stage = "intro" | "warmup" | "menu" | "play" | "done";

/** Solo practice: the engine's warm-up first, then Sprint, Race to 10 or Survival at the kid's own level. */
export function practiceScreen(ctx: Ctx): Screen {
  let learner = (ctx.memory.get("learner") as Learner | undefined) ?? newLearner();
  let stage: Stage = learner.warmupLeft > 0 ? "intro" : "menu";
  let gameId: LegacyGameId = "sprint";
  let state: GameState | null = null;
  let shownAt = 0;
  let pausedUntil = 0;
  let startedAt = 0;
  let view: PlayView | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;

  const save = () => ctx.memory.set("learner", learner);
  const stop = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };

  function snapshot(): PlaySnap {
    const st = state as GameState;
    const step = minigames[gameId].next(st);
    const last = st.answers.at(-1);
    const warm = stage === "warmup";
    const me = ctx.me();
    return {
      gameId,
      name: me.nickname,
      avatar: me.avatar,
      seat: avatarSeat(me.avatar),
      stage: step.done ? "wait" : "play",
      startsAt: 0,
      endsAt: startedAt + SOLO_CAP_MS[gameId],
      durationMs: SOLO_CAP_MS[gameId],
      question: step.done ? null : step.question,
      answered: st.answers.length,
      lastRight: last?.right ?? null,
      lastPoints: last?.points ?? 0,
      score: st.score,
      unit: "points",
      pending: false,
      streak: st.streak,
      right: st.right,
      target: st.config.target ?? 10,
      lives: gameId === "survival" ? st.lives : null,
      livesMax: st.config.lives ?? 3,
      pausedUntil,
      rank: null,
      waitKey: "roundOver",
      warmup: warm
        ? { n: Math.min(WARMUP_QUESTIONS, st.answers.length + 1), total: WARMUP_QUESTIONS }
        : null,
    };
  }

  function begin(id: LegacyGameId, warm: boolean): void {
    gameId = warm ? "sprint" : id;
    const pool = warm
      ? warmupPool(defaultCatalog)
      : unlockedSkills(learner, defaultCatalog).map((s) => s.id);
    state = minigames[gameId].init({
      gameId,
      catalog: defaultCatalog,
      seed: randomToken(8),
      playerId: "solo",
      mode: "own-level",
      skillIds: pool,
      learner,
      durationMs: warm ? WARMUP_CLOCK_MS : SOLO_CAP_MS[gameId],
      target: 10,
      lives: 3,
    });
    stage = warm ? "warmup" : "play";
    startedAt = Date.now();
    shownAt = startedAt;
    pausedUntil = 0;
    view = null;
    draw();
    stop();
    timer = setInterval(tick, 250);
  }

  function answer(value: AnswerValue): void {
    if (!state) return;
    const now = Date.now();
    const step = minigames[gameId].next(state);
    if (step.done || now < pausedUntil) return;
    const out = minigames[gameId].answer(
      state,
      step.question,
      value,
      Math.max(MIN_ELAPSED_MS, now - shownAt),
    );
    if (!out.outcome) return;
    state = out.state;
    learner = state.learner;
    save();
    pausedUntil = now + out.outcome.points.pauseMs;
    shownAt = pausedUntil;
    check(now);
  }

  /** Ends the run when the game's own rule says so, when the warm-up is used up, or when the clock runs out. */
  function check(now: number): void {
    if (!state) return;
    const over = minigames[gameId].next(state).done;
    const warmDone = stage === "warmup" && state.learner.warmupLeft === 0;
    const late = stage === "play" && now >= startedAt + SOLO_CAP_MS[gameId];
    if (over || warmDone || late) finish();
    else view?.sync(snapshot());
  }

  function finish(): void {
    stop();
    const warm = stage === "warmup";
    learner = (state as GameState).learner;
    save();
    stage = warm ? "menu" : "done";
    if (warm) ctx.announce(ui("warmupDone"));
    draw();
  }

  function tick(): void {
    check(Date.now());
    view?.tick();
  }

  function draw(): void {
    const me = ctx.me();
    if (stage !== "play" && stage !== "warmup") view = null;
    if (stage === "intro") {
      render(
        ctx.root,
        `<div class="narrow stack"><h1>${esc(ui("warmup"))}</h1><p class="lead">${esc(ui("warmupIntro"))}</p><button class="btn primary big" type="button" data-act="warmup" data-fid="go">${esc(ui("play"))}</button><button class="btn" type="button" data-act="home">${esc(ui("back"))}</button></div>`,
      );
    } else if (stage === "menu") {
      const note = learner.answered > 0 && learner.warmupLeft === 0 ? ui("warmupDone") : "";
      render(
        ctx.root,
        `<div class="narrow stack"><h1>${esc(ui("chooseGame"))}</h1>${note ? `<p class="lead">${esc(note)}</p>` : ""}<div class="stack">${GAMES.map(
          (g) =>
            `<button class="btn big game" type="button" data-act="game" data-game="${g}" data-fid="g-${g}"><strong>${esc(gameName(g))}</strong><span>${esc(ui(`gameInfo.${g}`))}</span></button>`,
        ).join(
          "",
        )}<button class="btn big game" type="button" data-act="bingo" data-fid="g-bingo"><strong>${esc(gameName("bingo"))}</strong><span>${esc(ui("gameInfo.bingo"))}</span></button><button class="btn big game" type="button" data-act="pinit" data-fid="g-pinit"><strong>${esc(gameName("pinit"))}</strong><span>${esc(ui("gameInfo.pinit"))}</span></button></div><button class="btn" type="button" data-act="home">${esc(ui("back"))}</button></div>`,
      );
    } else if (stage === "done" && state) {
      const r = minigames[gameId].result(state);
      render(
        ctx.root,
        `<div class="narrow stack"><h1>${esc(ui("results"))}</h1>${resultsHtml({
          name: me.nickname,
          avatar: me.avatar,
          seat: avatarSeat(me.avatar),
          score: r.score,
          right: r.right,
          wrong: r.wrong,
          bestStreak: r.bestStreak,
          fastestRightMs: r.fastestRightMs,
        })}<button class="btn primary big" type="button" data-act="menu" data-fid="again">${esc(ui("playAgain"))}</button><button class="btn" type="button" data-act="home">${esc(ui("home"))}</button></div>`,
      );
    } else if (state) {
      render(ctx.root, `<div data-play></div>`);
      view = new PlayView(ctx.root.querySelector("[data-play]") as HTMLElement, {
        answer,
        announce: ctx.announce,
      });
      view.sync(snapshot());
    }
  }

  return {
    render: draw,
    act(name, el) {
      if (view?.act(name, el)) return;
      if (name === "warmup") begin("sprint", true);
      else if (name === "game") begin(el.dataset.game as LegacyGameId, false);
      else if (name === "bingo") void import("./bingo.ts").then((m) => ctx.go(m.bingoScreen));
      else if (name === "pinit") ctx.go(pinSolo);
      else if (name === "menu") {
        stage = "menu";
        draw();
      } else if (name === "home") {
        ctx.go(homeScreen);
      }
    },
    keydown(ev) {
      if (stage === "play" || stage === "warmup") view?.key(ev);
    },
    destroy: stop,
  };
}
