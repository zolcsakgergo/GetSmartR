import { defaultCatalog, newLearner } from "@getsmartr/core";
import {
  COUNTDOWN_MS,
  type GameDriver,
  loadGame,
  randomToken,
  type SumSource,
} from "@getsmartr/rooms";
import { CONFIG } from "./arena-rules.ts";
import { render } from "./dom.ts";
import { homeScreen } from "./home.ts";
import { lang, ui } from "./i18n.ts";
import type { Ctx, Screen } from "./screen.ts";
import { zooBoard } from "./zoo.ts";

const ROUND_MS = CONFIG.zoo.durationMs;
const at = (skill: string, level: number, more?: Partial<SumSource>) => ({ skill, level, ...more });
/** The starting levels a child picks from, easiest first, each with the sums it draws from. */
const LEVELS: { name: [en: string, hu: string]; from: SumSource[] }[] = [
  { name: ["Sums to 10", "Számolás 10-ig"], from: [at("add.within10", 1), at("sub.within10", 1)] },
  {
    name: ["Doubles and halves", "Duplázás és felezés"],
    from: [
      at("add.within20.nocarry", 1, { twice: true }),
      at("sub.within20.noborrow", 1, { twice: true }),
    ],
  },
  {
    name: ["Sums to 20", "Számolás 20-ig"],
    from: [
      at("add.within20.nocarry", 1),
      at("sub.within20.noborrow", 1),
      at("add.within20.carry", 2),
      at("sub.within20.borrow", 2),
    ],
  },
  {
    name: ["Easy tables", "Könnyű szorzótáblák"],
    from: [at("times.tables2510", 2), at("times.allto10", 0)],
  },
  {
    name: ["All tables", "Minden szorzótábla"],
    from: [at("times.allto10", 2), at("div.facts", 2)],
  },
  {
    name: ["Hard tables", "Nehéz szorzótáblák"],
    from: [
      at("times.allto10", 2, { params: { tables: [6, 7, 8, 9, 11, 12], maxMultiplier: 12 } }),
      at("div.facts", 2, { params: { divisors: [6, 7, 8, 9, 11, 12], maxQuotient: 12 } }),
    ],
  },
];
/** The approved race settings' startLevel. */
const START_LEVEL = 2;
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
  let level = START_LEVEL;
  const timedOut = () => Date.now() >= startedAt + ROUND_MS;

  function deal() {
    state = driver.init({
      seats: [{ id: "p1", levels: {}, learner: newLearner() }],
      seed: randomToken(8),
      catalog: defaultCatalog,
      skills: [],
      mode: "own-level",
      levels: {},
      settings: { startLevel: level },
      ladder: LEVELS.map((l) => l.from),
    });
  }
  function init() {
    deal();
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
      `<label class="zoo-level"><span></span><select>${LEVELS.map((_, i) => `<option value="${i}"></option>`).join("")}</select></label><button class="btn primary" data-act="start"></button><button class="btn primary" data-act="again"></button>`,
    );
    (ctx.root.querySelector(".zoo-level select") as HTMLSelectElement).value = String(level);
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
    const en = lang() === "en";
    const chooser = ctx.root.querySelector(".zoo-level") as HTMLElement;
    chooser.hidden = startedAt !== Infinity && !done;
    (chooser.firstElementChild as Element).textContent = en ? "Start at" : "Kezdő szint";
    for (const [i, option] of [...chooser.querySelectorAll("option")].entries())
      option.textContent = LEVELS[i]?.name[en ? 0 : 1] ?? "";
    button("start", en ? "Start race" : "Verseny indítása", startedAt !== Infinity);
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
        level = Number((ctx.root.querySelector(".zoo-level select") as HTMLSelectElement).value);
        startedAt = Date.now() + COUNTDOWN_MS;
        shownAt = startedAt;
        if (name === "again") init();
        else {
          deal();
          show();
        }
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
