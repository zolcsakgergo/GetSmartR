import { defaultCatalog, newLearner } from "@getsmartr/core";
import {
  COUNTDOWN_MS,
  type GameDriver,
  loadGame,
  randomToken,
  type SeatInfo,
} from "@getsmartr/rooms";
import { CONFIG } from "../arena-rules.ts";
import { render } from "../dom.ts";
import { homeScreen } from "../home.ts";
import { gameName, ui, word } from "../i18n.ts";
import { finished } from "../picker.ts";
import type { Ctx, Screen } from "../screen.ts";
import type { SeaRound } from "./board.ts";

type SeaId = "nap" | "gulp" | "reef" | "juggle";
type Board<View> = { over: HTMLElement; sync(round: SeaRound<View>): void; stop(): void };
type SoloOptions<View> = {
  setting: string;
  label: [en: string, hu: string];
  choices: readonly (readonly [value: string, en: string, hu: string])[];
  initial: string;
  intro(): string;
  result(view: View): [heading: string, message: string];
  sums?(): Omit<SeatInfo, "id"> & { skills: string[] };
};

// The first-day sums for games that don't deal from the child's unlocked levels.
const SKILLS = ["add.within10", "sub.within10", "add.within20.nocarry", "sub.within20.noborrow"];

/** Runs a room driver in this tab, without a host or relay, and keeps its clock and cover in step. */
export function seaSolo<View>(
  ctx: Ctx,
  id: SeaId,
  makeBoard: (
    root: HTMLElement,
    move: (action: Record<string, unknown>) => void,
    counting: false,
  ) => Board<View>,
  options: SoloOptions<View>,
): Screen {
  let board: Board<View> | undefined;
  let driver: GameDriver;
  let state: unknown;
  let startsAt = Infinity;
  let choice = options.initial;
  let disposed = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  const duration = CONFIG[id].durationMs;
  const elapsed = () => Date.now() - startsAt;
  const over = (at: number) => at >= duration || driver.finished(state);
  const view = () => driver.view(state, "p1") as View;

  function deal() {
    const { skills, levels, learner } = options.sums?.() ?? {
      skills: SKILLS,
      levels: {},
      learner: newLearner(),
    };
    state = driver.init({
      seats: [{ id: "p1", levels, learner }],
      seed: randomToken(8),
      catalog: defaultCatalog,
      skills,
      mode: "own-level",
      levels: {},
      settings: { [options.setting]: choice },
    });
  }
  function sync() {
    board?.sync({
      id: "p1",
      view: view(),
      started: elapsed() >= 0,
      startsAt,
      durationMs: duration,
    });
  }
  function cover() {
    if (!board) return;
    const el = board.over;
    const at = elapsed();
    const waiting = startsAt === Infinity;
    const done = !waiting && over(at);
    const count = !waiting && at < 0;
    el.hidden = !waiting && !count && !done;
    if (el.hidden) return;
    if (count) {
      el.textContent = String(Math.ceil(-at / 1000));
      return;
    }
    const [head, words] = done ? options.result(view()) : [gameName(id), options.intro()];
    const extra = done
      ? finished(ctx, id)
      : `<label><span>${word(...options.label)}</span> <select>${options.choices.map(([value, en, hu]) => `<option value="${value}"${value === choice ? " selected" : ""}>${word(en, hu)}</option>`).join("")}</select></label>`;
    const html = `<div class="panel"><h1>${head}</h1><p>${words}</p>${extra}<button type="button" class="btn${done ? "" : " primary"}" data-act="start">${done ? ui("playAgain") : word("Play", "Játék")}</button></div>`;
    // Replacing an unchanged cover would close an open list or lose focus on the results.
    if (el.dataset.html !== html) {
      el.dataset.html = html;
      render(el, html);
    }
  }
  function move(action: Record<string, unknown>) {
    const at = elapsed();
    if (at < 0 || over(at)) return;
    const stamped = driver.stamp?.(state, action, [{ state }], at) ?? action;
    const next = driver.act(state, "p1", stamped, 0);
    if (next === state) return;
    state = next;
    sync();
    if (driver.finished(state)) cover();
  }
  function show() {
    if (!board) return;
    (ctx.root.querySelector("[data-act=home]") as HTMLElement).textContent = ui("back");
    sync();
    cover();
  }
  function init() {
    board?.stop();
    render(
      ctx.root,
      `<div class="stack"><div data-${id}></div><button type="button" class="btn" data-act="home"></button></div>`,
    );
    board = makeBoard(ctx.root.querySelector(`[data-${id}]`) as HTMLElement, move, false);
    show();
  }
  function play() {
    if (!board) return;
    const select = board.over.querySelector("select");
    if (select) choice = select.value;
    // Where the page is left when the game gives it back.
    scrollTo(0, 0);
    startsAt = Date.now() + COUNTDOWN_MS;
    deal();
    init();
    clearInterval(timer);
    timer = setInterval(() => {
      const next = driver.tick?.(state, Math.max(0, Math.min(duration, elapsed())));
      if (next !== undefined && next !== state) {
        state = next;
        sync();
      }
      cover();
      if (over(elapsed())) clearInterval(timer);
    }, 100);
  }
  void loadGame(id)
    .then((game) => {
      if (disposed) return;
      driver = game;
      deal();
      init();
    })
    .catch(() => {
      if (!disposed) ctx.go(homeScreen);
    });
  return {
    busy: () => startsAt < Infinity && !over(elapsed()),
    render: show,
    act(name) {
      if (name === "home") ctx.go(homeScreen);
      if (name === "start") play();
    },
    solo: true,
    destroy() {
      disposed = true;
      clearInterval(timer);
      board?.stop();
    },
  };
}
