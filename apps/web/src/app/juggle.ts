import { gameName, scored, word } from "./i18n.ts";
import { type Ball, type Juggler, juggleCrowd, juggleScene } from "./juggle-scene.ts";
import type { Ctx, Screen } from "./screen.ts";
import { type SeaRound, seaChips, seaRound, seatOn } from "./sea/board.ts";
import { classOverlay } from "./sea/class.ts";
import { seaFrame } from "./sea/frame.ts";
import { seaSolo } from "./sea/solo.ts";
import { sea } from "./sea/stage.ts";
import { formatClock } from "./view.ts";

// The board, the class screen and the solo game are one file: apart, they cost the page more bytes than its limit has.

export type JuggleView = {
  /** Host time since the round's start at which the heights hold, and how long a ball takes to sink. */
  at: number;
  sink: number;
  /** When the ink clears, in the same time. */
  ink: number;
  balls: Ball[];
  score: number;
  best: number;
  right: number;
  wrong: number;
  move: { text: string; solution: number; value: number; got: number; lane: number } | null;
  taken: number;
  gone: { id: number; lane: number; text: string; solution: number }[];
};

export type JuggleRound = SeaRound<JuggleView>;

/** A room round's part of the player state, as the board reads it. */
export const juggleRound = seaRound<JuggleView>;

export function juggleBoard(
  root: HTMLElement,
  send: (a: Record<string, unknown>) => void,
  /** A room round counts in over the board; a game played alone has its own cover there. */
  counting = true,
) {
  const f = seaFrame(root, press);
  f.act.remove();
  // The balls are drawn on the canvas; a screen reader gets their sums from this list, lowest first.
  const list = document.createElement("ul");
  list.className = "sr sea-balls";
  f.canvas.after(list);
  const scene = juggleScene();
  let round: JuggleRound | undefined;
  let v: JuggleView | null = null;
  let typed = "";
  let hint = "";

  /** Time into the round, held within it. */
  const elapsed = () =>
    round?.started ? Math.max(0, Math.min(round.durationMs, Date.now() - round.startsAt)) : 0;
  const open = () => !!v && !!round?.started && elapsed() < round.durationMs;
  const inkLeft = () => Math.max(0, (v?.ink ?? 0) - elapsed());
  /** The balls where they have sunk to by now. */
  const balls = (): Ball[] => {
    if (!v) return [];
    const sunk = Math.max(0, elapsed() - v.at) / v.sink;
    return v.balls.map((b) => ({ ...b, h: Math.max(0, b.h - sunk) }));
  };

  function press(key: string): void {
    if (!open()) return;
    if (key === "⌫") typed = typed.slice(0, -1);
    else if (key !== "go") typed = (typed + key).slice(0, 3);
    // Go waits for the host: an answer sent while it is taking a child back would be lost.
    else if (typed && !inkLeft() && !round?.waiting) {
      const value = Number(typed);
      typed = "";
      send({ value });
    }
    f.typed.textContent = typed;
  }

  /** What the news between two views says, under the sum and across the water. */
  function news(was: JuggleView, now: JuggleView): void {
    const landed = Math.min(now.taken - was.taken, now.gone.length);
    if (landed > 0)
      for (const g of now.gone.slice(-landed)) {
        scene.took(g.lane, g.id);
        hint = `${word("The crab took", "A rák elvitte:")} ${g.text} = ${g.solution}`;
      }
    const move = now.move;
    if (!move) return;
    if (now.right > was.right) {
      scene.threw(move.lane, move.got);
      const paid = move.got
        ? `+${move.got}`
        : word("saved, no points this time", "megmentve, ezúttal pont nélkül");
      hint = `${move.text} = ${move.solution} · ${paid}`;
    } else if (now.wrong > was.wrong)
      hint = word(
        `Splat! No ball makes ${move.value}. Look: ${move.text} = ${move.solution}`,
        `Loccs! Nincs ilyen eredményű labda: ${move.value}. Nézd: ${move.text} = ${move.solution}`,
      );
  }

  /** Written only when the words change, or a screen reader would hear them again and again. */
  const write = (el: HTMLElement, words: string) => {
    if (el.textContent !== words) el.textContent = words;
  };

  function sums(): void {
    const sorted = balls().sort((a, b) => a.h - b.h);
    const lines = sorted.map((b) =>
      b.solution === undefined ? b.text : `${b.text} = ${b.solution}`,
    );
    const key = lines.join("|");
    if (list.dataset.sums === key) return;
    list.dataset.sums = key;
    list.replaceChildren(
      ...lines.map((words) => {
        const li = document.createElement("li");
        li.textContent = words;
        return li;
      }),
    );
  }

  function show(): void {
    if (!round) return;
    f.follow(round.startsAt);
    const over = round.started && elapsed() >= round.durationMs;
    f.title.textContent = gameName("juggle");
    f.score.textContent = scored(v?.score ?? 0, "points");
    f.time.textContent = formatClock(round.durationMs - elapsed());
    write(f.fact, v && round.started && !over ? word("Any ball", "Bármelyik labda") : "");
    f.typed.textContent = typed;
    f.go.textContent = word("Go", "Kész");
    f.pad.querySelector('[data-key="⌫"]')?.setAttribute("aria-label", word("Delete", "Törlés"));
    list.setAttribute("aria-label", word("Balls, lowest first", "Labdák, a legalsó elöl"));
    write(f.hint, over ? word("Time is up.", "Lejárt az idő.") : hint);
    for (const key of f.pad.querySelectorAll("button")) key.disabled = !open();
    (f.go as HTMLButtonElement).disabled = !open() || !!round.waiting;
    if (round.started) sums();
    if (counting) {
      f.over.hidden = round.started;
      f.over.textContent = round.started
        ? ""
        : String(Math.max(1, Math.ceil((round.startsAt - Date.now()) / 1000)));
    }
  }

  const { stop } = sea(f.canvas, (s) => {
    scene.draw(s, round?.started ? balls() : [], inkLeft(), f.chips.childElementCount > 0);
  });
  const clock = setInterval(() => {
    if (!round?.started && round && Date.now() >= round.startsAt) round.started = true;
    show();
  }, 100);

  return {
    root,
    /** The layer over the board, for a count-in or a game played alone. */
    over: f.over,
    sync(next: JuggleRound) {
      const was = v;
      round = next;
      v = next.view;
      if (v && !was)
        hint = word("Answer the lowest ball first.", "Először a legalsó labdára felelj.");
      else if (v && was) news(was, v);
      seaChips(f.chips, round);
      show();
    },
    stop() {
      stop();
      clearInterval(clock);
      f.remove();
    },
  };
}

export type JuggleClass = { kids: readonly Juggler[]; startAt: number; endsAt: number };

/** The class screen: every child's octopus, and the balls the class has in the air. */
export function juggleClass(shut: () => void) {
  const screen = classOverlay(gameName("juggle"), shut);
  const crowd = juggleCrowd();
  let data: JuggleClass | undefined;
  const { stop } = sea(screen.canvas, (s) => {
    if (!data) return;
    const { kids, startAt, endsAt } = data;
    crowd(s, kids);
    const air = kids.reduce((n, k) => n + k.balls, 0);
    screen.head(
      word(`${air} ball${air === 1 ? "" : "s"} in the air`, `Labdák a levegőben: ${air}`),
      endsAt - Math.max(Date.now(), startAt),
      "",
    );
  });
  return {
    update(next: JuggleClass) {
      data = next;
    },
    remove() {
      stop();
      screen.remove();
    },
  };
}

const SPEEDS = [
  ["slow", "Slowly", "Lassan"],
  ["medium", "Medium", "Közepesen"],
  ["fast", "Fast", "Gyorsan"],
] as const;

export function juggleSoloScreen(ctx: Ctx): Screen {
  return seaSolo(ctx, "juggle", juggleBoard, {
    setting: "sink",
    label: ["Balls sink", "A labdák süllyednek"],
    choices: SPEEDS,
    initial: "medium",
    intro: () =>
      word(
        "Answer any ball to throw it back up. More balls in the air, more points for each throw.",
        "Felelj bármelyik labdára, és a polip visszadobja. Minél több labda van fent, annál több pontot ér egy dobás.",
      ),
    result: (v) => [
      scored(v.score, "points"),
      word(
        `${v.best} balls up at once was your best.`,
        `Egyszerre legtöbb labda a levegőben: ${v.best}.`,
      ),
    ],
  });
}

export const seat = seatOn(juggleBoard, juggleRound);
