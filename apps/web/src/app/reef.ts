import { gameName, scored, word } from "./i18n.ts";
import {
  aCoral,
  coralAt,
  coralName,
  creatureName,
  lives,
  type Patch,
  reefClassScene,
  reefScene,
  spot,
} from "./reef-scene.ts";
import type { Ctx, Screen } from "./screen.ts";
import { type SeaRound, seaChips, seaRound, seatOn } from "./sea/board.ts";
import { classOverlay } from "./sea/class.ts";
import { seaFrame } from "./sea/frame.ts";
import { sea } from "./sea/stage.ts";
import { formatClock } from "./view.ts";
import "./reef.css";
import { seaSolo } from "./sea/solo.ts";

// The board, the class screen and the solo game are one file: apart, they cost the page more bytes than its limit has.

export type ReefView = {
  n: number;
  prompt: string;
  coral: number;
  holding: boolean;
  cells: number[];
  score: number;
  whales: number;
  merge: { at: number; kind: number; from: number[]; whale: boolean } | null;
  full: boolean;
  last: { text: string; solution: number; ok: boolean; coral: number } | null;
};

export type ReefRound = SeaRound<ReefView>;
export const reefRound = seaRound<ReefView>;

/** A whale in every this many creatures of the class. */
const CLASS_WHALE = 25;

export function reefBoard(
  root: HTMLElement,
  send: (a: Record<string, unknown>) => void,
  /** A room round counts in over the board; a game played alone has its own cover there. */
  counting = true,
) {
  const f = seaFrame(root, press);
  // There is no second action here: the bed itself is what a child taps.
  f.act.remove();
  root.querySelector(".sea")?.classList.add("reef");
  const coral = document.createElement("span");
  coral.className = "reef-coral";
  coral.setAttribute("role", "img");
  f.fact.before(coral);
  const spots = document.createElement("div");
  spots.className = "reef-spots";
  spots.innerHTML = Array.from(
    { length: 12 },
    (_, i) => `<button type="button" data-spot="${i}"></button>`,
  ).join("");
  f.canvas.after(spots);
  const buttons = [...spots.querySelectorAll("button")];
  const scene = reefScene();
  let round: ReefRound | undefined;
  let v: ReefView | null = null;
  let typed = "";
  let hint = "";
  let placed = "";
  let shout: ReturnType<typeof setTimeout> | undefined;
  let later: ReturnType<typeof setTimeout> | undefined;

  const left = () => (round ? round.startsAt + round.durationMs - Date.now() : 0);
  const open = () => !!v && !v.full && !!round?.started && !round.waiting && left() > 0;

  function say(words: string): void {
    clearTimeout(shout);
    f.big.textContent = words;
    f.big.className = "sea-big on";
    shout = setTimeout(() => {
      f.big.className = "sea-big";
    }, 1800);
  }

  function press(key: string): void {
    if (!open() || !v || v.holding) return;
    if (key === "⌫") typed = typed.slice(0, -1);
    else if (key !== "go") typed = (typed + key).slice(0, 3);
    else if (typed) {
      const value = Number(typed);
      typed = "";
      send({ n: v.n, value });
    }
    f.typed.textContent = typed;
  }

  spots.addEventListener("click", (e) => {
    const at = (e.target as Element).closest<HTMLButtonElement>("[data-spot]");
    if (!at || !open() || !v) return;
    const i = Number(at.dataset.spot);
    if (!v.holding) {
      hint = word("Answer the sum first, then plant.", "Előbb felelj, utána ültess.");
      show();
    } else if (!v.cells[i]) {
      // A spot left focused would take the Enter meant for the next answer.
      at.blur();
      send({ n: v.n, spot: i });
    }
  });
  const STEPS: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -4, ArrowDown: 4 };
  spots.addEventListener("keydown", (e) => {
    const by = STEPS[e.key];
    let i = Number((e.target as HTMLElement).dataset.spot);
    if (!by) return;
    e.preventDefault();
    for (i += by; buttons[i]; i += by)
      if (!v?.cells[i]) {
        buttons[i]?.focus();
        return;
      }
  });

  /** What the news between two views says, under the sum and over the water. */
  function news(was: ReefView, now: ReefView): void {
    if (now.holding && !was.holding) {
      hint = word(
        `Tap a glowing spot for ${aCoral(now.coral)}.`,
        `Koppints egy világító helyre: ${aCoral(now.coral)}.`,
      );
      return;
    }
    if (now.n === was.n || !now.last) return;
    if (!was.holding && !now.last.ok) {
      const { text, solution, coral } = now.last;
      scene.lost(coral);
      hint = word(
        `${text} = ${solution}. The current took ${aCoral(coral)}.`,
        `${text} = ${solution}. Az áramlat elvitte: ${aCoral(coral)}.`,
      );
      return;
    }
    hint = word("Answer to earn this coral.", "Felelj, és tiéd a korall!");
    const merge = now.merge;
    if (merge) {
      scene.merged(merge.at, merge.from, merge.kind);
      const who = creatureName(merge.kind);
      // Only "octopus" starts with a vowel.
      say(word(`${merge.kind === 3 ? "An" : "A"} ${who} moved in!`, `Beköltözött egy ${who}!`));
      hint = word("The other spots are free again.", "A többi hely újra szabad.");
      if (merge.whale)
        later = setTimeout(() => {
          scene.whale();
          say(word("All four live here. A whale came!", "Mind a négy itt él. Jött egy bálna!"));
        }, 1800);
      return;
    }
    const at = now.cells.findIndex((cell, i) => cell && !was.cells[i]);
    if (at < 0) return;
    scene.planted(at);
    const pair = now.cells.some(
      (cell, i) =>
        cell === now.cells[at] &&
        Math.abs((i % 4) - (at % 4)) + Math.abs(Math.floor(i / 4) - Math.floor(at / 4)) === 1,
    );
    if (pair)
      hint = word(
        "Two together. One more brings a creature.",
        "Kettő már egymás mellett. Még egy, és beköltözik egy lény.",
      );
  }

  /** Each spot says where it is and what it holds, for a child who cannot see the water. */
  function label(): void {
    for (const [i, b] of buttons.entries()) {
      const cell = v?.cells[i] ?? 0;
      const holds = !cell
        ? word("empty", "üres")
        : lives(cell)
          ? creatureName(coralAt(cell))
          : coralName(coralAt(cell));
      const where = word(
        `Row ${Math.floor(i / 4) + 1}, spot ${(i % 4) + 1}`,
        `Sor: ${Math.floor(i / 4) + 1}, hely: ${(i % 4) + 1}`,
      );
      b.setAttribute("aria-label", `${where}: ${holds}`);
      const free = open() && !!v?.holding && !cell;
      b.setAttribute("aria-disabled", String(!free));
      b.tabIndex = free ? 0 : -1;
    }
  }

  function show(): void {
    if (!round) return;
    f.follow(round.startsAt);
    const over = round.started && left() <= 0;
    f.title.textContent = gameName("reef");
    f.score.textContent = scored(v?.score ?? 0, "creatures");
    const ms = round.started ? left() : round.durationMs;
    // A full reef's clock stops where it was.
    if (!v?.full) f.time.textContent = formatClock(Math.max(0, Math.min(round.durationMs, ms)));
    const asking = !!v && round.started && !over && !v.full;
    f.fact.textContent = !asking
      ? ""
      : v?.holding
        ? word("Plant it!", "Ültesd el!")
        : `${v?.prompt} =`;
    f.typed.hidden = !!v?.holding;
    f.typed.textContent = typed;
    coral.hidden = !asking;
    if (v) {
      coral.style.backgroundImage = `url(/sea/toy/coral-${v.coral}.webp)`;
      coral.setAttribute("aria-label", coralName(v.coral));
    }
    f.go.textContent = word("Go", "Kész");
    f.pad.querySelector('[data-key="⌫"]')?.setAttribute("aria-label", word("Delete", "Törlés"));
    f.hint.textContent = v?.full
      ? word("Your reef is full.", "Megtelt a zátonyod.")
      : over
        ? word("Time is up.", "Lejárt az idő.")
        : hint;
    for (const key of f.pad.querySelectorAll("button")) key.disabled = !open() || !!v?.holding;
    label();
    if (counting) {
      f.over.hidden = round.started;
      f.over.textContent = round.started
        ? ""
        : String(Math.max(1, Math.ceil((round.startsAt - Date.now()) / 1000)));
    }
  }

  const { stop } = sea(f.canvas, (s) => {
    scene.draw(s, v?.cells ?? [], !!v?.holding);
    // The spots follow the water's size, which a turned phone changes.
    const size = `${s.w} ${s.h}`;
    if (size !== placed) {
      placed = size;
      for (const [i, b] of buttons.entries()) {
        const p = spot(s, i);
        b.style.left = `${p.x}px`;
        b.style.top = `${p.y}px`;
        // As wide as the painted bed, and tall enough to take in the coral standing on it.
        b.style.width = `${80 * p.k}px`;
        b.style.height = `${72 * p.k}px`;
      }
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
    sync(next: ReefRound) {
      const was = v;
      round = next;
      v = next.view;
      if (v && !was) hint = word("Answer to earn this coral.", "Felelj, és tiéd a korall!");
      else if (v && was) news(was, v);
      seaChips(f.chips, round);
      show();
      // By keyboard the bed is one press away: the first free spot takes the focus, and the arrows move it.
      const at = document.activeElement;
      if (v?.holding && !was?.holding && (at === document.body || root.contains(at)))
        buttons[v.cells.indexOf(0)]?.focus({ preventScroll: true });
    },
    stop() {
      stop();
      clearInterval(clock);
      clearTimeout(shout);
      clearTimeout(later);
      f.remove();
    },
  };
}

export type ReefClass = {
  patches: readonly Patch[];
  startAt: number;
  endsAt: number;
};

/** The shared reef on the class screen: a patch for each child and one total. */
export function reefClass(shut: () => void) {
  const screen = classOverlay(gameName("reef"), shut, "toy");
  const scene = reefClassScene();
  let data: ReefClass | undefined;
  /** Whales already seen swim by; unknown until the first tables, so a reopened screen greets none twice. */
  let whales: number | undefined;
  let until = 0;
  const { stop } = sea(screen.canvas, (s) => {
    if (!data) return;
    const { patches, startAt, endsAt } = data;
    const total = patches.reduce((n, p) => n + p.score, 0);
    const now = Math.floor(total / CLASS_WHALE);
    if (whales !== undefined && now > whales) {
      scene.whale();
      until = s.t + 5;
    }
    whales = now;
    scene.draw(s, patches);
    screen.head(
      scored(total, "creatures"),
      endsAt - Math.max(Date.now(), startAt),
      s.t < until
        ? word("A whale came to look!", "Jött egy bálna megnézni!")
        : word(`Whales: ${now}`, `Bálnák: ${now}`),
    );
  });
  return {
    update(next: ReefClass) {
      data = next;
    },
    remove() {
      stop();
      screen.remove();
    },
  };
}

const MIXES = [
  ["calm", "In small groups", "Kis csoportokban"],
  ["wild", "All mixed", "Teljesen vegyesen"],
] as const;

export function reefSoloScreen(ctx: Ctx): Screen {
  return seaSolo(ctx, "reef", reefBoard, {
    setting: "corals",
    label: ["Corals come", "Így jönnek a korallok"],
    choices: MIXES,
    initial: "calm",
    intro: () =>
      word(
        "Each right answer is a coral to plant. Put three alike side by side and a creature moves in.",
        "Minden jó válaszért kapsz egy korallt. Ültess három egyformát egymás mellé, és beköltözik egy lény.",
      ),
    result: (v) => {
      const kinds = new Set(v.cells.filter(lives).map(coralAt)).size;
      return [
        scored(v.score, "creatures"),
        v.full
          ? word("Your reef is full.", "Megtelt a zátonyod.")
          : word(
              `Kinds living in your reef: ${kinds} of 4.`,
              `A zátonyodban élő fajok: ${kinds}/4.`,
            ),
      ];
    },
  });
}

export const seat = seatOn(reefBoard, reefRound);
