import { defaultCatalog, type Learner, newLearner, unlockedSkills } from "@getsmartr/core";
import {
  COUNTDOWN_MS,
  type GameDriver,
  GULP,
  type GulpFish,
  levelsFromLearner,
  loadGame,
  randomToken,
} from "@getsmartr/rooms";
import { CONFIG } from "./arena-rules.ts";
import { render } from "./dom.ts";
import { gulpCrowd, gulpScene, type Swimmer, sizeOf, spot } from "./gulp-scene.ts";
import { homeScreen } from "./home.ts";
import { gameName, ui, word } from "./i18n.ts";
import { finished } from "./picker.ts";
import type { Ctx, Screen } from "./screen.ts";
import type { Seated } from "./sea/board.ts";
import { type SeaRound, seaChips, seaRound } from "./sea/board.ts";
import { classOverlay } from "./sea/class.ts";
import { seaFrame } from "./sea/frame.ts";
import { sea } from "./sea/stage.ts";
import { formatClock } from "./view.ts";

// The board, the class screen and the solo game are one file, as Shark Nap's are.

export type GulpView = {
  n: number;
  run: number;
  score: number;
  size: number;
  fish: GulpFish[];
  /** Until when, in ms into the round, the child can eat nothing. */
  dizzyUntil: number;
  wrong: number;
  last: { id: number; text: string; value: number; ok: boolean } | null;
};

export type GulpRound = SeaRound<GulpView>;

/** "You are a turtle now", from turtle up. */
const grownInto = (size: number) =>
  [
    "",
    word("You're a turtle!", "Teknős lettél!"),
    word("You're a shark!", "Cápa lettél!"),
    word("You're a whale!", "Bálna lettél!"),
  ][size] as string;
const eaten = (n: number) => word(`${n} eaten`, `Megevett halak:\u00a0${n}`);
const whales = (swimmers: readonly Swimmer[]) =>
  swimmers.filter((f) => sizeOf(f.score) === GULP.sizes.length - 1).length;
const ARROWS: Record<string, number> = {
  ArrowUp: -1,
  ArrowLeft: -1,
  ArrowDown: 1,
  ArrowRight: 1,
};

/** A room round's part of the player state, as the board reads it. */
export const gulpRound = seaRound<GulpView>;

export function gulpBoard(
  root: HTMLElement,
  send: (a: Record<string, unknown>) => void,
  /** A room round counts in over the board; a game played alone has its own cover there. */
  counting = true,
) {
  const f = seaFrame(root);
  const stage = f.canvas.parentElement as HTMLElement;
  stage.closest(".sea")?.classList.add("gulp");
  stage.insertAdjacentHTML(
    "beforeend",
    `<div class="gulp-goal"><b role="status"></b><span aria-hidden="true">${"<i></i>".repeat(GULP.run)}</span></div>\
<div class="gulp-fish">${'<button type="button"></button>'.repeat(6)}</div><p class="sr" role="status"></p>`,
  );
  const get = (q: string) => stage.querySelector(q) as HTMLElement;
  const [goal, dots, told] = [get(".gulp-goal b"), get(".gulp-goal span"), get("p.sr")];
  const buttons = [...stage.querySelectorAll<HTMLButtonElement>(".gulp-fish button")];
  const scene = gulpScene();
  let round: GulpRound | undefined;
  let v: GulpView | null = null;
  let shout: ReturnType<typeof setTimeout> | undefined;
  /** The round time of the last tap: dizziness counts from it, not from when the creature arrives. */
  let tapped = 0;

  const left = () => (round ? round.startsAt + round.durationMs - Date.now() : 0);
  const ms = () => (round?.started ? Math.max(0, Date.now() - round.startsAt) : 0);
  const open = () => !!v && !!round?.started && !round.waiting && left() > 0;
  const dizzy = () => !!v && ms() < v.dizzyUntil;

  function say(words: string): void {
    clearTimeout(shout);
    f.big.textContent = words;
    f.big.className = "sea-big on";
    shout = setTimeout(() => {
      f.big.className = "sea-big";
    }, 1500);
  }

  function eat(fish: GulpFish | undefined): void {
    if (!fish || !open() || dizzy() || scene.busy()) return;
    scene.aim(fish);
    tapped = ms();
    send({ id: fish.id });
  }
  f.canvas.addEventListener("pointerdown", (e) => {
    if (!v) return;
    const box = f.canvas.getBoundingClientRect();
    const [x, y] = [e.clientX - box.left, e.clientY - box.top];
    // The nearest fish or sum: rows are close together and a child's finger is wide.
    let best: GulpFish | undefined;
    let close = 62 * water.stage.u;
    for (const fish of v.fish) {
      const p = spot(water.stage, fish, ms());
      const d = Math.hypot((p.x - x) * 0.8, p.y + 6 * water.stage.u - y);
      if (d < close) [best, close] = [fish, d];
    }
    eat(best);
  });
  for (const [row, button] of buttons.entries())
    button.addEventListener("click", () => eat(v?.fish.find((fish) => fish.lane === row)));
  const arrows = (e: KeyboardEvent) => {
    const step = ARROWS[e.key];
    const at = e.target as Element;
    if (!step || !root.isConnected || !open() || e.metaKey || e.ctrlKey || e.altKey) return;
    if (at.closest("input, textarea, select")) return;
    e.preventDefault();
    const now = buttons.indexOf(at as HTMLButtonElement);
    const next = now < 0 ? 0 : (now + step + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };
  document.addEventListener("keydown", arrows);

  /** What the news between two views says, once the child's creature has reached the fish. */
  function news(was: GulpView, now: GulpView): void {
    const { last } = now;
    if (!last || last.id === was.last?.id) return;
    const sum = `${last.text} = ${last.value}`;
    const banner = last.ok && (now.n !== was.n || now.size > was.size);
    scene.answer(last.id, last.ok, banner ? "" : sum, () => {
      if (!last.ok) {
        const s = Math.max(1, Math.round((now.dizzyUntil - tapped) / 1000));
        told.textContent = word(`${sum}. Dizzy for ${s} seconds.`, `${sum}. Szédülés: ${s} mp.`);
      } else {
        const next =
          now.n === was.n ? "" : word(` Now eat ${now.n}.`, ` Most ezt edd meg: ${now.n}.`);
        told.textContent = `${sum}.${next}`;
        if (now.size > was.size) say(grownInto(now.size));
        else if (next) say(next.trim());
      }
    });
  }

  function show(): void {
    if (!round) return;
    const over = round.started && left() <= 0;
    f.title.textContent = gameName("gulp");
    f.score.textContent = eaten(v?.score ?? 0);
    const time = round.started ? left() : round.durationMs;
    f.time.textContent = formatClock(Math.max(0, Math.min(round.durationMs, time)));
    const want = !v || !round.started || over ? "" : v.n;
    const words = over
      ? word("Time is up.", "Lejárt az idő.")
      : want === ""
        ? ""
        : word(`Eat what makes ${want}`, `Edd meg, ami ennyi: ${want}`);
    if (goal.textContent !== words) goal.textContent = words;
    goal.hidden = !words;
    dots.hidden = want === "";
    for (const [i, dot] of [...dots.children].entries())
      dot.classList.toggle("on", i < (v?.run ?? 0));
    if (counting) {
      f.over.hidden = round.started;
      f.over.textContent = round.started
        ? ""
        : String(Math.max(1, Math.ceil((round.startsAt - Date.now()) / 1000)));
    }
  }

  const water = sea(f.canvas, (s) => {
    const now = ms();
    const fish = round?.started ? (v?.fish ?? []) : [];
    const row = buttons.indexOf(document.activeElement as HTMLButtonElement);
    scene.draw(s, { fish, size: v?.size ?? 0, score: v?.score ?? 0, dizzy: dizzy(), row }, now);
    // Each button follows its fish.
    for (const [lane, button] of buttons.entries()) {
      const one = fish.find((x) => x.lane === lane);
      button.hidden = !one;
      if (!one) continue;
      if (button.textContent !== one.text) button.textContent = one.text;
      const p = spot(s, one, now);
      button.style.transform = `translate(${p.x}px,${p.y}px)`;
    }
  });
  const clock = setInterval(() => {
    if (!round?.started && round && Date.now() >= round.startsAt) round.started = true;
    show();
  }, 200);

  return {
    root,
    /** The layer over the board, for a count-in or a game played alone. */
    over: f.over,
    sync(next: GulpRound) {
      const was = v;
      round = next;
      v = next.view;
      if (v && was) news(was, v);
      seaChips(f.chips, next);
      show();
    },
    stop() {
      water.stop();
      clearInterval(clock);
      clearTimeout(shout);
      document.removeEventListener("keydown", arrows);
      f.remove();
    },
  };
}

/** Every child at their own size on the big screen, and how many are whales. */
export function gulpClass(shut: () => void) {
  const screen = classOverlay(gameName("gulp"), shut);
  const crowd = gulpCrowd();
  let swimmers: Swimmer[] = [];
  let times = { startAt: 0, endsAt: 0 };
  const { stop } = sea(screen.canvas, (s) => {
    crowd(s, swimmers);
    const n = whales(swimmers);
    screen.head(
      word(`${n} ${n === 1 ? "whale" : "whales"}`, `Bálnák: ${n}`),
      times.endsAt - Math.max(Date.now(), times.startAt),
      "",
    );
  });
  return {
    update(
      seats: readonly { id: string; name: string; state: unknown }[],
      startAt: number,
      endsAt: number,
    ) {
      swimmers = seats.map(({ id, name, state }) => ({
        id,
        name,
        score: (state as { score: number }).score,
      }));
      times = { startAt, endsAt };
    },
    remove() {
      stop();
      screen.remove();
    },
  };
}

const SPEEDS = [
  ["slow", "Slow", "Lassú"],
  ["medium", "Medium", "Közepes"],
  ["fast", "Fast", "Gyors"],
] as const;

/** The sums a child has unlocked on this device, each at the level they have reached. */
function ownSums(learner: Learner) {
  const skills = unlockedSkills(learner, defaultCatalog)
    .filter((s) => /^(add|sub|mul|div)$/.test(s.gen))
    .map((s) => s.id);
  return { skills, levels: levelsFromLearner(defaultCatalog, learner, skills, {}) };
}

/** The room's driver runs only in this tab, with no host, relay or saved score. */
export function gulpSoloScreen(ctx: Ctx): Screen {
  let board: ReturnType<typeof gulpBoard> | undefined;
  let driver: GameDriver;
  let state: unknown;
  let startsAt = Infinity;
  let speed = "medium";
  let disposed = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  const duration = CONFIG.gulp.durationMs;
  const over = () => Date.now() >= startsAt + duration;
  const view = () => driver.view(state, "p1") as GulpView;

  function deal() {
    const learner = (ctx.memory.get("learner") as Learner | undefined) ?? newLearner();
    const { skills, levels } = ownSums(learner);
    state = driver.init({
      seats: [{ id: "p1", levels, learner }],
      seed: randomToken(8),
      catalog: defaultCatalog,
      skills,
      mode: "own-level",
      levels: {},
      settings: { swim: speed },
    });
  }
  function sync() {
    board?.sync({
      id: "p1",
      view: view(),
      started: Date.now() >= startsAt,
      startsAt,
      durationMs: duration,
    });
  }
  /** The cover over the board: how to start, the count-in, then how it went. */
  function cover() {
    if (!board) return;
    const el = board.over;
    const waiting = startsAt === Infinity;
    const done = !waiting && over();
    const count = !waiting && Date.now() < startsAt;
    el.hidden = !waiting && !count && !done;
    if (el.hidden) return;
    if (count) {
      el.textContent = String(Math.ceil((startsAt - Date.now()) / 1000));
      return;
    }
    const { score, size } = view();
    const head = done ? eaten(score) : gameName("gulp");
    const words = done
      ? [
          word("Still a little fish.", "Még kicsi hal vagy."),
          word("You grew into a turtle.", "Teknős lett belőled."),
          word("You grew into a shark.", "Cápa lett belőled."),
          word("You grew into a whale.", "Bálna lett belőled."),
        ][size]
      : word(
          "Tap the fish whose sum makes your number. Eat enough and you grow into a whale.",
          "Koppints arra a halra, amelyiknek a művelete a számodat adja. Ha sokat eszel, bálna leszel!",
        );
    const swim = done
      ? ""
      : `<label><span>${word("Fish swim", "A halak úszása")}</span> <select>${SPEEDS.map(([id, en, hu]) => `<option value="${id}"${id === speed ? " selected" : ""}>${word(en, hu)}</option>`).join("")}</select></label>`;
    const html = `<div class="panel"><h1>${head}</h1><p>${words}</p>${swim}${done ? finished(ctx, "gulp") : ""}<button type="button" class="btn${done ? "" : " primary"}" data-act="start">${done ? ui("playAgain") : word("Play", "Játék")}</button></div>`;
    // Written only when it changes, so an open list is not closed under the child.
    if (el.dataset.html !== html) {
      el.dataset.html = html;
      render(el, html);
    }
  }
  function init() {
    board?.stop();
    render(
      ctx.root,
      `<div class="stack"><div data-gulp></div><button type="button" class="btn" data-act="home"></button></div>`,
    );
    board = gulpBoard(
      ctx.root.querySelector("[data-gulp]") as HTMLElement,
      (a) => {
        if (over() || Date.now() < startsAt) return;
        const move = driver.stamp?.(state, a, [{ state }], Date.now() - startsAt) ?? a;
        const next = driver.act(state, "p1", move, 0);
        if (next === state) return;
        state = next;
        sync();
      },
      false,
    );
    show();
  }
  function show() {
    if (!board) return;
    (ctx.root.querySelector("[data-act=home]") as HTMLElement).textContent = ui("back");
    sync();
    cover();
  }
  function play() {
    const list = board?.over.querySelector("select");
    if (list) speed = list.value;
    startsAt = Date.now() + COUNTDOWN_MS;
    deal();
    if (board) delete board.over.dataset.html;
    init();
    clearInterval(timer);
    timer = setInterval(() => {
      const next = driver.tick?.(state, Math.max(0, Math.min(duration, Date.now() - startsAt)));
      if (next !== undefined && next !== state) {
        state = next;
        sync();
      }
      cover();
      if (over()) clearInterval(timer);
    }, 100);
  }
  void loadGame("gulp")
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
    render: show,
    act(name) {
      if (name === "home") ctx.go(homeScreen);
      if (name === "start") play();
    },
    destroy() {
      disposed = true;
      clearInterval(timer);
      board?.stop();
    },
  };
}

export const seat = (seated: Seated) => seated(gulpBoard, gulpRound);
