import { gameName, scored, word } from "./i18n.ts";
import { type Fish, napScene, type Phase } from "./nap-scene.ts";
import type { Ctx, Screen } from "./screen.ts";
import { type SeaRound, seaChips, seaRound, seatOn } from "./sea/board.ts";
import { classOverlay } from "./sea/class.ts";
import { seaFrame } from "./sea/frame.ts";
import { seaSolo } from "./sea/solo.ts";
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

export type NapRound = SeaRound<NapView>;

/** A room round's part of the player state, as the board reads it. */
export const napRound = seaRound<NapView>;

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

  function show(): void {
    if (!round) return;
    f.follow(round.startsAt);
    const over = round.started && left() <= 0;
    f.title.textContent = gameName("nap");
    f.score.textContent = scored(v?.score ?? 0, "points");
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
      seaChips(f.chips, round);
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
  const screen = classOverlay(gameName("nap"), shut, "toy");
  const scene = napScene();
  let data: NapClass | undefined;
  const { stop } = sea(screen.canvas, (s) => {
    if (!data) return;
    const { ph, fish, total, startAt, endsAt } = data;
    const out = fish.filter((f) => f.out).length;
    scene.draw(s, ph, fish, true);
    screen.head(
      scored(total, "points"),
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

export function napSoloScreen(ctx: Ctx): Screen {
  return seaSolo(ctx, "nap", napBoard, {
    setting: "shark",
    label: ["Shark sleeps", "A cápa alvása"],
    choices: SPEEDS,
    initial: "medium",
    intro: () =>
      word(
        "Each right answer steals a pearl from under the shark. Swim home before it wakes.",
        "Minden jó válasz egy gyöngyöt ér a cápa alól. Érj haza, mielőtt felébred!",
      ),
    result: (v) => [
      scored(v.score, "points"),
      v.carry
        ? word("Pearls you were still carrying don't count.", "A még nálad lévő gyöngy nem számít.")
        : v.caught === 0
          ? word("The shark never caught you out.", "A cápa egyszer sem kapott el.")
          : word(
              `The shark caught you out: ${v.caught}.`,
              `Ennyiszer kapott el a cápa: ${v.caught}.`,
            ),
    ],
  });
}

export const seat = seatOn(napBoard, napRound);
