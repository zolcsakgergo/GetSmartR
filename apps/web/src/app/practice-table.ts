import {
  type AnswerSpec,
  type AnswerValue,
  type Catalog,
  type ConquestState,
  conquest,
  type DetectiveProgress,
  type DetectiveState,
  type Learner,
  type TricksState,
  TUG_BELL_MS,
  type TugState,
  tugQuestion,
} from "@getsmartr/core";
import { AVATARS, levelsFromLearner, loadGame } from "@getsmartr/rooms";
import type { Action, MaterialGame, Person } from "./table.ts";

/** The seat of the kid and of the computer that plays the other seat of a two-seat table game. */
export const ME = "p1";
const COMPUTER = "p2";
/** How often the computer answers right. */
const COMPUTER_SKILL = 0.7;

export interface SoloOptions {
  game: MaterialGame;
  catalog: Catalog;
  skills: string[];
  learner: Learner;
  seed: string;
  locale: "en" | "hu";
  name: string;
  avatar: string;
  computerName: string;
  /** Detectives: the colour and the first mission. */
  colour?: string;
  mission?: number;
}

export interface SoloStats {
  score: number;
  unit: string;
  right: number;
  wrong: number;
  finished: boolean;
  learner: Learner | null;
}

export interface Solo {
  people: Record<string, Person>;
  view(): Record<string, unknown>;
  act(action: Action): void;
  stats(): SoloStats;
  over(): boolean;
  /** Tug of War: when the bell rings, in this tab's clock. */
  endsAt: number | null;
  /** Lets the pacer pull when its time has come; true when the table changed. */
  tick(now: number): boolean;
  /** Detectives: the highest mission unlocked for each colour so far in this run. */
  progress(): DetectiveProgress;
}

function value(a: AnswerSpec, right: boolean): AnswerValue {
  switch (a.kind) {
    case "number":
      return right ? a.value : a.value + 1;
    case "choice":
      return right ? a.correct : (a.correct + 1) % a.options.length;
    case "truefalse":
      return right ? a.value : !a.value;
    case "fraction":
      return { n: a.n + (right ? 0 : 1), d: a.d };
    case "ordering":
      return right ? a.order : [...a.order].reverse();
    case "code":
      return a.digits;
  }
}

/**
 * How long the pacer takes over a right answer: the gap the kid has been keeping over their last few, so it pulls at
 * the kid's recent rate. Before the kid has two right answers it keeps a steady middling pace.
 */
export function paceGap(rightAt: readonly number[]): number {
  const last = rightAt.slice(-5);
  const gap =
    last.length < 2 ? 9000 : ((last.at(-1) as number) - (last[0] as number)) / (last.length - 1);
  return Math.max(4000, Math.min(20000, gap));
}

const pick = <T>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)] as T;

/** What the computer does next, read from the whole table: it plays like a kid of middling skill, not a perfect one. */
function computerMove(game: string, state: unknown): Action | null {
  const right = Math.random() < COMPUTER_SKILL;
  if (game === "conquest") {
    const s = state as ConquestState;
    const legal = conquest.legal(s, COMPUTER);
    const first = legal[0];
    if (!first) return null;
    if (first.type === "choose")
      return { type: "choose", difficulty: pick(["easy", "medium", "hard"]) };
    if (first.type === "answer") {
      const card = s.players[COMPUTER]?.card;
      return card ? { type: "answer", value: value(card.answer, right) } : null;
    }
    const moves = legal.filter((m) => m.type !== "pass");
    return pick<Action>(moves.length > 0 ? moves : [{ type: "pass" }]);
  }
  const s = state as TricksState;
  const card = s.players[COMPUTER]?.hand[0];
  return card ? { type: "play", cards: [0], answers: [value(card.answer, right)] } : null;
}

/** A table game for one kid: the host's own driver, run in this tab, with the computer in the second seat when the game needs one. */
export async function startSolo(o: SoloOptions): Promise<Solo> {
  const driver = await loadGame(o.game);
  const table = driver.kind === "table";
  const seats = table ? [ME, COMPUTER] : [ME];
  const levels = levelsFromLearner(o.catalog, o.learner, o.skills, {});
  let state = driver.init({
    seats: seats.map((id) => ({ id, levels, learner: o.learner })),
    seed: o.seed,
    catalog: o.catalog,
    skills: o.skills,
    mode: "own-level",
    levels,
    settings: {
      locale: o.locale,
      ...(o.colour ? { colour: o.colour } : {}),
      ...(o.mission ? { mission: o.mission } : {}),
    },
  });

  function settle(): void {
    for (let guard = 0; guard < 500 && !driver.finished(state); guard++) {
      if (!(driver.waiting?.(state) ?? []).includes(COMPUTER)) return;
      const move = computerMove(o.game, state);
      let next = move ? driver.act(state, COMPUTER, move, 1000) : state;
      // A move the rules refuse leaves the state as it was; a pass moves the table on.
      if (next === state)
        next = driver.act(state, COMPUTER, driver.pass?.(state, COMPUTER) ?? {}, 1000);
      if (next === state) return;
      state = next;
    }
  }
  settle();
  const tug = o.game === "tug";
  const startedAt = Date.now();
  const rightAt: number[] = [];
  let lastPace = startedAt;
  const over = () => driver.finished(state) || (tug && Date.now() >= startedAt + TUG_BELL_MS);

  const people: Record<string, Person> = {
    [ME]: { nickname: o.name, avatar: o.avatar },
    [COMPUTER]: { nickname: o.computerName, avatar: AVATARS[0] as string },
  };
  return {
    people,
    view: () => driver.view(state, ME),
    act(action) {
      if (over()) return;
      const next = driver.act(state, ME, action, 1000);
      if (next === state) return;
      if (tug && (next as TugState).right[ME] !== (state as TugState).right[ME])
        rightAt.push(Date.now());
      state = next;
      settle();
    },
    endsAt: tug ? startedAt + TUG_BELL_MS : null,
    tick(now) {
      if (!tug || over() || now - lastPace < paceGap(rightAt)) return false;
      lastPace = now;
      const q = tugQuestion(state as TugState, COMPUTER);
      if (!q) return false;
      state = driver.act(state, COMPUTER, { kind: "answer", value: value(q.answer, true) }, 1000);
      return true;
    },
    stats() {
      const r = driver.result(state, ME, { finishMs: null });
      return {
        score: r.score,
        unit: r.unit,
        right: r.right,
        wrong: r.wrong,
        finished: r.finished,
        learner: r.learner,
      };
    },
    over,
    progress: () => (o.game === "detectives" ? (state as DetectiveState).progress : {}),
  };
}
