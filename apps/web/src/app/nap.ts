import { defaultCatalog, newLearner } from "@getsmartr/core";
import {
  COUNTDOWN_MS,
  type GameDriver,
  loadGame,
  type PlayerRound,
  type PlayerState,
  randomToken,
} from "@getsmartr/rooms";
import { CONFIG } from "./arena-rules.ts";
import { render } from "./dom.ts";
import { homeScreen } from "./home.ts";
import { gameName, lang, ui, word } from "./i18n.ts";
import { type Fish, napScene, type Phase } from "./nap-scene.ts";
import type { Ctx, Screen } from "./screen.ts";
import { classOverlay } from "./sea/class.ts";
import { seaFrame } from "./sea/frame.ts";
import { sea } from "./sea/stage.ts";
import { formatClock } from "./view.ts";

// The board, the class screen and the solo game are one file: apart, they cost the page more bytes than its limit has.

export type NapView = {
  ph: Phase;
  n: number;
  prompt: string;
  carry: number;
  score: number;
  /** What swimming home with the pearls carried now would add. */
  worth: number;
  out: boolean;
  lost: number;
  caught: number;
  last: { text: string; solution: number; ok: boolean; dropped: boolean } | null;
};

export type NapRound = {
  id: string;
  /** The view and how many moves are sent and answered; a move waits for the one before. */
  view: NapView | null;
  waiting?: boolean;
  started: boolean;
  startsAt: number;
  durationMs: number;
  board?: PlayerRound["board"];
};

/** How a child's place reads on a chip. */
const place = (n: number) =>
  lang() === "hu"
    ? `${n}.`
    : `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th"}`;

/** A room round's part of the player state, as the board reads it. */
export function napRound(s: PlayerState): NapRound | null {
  const r = s.round;
  if (!r) return null;
  const h = r.hosted;
  return {
    id: s.id ?? "",
    view: (h?.view as NapView | undefined) ?? null,
    waiting: !!s.hostAway || (!!h && h.seq > h.ack && !h.resync),
    started: r.started,
    startsAt: r.startsAtLocal,
    durationMs: r.start.durationMs,
    board: r.board,
  };
}

export function napBoard(
  root: HTMLElement,
  send: (a: Record<string, unknown>) => void,
  /** A room round counts in over the board; a game played alone has its own cover there. */
  counting = true,
) {
  const f = seaFrame(root, press);
  const scene = napScene();
  let round: NapRound | undefined;
  let v: NapView | null = null;
  let typed = "";
  let hint = "";
  let shout: ReturnType<typeof setTimeout> | undefined;

  const left = () => (round ? round.startsAt + round.durationMs - Date.now() : 0);
  const open = () => !!v && !!round?.started && !round.waiting && left() > 0;

  function say(words: string, hot = false): void {
    clearTimeout(shout);
    f.big.textContent = words;
    f.big.className = `sea-big on${hot ? " hot" : ""}`;
    shout = setTimeout(() => {
      f.big.className = "sea-big";
    }, 1500);
  }

  function press(key: string): void {
    if (!open() || !v) return;
    if (key === "⌫") typed = typed.slice(0, -1);
    else if (key !== "go") typed = (typed + key).slice(0, 3);
    else if (typed && v.ph !== "wake") {
      const value = Number(typed);
      typed = "";
      send({ n: v.n, value });
    }
    f.typed.textContent = typed;
  }
  const swim = () => {
    if (open() && v?.out && v.carry) send({ home: true });
  };
  f.act.addEventListener("click", () => {
    swim();
    // A button left focused would take the Enter meant for the next answer.
    f.act.blur();
  });
  const h = (e: KeyboardEvent) => {
    if (root.isConnected && e.key.toLowerCase() === "h" && !e.metaKey && !e.ctrlKey) swim();
  };
  document.addEventListener("keydown", h);

  /** What the news between two views says, under the sum and across the water. */
  function news(was: NapView, now: NapView): void {
    if (now.score > was.score) {
      scene.banked(now.score - was.score);
      hint = word(
        "Safe at home. Answer to sneak out again.",
        "Hazaértél. Felelj, és ossonj ki újra!",
      );
    }
    if (now.n > was.n && now.last) {
      const { ok, text, solution, dropped } = now.last;
      if (ok) {
        scene.got();
        hint = word(
          `Carrying ${now.carry}. The next pearl is worth ${now.carry + 1}.`,
          `Gyöngy nálad: ${now.carry}. A következő értéke: ${now.carry + 1}.`,
        );
      } else {
        const slip = dropped ? word(" One pearl slips away.", " Egy gyöngy elgurul.") : "";
        hint = `${text} = ${solution}.${slip}`;
      }
    }
    if (now.ph === "stir" && was.ph !== "stir") {
      say(word("Shh…", "Psszt…"));
      hint = word("Is it only a snore?", "Csak horkol?");
    }
    if (now.ph === "nap" && was.ph !== "nap")
      hint = word(
        "Fast asleep. Answer to grab a pearl.",
        "Mélyen alszik. Felelj, és szerezz egy gyöngyöt!",
      );
    if (now.ph === "wake" && was.ph !== "wake") {
      say(word("Awake!", "Felébredt!"), true);
      typed = "";
      hint = now.out
        ? word("Awake! Swim home!", "Felébredt! Ússz haza!")
        : word("Phew, you were home.", "Huh, otthon voltál.");
    }
    if (now.caught > was.caught || (now.lost && !was.lost))
      hint = word(
        `Whoosh! ${now.lost} ${now.lost === 1 ? "pearl" : "pearls"} rolled back.`,
        `Hú! Elgurult gyöngyök: ${now.lost}.`,
      );
  }

  function chips(): void {
    const rows = [...(round?.board ?? [])].sort((a, b) => a.rank - b.rank);
    const me = rows.findIndex((r) => r.id === round?.id);
    const show =
      rows.length > 1 && me >= 0
        ? [...new Set([0, me - 1, me, me + 1])].filter((i) => rows[i])
        : [];
    f.chips.replaceChildren(
      ...show.map((i) => {
        const r = rows[i] as NonNullable<NapRound["board"]>[number];
        const el = document.createElement("span");
        el.classList.toggle("me", i === me);
        const who = document.createElement("em");
        who.textContent = `${place(r.rank)} ${i === me ? word("You", "Te") : r.nickname}`;
        const score = document.createElement("b");
        score.textContent = String(r.score);
        el.append(who, score);
        return el;
      }),
    );
  }

  function show(): void {
    if (!round) return;
    const over = round.started && left() <= 0;
    f.title.textContent = gameName("nap");
    f.score.textContent = word(`${v?.score ?? 0} points`, `${v?.score ?? 0} pont`);
    const ms = round.started ? left() : round.durationMs;
    f.time.textContent = formatClock(Math.max(0, Math.min(round.durationMs, ms)));
    f.fact.textContent = v && round.started && !over ? `${v.prompt} =` : "";
    f.typed.textContent = typed;
    f.go.textContent = word("Go", "Kész");
    f.pad.querySelector('[data-key="⌫"]')?.setAttribute("aria-label", word("Delete", "Törlés"));
    f.hint.textContent = over ? word("Time is up.", "Lejárt az idő.") : hint;
    const can = open() && !!v?.out && v.carry > 0;
    f.act.disabled = !can;
    f.act.textContent = can
      ? word(`Swim home +${v?.worth}`, `Hazaúszás +${v?.worth}`)
      : word("Swim home", "Hazaúszás");
    for (const key of f.pad.querySelectorAll("button")) key.disabled = !open();
    if (counting) {
      f.over.hidden = round.started;
      f.over.textContent = round.started
        ? ""
        : String(Math.max(1, Math.ceil((round.startsAt - Date.now()) / 1000)));
    }
  }

  const { stop } = sea(f.canvas, (s) => {
    const me: Fish = {
      id: "me",
      name: "",
      me: true,
      out: !!v?.out,
      carry: v?.carry ?? 0,
    };
    scene.draw(s, v?.ph ?? "nap", [me], false);
  });
  const clock = setInterval(() => {
    if (!round?.started && round && Date.now() >= round.startsAt) round.started = true;
    show();
  }, 200);

  return {
    root,
    /** The layer over the board, for a count-in or a game played alone. */
    over: f.over,
    sync(next: NapRound) {
      const was = v;
      round = next;
      v = next.view;
      if (v && !was)
        hint = word("Answer to sneak out and grab a pearl.", "Felelj, és ossonj ki egy gyöngyért!");
      else if (v && was) news(was, v);
      chips();
      show();
    },
    stop() {
      stop();
      clearInterval(clock);
      clearTimeout(shout);
      document.removeEventListener("keydown", h);
      f.remove();
    },
  };
}

export type NapClass = {
  ph: Phase;
  fish: readonly Fish[];
  /** What the whole class has brought home. */
  total: number;
  startAt: number;
  endsAt: number;
};

/** The shared reef on the class screen: every fish, how many are out, and one total. */
export function napClass(shut: () => void) {
  const screen = classOverlay(gameName("nap"), shut);
  const scene = napScene();
  let data: NapClass | undefined;
  const { stop } = sea(screen.canvas, (s) => {
    if (!data) return;
    const { ph, fish, total, startAt, endsAt } = data;
    const out = fish.filter((f) => f.out).length;
    scene.draw(s, ph, fish, true);
    screen.head(
      word(`${total} points`, `${total} pont`),
      endsAt - Math.max(Date.now(), startAt),
      word(
        `${out} out, ${fish.length - out} hiding`,
        `Kint: ${out}, rejtőzik: ${fish.length - out}`,
      ),
    );
  });
  return {
    update(next: NapClass) {
      data = next;
    },
    remove() {
      stop();
      screen.remove();
    },
  };
}

const SPEEDS = [
  ["short", "Short", "Rövid"],
  ["medium", "Medium", "Közepes"],
  ["long", "Long", "Hosszú"],
] as const;
/** Sums a child can do on the first day; a Brain Arena deals each child their own level. */
const SKILLS = ["add.within10", "sub.within10", "add.within20.nocarry", "sub.within20.noborrow"];

/** The room's driver runs only in this tab, with no host, relay or saved score. */
export function napSoloScreen(ctx: Ctx): Screen {
  let board: ReturnType<typeof napBoard> | undefined;
  let driver: GameDriver;
  let state: unknown;
  let startsAt = Infinity;
  let speed = "medium";
  let disposed = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  const duration = CONFIG.nap.durationMs;
  const over = () => Date.now() >= startsAt + duration;

  function deal() {
    state = driver.init({
      seats: [{ id: "p1", levels: {}, learner: newLearner() }],
      seed: randomToken(8),
      catalog: defaultCatalog,
      skills: SKILLS,
      mode: "own-level",
      levels: {},
      settings: { shark: speed },
    });
  }
  function sync() {
    board?.sync({
      id: "p1",
      view: driver.view(state, "p1") as NapView,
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
    const v = driver.view(state, "p1") as NapView;
    const caught =
      v.caught === 0
        ? word("The shark never caught you out.", "A cápa egyszer sem kapott el.")
        : word(
            `The shark caught you out: ${v.caught}.`,
            `Ennyiszer kapott el a cápa: ${v.caught}.`,
          );
    const head = done
      ? word(`${v.score} points`, `${v.score} pont`)
      : word("Shark Nap", "Cápaszundi");
    const words = done
      ? v.carry
        ? word("Pearls you were still carrying don't count.", "A még nálad lévő gyöngy nem számít.")
        : caught
      : word(
          "Each right answer steals a pearl from under the shark. Swim home before it wakes.",
          "Minden jó válasz egy gyöngyöt ér a cápa alól. Érj haza, mielőtt felébred!",
        );
    const sleeps = done
      ? ""
      : `<label><span>${word("Shark sleeps", "A cápa alvása")}</span> <select>${SPEEDS.map(([id, en, hu]) => `<option value="${id}"${id === speed ? " selected" : ""}>${word(en, hu)}</option>`).join("")}</select></label>`;
    const html = `<div class="panel"><h1>${head}</h1><p>${words}</p>${sleeps}<button type="button" class="btn primary" data-act="start">${done ? ui("playAgain") : word("Play", "Játék")}</button></div>`;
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
      `<div class="stack"><div data-nap></div><button type="button" class="btn" data-act="home"></button></div>`,
    );
    board = napBoard(
      ctx.root.querySelector("[data-nap]") as HTMLElement,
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
      const next = driver.tick?.(state, Math.min(duration, Date.now() - startsAt));
      if (next !== undefined && next !== state) {
        state = next;
        sync();
      }
      cover();
      if (over()) clearInterval(timer);
    }, 100);
  }
  void loadGame("nap")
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
