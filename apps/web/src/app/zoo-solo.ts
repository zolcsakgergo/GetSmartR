import { defaultCatalog, type Learner, newLearner, unlockedSkills } from "@getsmartr/core";
import {
  type GameDriver,
  levelsFromLearner,
  loadGame,
  type PlayerState,
  randomToken,
} from "@getsmartr/rooms";
import { esc, render } from "./dom.ts";
import { homeScreen } from "./home.ts";
import { ui } from "./i18n.ts";
import type { Ctx, Screen } from "./screen.ts";
import { type ZooView, zooBoard } from "./zoo.ts";

const ROUND_MS = 180_000;
/**
 * Zoo Escape alone: the room's own driver run in this tab, with no host, relay or classmates. The round is the
 * three minutes of a room's; nothing is saved, so a reload or a new tab starts clean.
 */
export function zooSoloScreen(ctx: Ctx): Screen {
  let board: ReturnType<typeof zooBoard> | null = null;
  let driver: GameDriver | null = null;
  let state: unknown;
  let startedAt = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  const timedOut = () => Date.now() >= startedAt + ROUND_MS;

  async function begin(): Promise<void> {
    const learner = (ctx.memory.get("learner") as Learner | undefined) ?? newLearner();
    const skills = unlockedSkills(learner, defaultCatalog)
      .filter((k) => /^(add|sub|mul|div)$/.test(k.gen))
      .map((k) => k.id);
    const levels = levelsFromLearner(defaultCatalog, learner, skills, {});
    driver ??= await loadGame("zoo");
    state = driver.init({
      seats: [{ id: "p1", levels, learner }],
      seed: randomToken(8),
      catalog: defaultCatalog,
      skills,
      mode: "own-level",
      levels,
      settings: {},
    });
    startedAt = Date.now();
    clearInterval(timer);
    timer = setInterval(() => (timedOut() ? show() : board?.tick()), 250);
    draw();
  }

  function show(): void {
    if (!board || !driver) return;
    const ended = timedOut();
    const view = driver.view(state, "p1") as ZooView;
    if (ended) clearInterval(timer);
    board.sync({
      id: "p1",
      nickname: ctx.me().nickname,
      phase: ended ? "results" : "playing",
      round: {
        hosted: { view, ack: 0, seq: 0 },
        startsAtLocal: startedAt,
        start: { durationMs: ROUND_MS },
      },
    } as unknown as PlayerState);
  }

  function draw(): void {
    board?.stop();
    render(
      ctx.root,
      `<div class="narrow stack"><div data-zoo></div><button class="btn primary big" data-act="again" data-fid="again">${esc(ui("playAgain"))}</button><button class="btn" data-act="home">${esc(ui("back"))}</button></div>`,
    );
    board = zooBoard(
      ctx.root.querySelector("[data-zoo]") as HTMLElement,
      (a) => {
        if (!driver || timedOut()) return;
        state = driver.act(state, "p1", a, Date.now() - startedAt);
        show();
      },
      true,
    );
    show();
  }

  void begin().catch(() => ctx.go(homeScreen));
  return {
    render: () => driver && draw(),
    act(name) {
      if (name === "again") void begin();
      else if (name === "home") ctx.go(homeScreen);
    },
    destroy() {
      clearInterval(timer);
      board?.stop();
    },
  };
}
