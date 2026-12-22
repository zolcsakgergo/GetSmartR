import { defaultCatalog, type Learner, newLearner, unlockedSkills } from "@getsmartr/core";
import {
  COUNTDOWN_MS,
  type GameDriver,
  levelsFromLearner,
  loadGame,
  randomToken,
} from "@getsmartr/rooms";
import { CONFIG } from "./arena-rules.ts";
import { render } from "./dom.ts";
import { homeScreen } from "./home.ts";
import { lang, ui } from "./i18n.ts";
import type { Ctx, Screen } from "./screen.ts";
import { zooBoard } from "./zoo.ts";

const ROUND_MS = CONFIG.zoo.durationMs;
/** The room's driver runs only in this tab, with no host, relay or saved score. */
export function zooSoloScreen(ctx: Ctx): Screen {
  let board: ReturnType<typeof zooBoard> | undefined;
  let driver: GameDriver;
  let state: unknown;
  let startedAt = Infinity;
  // As in a room, a card's time runs from the last accepted answer, or from Go for the first.
  let shownAt = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  let disposed = false;
  const timedOut = () => Date.now() >= startedAt + ROUND_MS;

  function init() {
    const learner = (ctx.memory.get("learner") as Learner | undefined) ?? newLearner();
    const skills = unlockedSkills(learner, defaultCatalog)
      .filter((k) => /^(add|sub|mul|div)$/.test(k.gen))
      .map((k) => k.id);
    const levels = levelsFromLearner(defaultCatalog, learner, skills, {});
    state = driver.init({
      seats: [{ id: "p1", levels, learner }],
      seed: randomToken(8),
      catalog: defaultCatalog,
      skills,
      mode: "own-level",
      levels,
      settings: {},
    });
    board?.stop();
    render(
      ctx.root,
      `<div class="stack"><div data-zoo></div><button class="btn" data-act="home"></button></div>`,
    );
    board = zooBoard(
      ctx.root.querySelector("[data-zoo]") as HTMLElement,
      (a) => {
        if (timedOut()) return;
        const now = Date.now();
        const move = driver.stamp?.(state, a, [{ state }]) ?? a;
        const next = driver.act(state, "p1", move, now - shownAt);
        if (next === state) return;
        state = next;
        shownAt = now;
        show();
      },
      `<button class="btn primary" data-act="start"></button><button class="btn primary" data-act="again"></button>`,
    );
    show();
  }
  function show() {
    if (!board) return;
    const done = driver.finished(state) || timedOut();
    if (done) clearInterval(timer);
    const button = (action: string, label: string, hide = false) => {
      const el = ctx.root.querySelector(`[data-act=${action}]`) as HTMLButtonElement;
      el.hidden = hide;
      el.textContent = label;
    };
    button("start", lang() === "en" ? "Start race" : "Verseny indítása", startedAt !== Infinity);
    button("again", ui("playAgain"), !done);
    button("home", ui("back"));
    board.sync({
      id: "p1",
      nickname: ctx.me().nickname,
      round: {
        hosted: { view: { ...driver.view(state, "p1"), shownAt }, ack: 0, seq: 0 },
        startsAtLocal: startedAt,
        started: Date.now() >= startedAt,
        start: { durationMs: ROUND_MS },
      },
    });
  }
  void loadGame("zoo")
    .then((game) => {
      if (disposed) return;
      driver = game;
      init();
    })
    .catch(() => {
      if (!disposed) ctx.go(homeScreen);
    });
  return {
    render: show,
    act(name) {
      if (name === "home") ctx.go(homeScreen);
      if (name === "start" || name === "again") {
        startedAt = Date.now() + COUNTDOWN_MS;
        shownAt = startedAt;
        if (name === "again") init();
        else show();
        let counting = true;
        timer = setInterval(() => {
          if (counting && Date.now() >= startedAt) {
            counting = false;
            show();
          } else if (timedOut()) show();
          else board?.tick();
        }, 200);
      }
    },
    destroy() {
      disposed = true;
      clearInterval(timer);
      board?.stop();
    },
  };
}
