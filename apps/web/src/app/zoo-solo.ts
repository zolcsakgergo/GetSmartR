import "./zoo-solo.css";
import { defaultCatalog, newLearner } from "@getsmartr/core";
import {
  COUNTDOWN_MS,
  type GameDriver,
  randomToken,
  type SumSource,
  ZOO_COURSE,
  ZOO_LONG_COURSE,
} from "@getsmartr/rooms";
import { CONFIG } from "./arena-rules.ts";
import { render } from "./dom.ts";
import { homeScreen } from "./home.ts";
import { lang, ui } from "./i18n.ts";
import { finished } from "./picker.ts";
import type { Ctx, Screen } from "./screen.ts";
import { zooBoard } from "./zoo.ts";
import { ghost, keep, pacesAt, type Run, reach, rivalFor } from "./zoo-ghost.ts";

/** The two race lengths: minutes on the clock and paces to the waterfall, the class default first. */
const LENGTHS = [
  { minutes: 5, durationMs: CONFIG.zoo.durationMs, course: ZOO_LONG_COURSE },
  { minutes: 3, durationMs: 180_000, course: ZOO_COURSE },
] as const;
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
export function zooSoloScreen(ctx: Ctx, driver: GameDriver): Screen {
  let board: ReturnType<typeof zooBoard> | undefined;
  let state: unknown;
  let startedAt = Infinity;
  // As in a room, a card's time runs from the last accepted answer, or from Go for the first.
  let shownAt = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  let announced = false;
  let level = START_LEVEL;
  let length: (typeof LENGTHS)[number] = LENGTHS[0];
  /** This race as it is run, the last one it is run against, and the paces that one was last drawn at. */
  let run: Run = { course: length.course, at: [] };
  let rival: Run | undefined;
  let drawn = 0;
  const timedOut = () => Date.now() >= startedAt + length.durationMs;

  function deal() {
    state = driver.init({
      seats: [{ id: "p1", levels: {}, learner: newLearner() }],
      seed: randomToken(8),
      catalog: defaultCatalog,
      skills: [],
      mode: "own-level",
      levels: {},
      settings: { startLevel: level, course: length.course },
      ladder: LEVELS.map((l) => l.from),
    });
  }
  function init() {
    deal();
    announced = false;
    board?.stop();
    render(ctx.root, `<div class="stack"><div data-zoo></div></div>`);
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
        reach(run, driver.view(state, "p1").paces as number, now - startedAt);
        show();
      },
      `<div class="zoo-reward" data-done></div><label class="zoo-level"><span></span><select>${LEVELS.map((_, i) => `<option value="${i}"></option>`).join("")}</select></label><label class="zoo-level zoo-length"><span></span><select>${LENGTHS.map((l) => `<option value="${l.minutes}"></option>`).join("")}</select></label><button class="btn primary" data-act="start"></button><button class="btn" data-act="again"></button><button class="btn" data-act="home"></button>`,
    );
    (ctx.root.querySelector(".zoo-level select") as HTMLSelectElement).value = String(level);
    (ctx.root.querySelector(".zoo-length select") as HTMLSelectElement).value = String(
      length.minutes,
    );
    show();
  }
  function show() {
    if (!board) return;
    const done = driver.finished(state) || timedOut();
    if (done) clearInterval(timer);
    // Only a race run to its end is kept: one left half way does not replace it.
    if (done) keep(run);
    // A race that is over holds the last one where it stood then, however late this is drawn.
    const home = run.at.length === run.course;
    const ms = done
      ? home
        ? (run.at.at(-1) as number)
        : length.durationMs
      : Date.now() - startedAt;
    const last = rival && ghost(rival, run, ms, done);
    drawn = last?.paces ?? 0;
    const after = ctx.root.querySelector("[data-done]") as HTMLElement;
    after.innerHTML = done ? finished(ctx, "zoo") : "";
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
    const lengths = ctx.root.querySelector(".zoo-length") as HTMLElement;
    lengths.hidden = chooser.hidden;
    (lengths.firstElementChild as Element).textContent = en ? "Race length" : "A verseny hossza";
    for (const [i, option] of [...lengths.querySelectorAll("option")].entries())
      option.textContent = ui("minutesN", { n: LENGTHS[i]?.minutes ?? 5 });
    button("start", en ? "Start race" : "Verseny indítása", startedAt !== Infinity);
    button("again", ui("playAgain"), !done);
    button("home", ui("back"));
    board.root.classList.toggle("zoo-solo-done", done);
    board.sync({
      ghost: last,
      id: "p1",
      nickname: ctx.me().nickname,
      round: {
        hosted: { view: { ...driver.view(state, "p1"), shownAt }, ack: 0, seq: 0 },
        startsAtLocal: startedAt,
        started: Date.now() >= startedAt,
        start: { durationMs: length.durationMs, settings: { course: length.course } },
      },
    });
    if (done && !announced) {
      announced = true;
      board.root
        .querySelector(".zoo-dock")
        ?.append(chooser, lengths, board.root.querySelector(".zoo-cracked") as Element);
      const heading = board.root.querySelector<HTMLElement>(".zoo-say b");
      heading?.setAttribute("tabindex", "-1");
      heading?.focus({ preventScroll: true });
    }
  }
  init();
  return {
    busy: () => startedAt !== Infinity && !timedOut() && !driver.finished(state),
    render: show,
    input(e) {
      const select = e.target as HTMLSelectElement;
      if (startedAt !== Infinity || !select.matches(".zoo-length select")) return;
      length = LENGTHS.find((l) => String(l.minutes) === select.value) ?? LENGTHS[0];
      run = { course: length.course, at: [] };
      // Dealt again, so that the track shown, and fetched, is the one now chosen.
      deal();
      show();
    },
    act(name) {
      if (name === "home") ctx.go(homeScreen);
      if (name === "start" || name === "again") {
        level = Number((ctx.root.querySelector(".zoo-level select") as HTMLSelectElement).value);
        const minutes = (ctx.root.querySelector(".zoo-length select") as HTMLSelectElement).value;
        length = LENGTHS.find((l) => String(l.minutes) === minutes) ?? LENGTHS[0];
        scrollTo(0, 0);
        startedAt = Date.now() + COUNTDOWN_MS;
        shownAt = startedAt;
        run = { course: length.course, at: [] };
        rival = rivalFor(length.course);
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
          } else if (timedOut() || (rival && pacesAt(rival, Date.now() - startedAt) !== drawn))
            show();
          else board?.tick();
        }, 200);
      }
    },
    solo: true,
    destroy() {
      clearInterval(timer);
      board?.stop();
    },
  };
}
