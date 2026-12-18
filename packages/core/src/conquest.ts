import { checkAnswer, withoutHiddenOperand } from "./answers.ts";
import { rngFromString } from "./prng.ts";
import type { TableGame } from "./tablegame.ts";
import type { AnswerValue, Question } from "./types.ts";

export type Difficulty = "easy" | "medium" | "hard";
export type ConquestPack = Record<Difficulty, readonly Question[]>;
export interface ConquestConfig {
  seats: readonly string[];
  seed: string;
  settings: Record<string, never>;
  packs: Readonly<Record<string, ConquestPack>>;
}
export interface Tile {
  row: number;
  col: number;
  owner: string | null;
  home: boolean;
  gold: boolean;
  castle: boolean;
  siege: string | null;
  siegeRound: number;
}
type Player = {
  difficulty: Difficulty | null;
  card: Question | null;
  answered: boolean;
  right: boolean;
  /** Gave up the round before drawing a card, so it has neither a question nor a mark. */
  skipped?: boolean;
  correct: number;
  /** Answers handed in and marked wrong; a pass is neither right nor wrong. */
  wrong?: number;
  used: Record<Difficulty, number[]>;
};
export interface ConquestState {
  config: ConquestConfig;
  round: number;
  phase: "choose" | "answer" | "move" | "finished";
  tiles: readonly Tile[];
  players: Readonly<Record<string, Player>>;
  order: readonly string[];
  turn: number;
}
export type ConquestAction =
  | { type: "choose"; difficulty: Difficulty }
  | { type: "answer"; value: AnswerValue }
  | { type: "claim"; tile: number }
  | { type: "castle"; tile: number }
  | { type: "combo"; tile: number }
  | { type: "double"; first: number; second: number }
  | { type: "attack"; tile: number }
  | { type: "pass" };
type Move = Exclude<ConquestAction, { type: "choose" | "answer" }>;
export interface ConquestPublicView {
  round: number;
  phase: ConquestState["phase"];
  tiles: readonly Tile[];
  scores: Record<string, number>;
  correct: Record<string, number>;
  /** Wrong answers, with the marks of a round still being answered withheld just like `correct`. */
  wrong: Record<string, number>;
  current: string | null;
}
export interface ConquestView extends ConquestPublicView {
  question:
    | (Omit<Question, "answer"> & {
        answerKind: Question["answer"]["kind"];
        choices?: readonly string[];
      })
    | null;
  difficulty: Difficulty | null;
  answered: boolean;
}
export interface ConquestResult {
  scores: Record<string, number>;
  correct: Record<string, number>;
  winners: string[];
}
const difficulties: Difficulty[] = ["easy", "medium", "hard"];
const layouts: Record<number, { size: number; gold: number[][]; homes: number[][][] }> = {
  2: {
    size: 5,
    gold: [
      [2, 2],
      [1, 2],
    ],
    homes: [
      [
        [2, 0],
        [3, 0],
        [4, 1],
      ],
      [
        [2, 4],
        [3, 4],
        [4, 4],
      ],
    ],
  },
  3: {
    size: 5,
    gold: [
      [2, 2],
      [1, 1],
      [1, 2],
    ],
    homes: [
      [
        [2, 0],
        [3, 0],
        [4, 0],
      ],
      [
        [0, 4],
        [1, 4],
        [2, 4],
      ],
      [
        [4, 2],
        [4, 3],
        [4, 4],
      ],
    ],
  },
  4: {
    size: 7,
    gold: [
      [3, 3],
      [2, 3],
      [3, 2],
      [3, 4],
    ],
    homes: [
      [
        [5, 4],
        [6, 5],
        [6, 6],
      ],
      [
        [5, 0],
        [5, 1],
        [5, 2],
      ],
      [
        [1, 5],
        [2, 6],
        [3, 6],
      ],
      [
        [0, 1],
        [0, 2],
        [0, 3],
      ],
    ],
  },
  5: {
    size: 7,
    gold: [
      [3, 3],
      [2, 2],
      [2, 3],
      [3, 2],
      [3, 4],
    ],
    homes: [
      [
        [5, 4],
        [5, 5],
        [6, 6],
      ],
      [
        [0, 3],
        [0, 4],
        [0, 5],
      ],
      [
        [1, 0],
        [2, 0],
        [3, 0],
      ],
      [
        [5, 2],
        [6, 1],
        [6, 2],
      ],
      [
        [1, 6],
        [2, 6],
        [3, 6],
      ],
    ],
  },
};
export function conquestNeighbors(tiles: readonly Tile[], index: number): number[] {
  const t = tiles[index];
  if (!t) return [];
  return tiles.flatMap((a, i) => {
    const dr = a.row - t.row,
      dc = a.col - t.col;
    return (dr === 0 && Math.abs(dc) === 1) ||
      (Math.abs(dr) === 1 && (dc === 0 || dc === (t.row % 2 ? 1 : -1)))
      ? [i]
      : [];
  });
}
export function conquestScores(
  tiles: readonly Tile[],
  seats: readonly string[],
): Record<string, number> {
  return Object.fromEntries(
    seats.map((seat) => [
      seat,
      tiles
        .filter((t) => t.owner === seat)
        .reduce((sum, t) => sum + (t.gold ? 3 : 1) + (t.castle ? 1 : 0), 0),
    ]),
  );
}
function moves(state: ConquestState, seat: string): Move[] {
  const p = state.players[seat];
  if (state.phase !== "move" || state.order[state.turn] !== seat || !p) return [];
  const adjacent = (i: number) =>
    conquestNeighbors(state.tiles, i).some((n) => state.tiles[n]?.owner === seat);
  const claims = state.tiles.flatMap((t, i) => (t.owner === null && adjacent(i) ? [i] : []));
  const castles = state.tiles.flatMap((t, i) =>
    t.owner === seat && !t.castle && t.siege === null ? [i] : [],
  );
  const attacks = state.tiles.flatMap((t, i) =>
    t.owner !== null &&
    t.owner !== seat &&
    !t.home &&
    (t.siege === null || t.siege === seat) &&
    adjacent(i)
      ? [i]
      : [],
  );
  const out: Move[] = [{ type: "pass" }];
  if (p.difficulty === "easy" || p.difficulty === "medium")
    out.push(...claims.map((tile) => ({ type: "claim" as const, tile })));
  if (p.difficulty === "medium" || (p.difficulty === "hard" && claims.length === 0))
    out.push(...castles.map((tile) => ({ type: "castle" as const, tile })));
  if (p.difficulty === "hard") {
    out.push(...claims.map((tile) => ({ type: "combo" as const, tile })));
    for (const first of claims)
      for (let second = 0; second < state.tiles.length; second++) {
        if (
          first !== second &&
          state.tiles[second]?.owner === null &&
          (claims.includes(second) || conquestNeighbors(state.tiles, first).includes(second))
        )
          out.push({ type: "double", first, second });
      }
    out.push(...attacks.map((tile) => ({ type: "attack" as const, tile })));
  }
  return out;
}
function advance(state: ConquestState): ConquestState {
  const seat = state.order[state.turn];
  const tiles = state.tiles.map((t) =>
    t.siege === seat && t.siegeRound < state.round ? { ...t, siege: null } : t,
  );
  if (state.turn + 1 < state.order.length) return { ...state, tiles, turn: state.turn + 1 };
  if (state.round === 15) return { ...state, tiles, phase: "finished" };
  return {
    ...state,
    tiles,
    round: state.round + 1,
    phase: "choose",
    order: [],
    turn: 0,
    players: Object.fromEntries(
      Object.entries(state.players).map(([id, p]) => [
        id,
        { ...p, difficulty: null, card: null, answered: false, right: false, skipped: false },
      ]),
    ),
  };
}
function resolveAnswers(state: ConquestState, players: ConquestState["players"]): ConquestState {
  if (!state.config.seats.every((s) => players[s]?.answered)) return { ...state, players };
  const order = state.config.seats
    .map((_, i) => state.config.seats[(i + state.round - 1) % state.config.seats.length]!)
    .filter((s) => players[s]?.right);
  const tiles = state.tiles.map((t) =>
    t.siege && t.siegeRound < state.round && !players[t.siege]?.right ? { ...t, siege: null } : t,
  );
  const next = { ...state, players, tiles, order, turn: 0, phase: "move" as const };
  return order.length ? next : advance(next);
}
function enterAnswers(state: ConquestState, players: ConquestState["players"]): ConquestState {
  if (!state.config.seats.every((s) => players[s]?.difficulty || players[s]?.skipped))
    return { ...state, players, phase: "choose" };
  return resolveAnswers({ ...state, phase: "answer" }, players);
}
export const conquest: TableGame<
  ConquestConfig,
  ConquestState,
  ConquestAction,
  ConquestView,
  ConquestPublicView,
  ConquestResult,
  ConquestAction | { type: "answer" }
> = {
  init(config) {
    const layout = layouts[config.seats.length];
    if (
      !layout ||
      new Set(config.seats).size !== config.seats.length ||
      config.seats.some(
        (s) => !s || !config.packs[s] || difficulties.some((d) => config.packs[s]![d].length < 15),
      )
    )
      throw new RangeError("Conquest needs 2–5 distinct seats with 15 cards per difficulty");
    const tiles: Tile[] = Array.from({ length: layout.size ** 2 }, (_, i) => ({
      row: Math.floor(i / layout.size),
      col: i % layout.size,
      owner: null,
      home: false,
      gold: false,
      castle: false,
      siege: null,
      siegeRound: 0,
    }));
    layout.gold.forEach(([r, c]) => {
      tiles[r! * layout.size + c!]!.gold = true;
    });
    layout.homes.forEach((home, i) => {
      home.forEach(([r, c]) => {
        const t = tiles[r! * layout.size + c!]!;
        t.owner = config.seats[i]!;
        t.home = true;
      });
    });
    const players = Object.fromEntries(
      config.seats.map((s) => [
        s,
        {
          difficulty: null,
          card: null,
          answered: false,
          right: false,
          correct: 0,
          wrong: 0,
          used: { easy: [], medium: [], hard: [] },
        },
      ]),
    );
    return { config, round: 1, phase: "choose", tiles, players, order: [], turn: 0 };
  },
  legal(state, seat) {
    if (!state.config.seats.includes(seat)) return [];
    const p = state.players[seat];
    if (!p) return [];
    if (state.phase === "choose" && !p.difficulty && !p.answered)
      return difficulties.map((difficulty) => ({ type: "choose" as const, difficulty }));
    if (state.phase === "answer" && !p.answered && p.card) return [{ type: "answer" }];
    return moves(state, seat);
  },
  act(state, seat, action) {
    if (!state.config.seats.includes(seat)) return state;
    const p = state.players[seat];
    if (!p) return state;
    if (
      state.phase === "choose" &&
      action.type === "choose" &&
      !p.difficulty &&
      !p.answered &&
      difficulties.includes(action.difficulty)
    ) {
      const available = state.config.packs[seat]![action.difficulty].map((_, i) => i).filter(
        (i) => !p.used[action.difficulty].includes(i),
      );
      const index = rngFromString(
        `${state.config.seed}|${seat}|${state.round}|${action.difficulty}`,
      ).pick(available);
      const player = {
        ...p,
        difficulty: action.difficulty,
        card: state.config.packs[seat]![action.difficulty][index]!,
        used: { ...p.used, [action.difficulty]: [...p.used[action.difficulty], index] },
      };
      const players = { ...state.players, [seat]: player };
      return enterAnswers(state, players);
    }
    // A pass before the move phase gives the round up: no card is drawn and no mark is made, which is what a
    // seat that ran out of time gets, unlike a guess that would count as a mistake.
    if (state.phase === "choose" && action.type === "pass" && !p.difficulty && !p.answered) {
      const players = {
        ...state.players,
        [seat]: { ...p, answered: true, right: false, skipped: true },
      };
      return enterAnswers(state, players);
    }
    if (state.phase === "answer" && action.type === "pass" && p.card && !p.answered) {
      const players = {
        ...state.players,
        [seat]: { ...p, answered: true, right: false, skipped: true },
      };
      return resolveAnswers(state, players);
    }
    if (state.phase === "answer" && action.type === "answer" && p.card && !p.answered) {
      const right = checkAnswer(p.card.answer, action.value);
      const players = {
        ...state.players,
        [seat]: {
          ...p,
          answered: true,
          right,
          correct: p.correct + (right ? 1 : 0),
          wrong: (p.wrong ?? 0) + (right ? 0 : 1),
        },
      };
      return resolveAnswers(state, players);
    }
    if (
      !moves(state, seat).some((m) => {
        if (m.type !== action.type) return false;
        if (m.type === "pass") return true;
        if (m.type === "double" && action.type === "double")
          return m.first === action.first && m.second === action.second;
        return "tile" in m && "tile" in action && m.tile === action.tile;
      })
    )
      return state;
    const tiles = state.tiles.map((t) => ({ ...t }));
    if (action.type === "claim") tiles[action.tile]!.owner = seat;
    if (action.type === "castle") tiles[action.tile]!.castle = true;
    if (action.type === "combo") {
      tiles[action.tile]!.owner = seat;
      tiles[action.tile]!.castle = true;
    }
    if (action.type === "double") {
      tiles[action.first]!.owner = seat;
      tiles[action.second]!.owner = seat;
    }
    if (action.type === "attack") {
      const t = tiles[action.tile]!;
      if (t.castle) {
        t.castle = false;
        t.siege = seat;
        t.siegeRound = state.round;
      } else {
        const completed = t.siege === seat;
        t.owner = seat;
        t.siege = null;
        if (completed) t.castle = true;
      }
    }
    return advance({ ...state, tiles });
  },
  publicView(state) {
    return {
      round: state.round,
      phase: state.phase,
      tiles: state.tiles.map((t) => ({ ...t })),
      scores: conquestScores(state.tiles, state.config.seats),
      correct: Object.fromEntries(
        state.config.seats.map((s) => {
          const player = state.players[s]!;
          return [
            s,
            player.correct - (state.phase === "answer" && player.answered && player.right ? 1 : 0),
          ];
        }),
      ),
      wrong: Object.fromEntries(
        state.config.seats.map((s) => {
          const player = state.players[s]!;
          const pending =
            state.phase === "answer" && player.answered && !player.skipped && !player.right;
          return [s, (player.wrong ?? 0) - (pending ? 1 : 0)];
        }),
      ),
      current: state.phase === "move" ? (state.order[state.turn] ?? null) : null,
    };
  },
  view(state, seat) {
    if (!state.config.seats.includes(seat)) throw new RangeError("Unknown seat");
    const p = state.players[seat];
    if (!p) throw new RangeError("Unknown seat");
    return {
      ...conquest.publicView(state),
      question:
        state.phase === "answer" && p.card && !p.answered
          ? (structuredClone({
              ...withoutHiddenOperand((({ answer: _answer, ...q }) => q)(p.card)),
              answerKind: p.card.answer.kind,
              ...(p.card.answer.kind === "choice" ? { choices: p.card.answer.options } : {}),
            }) as ConquestView["question"])
          : null,
      difficulty: p.difficulty,
      answered: p.answered,
    };
  },
  result(state) {
    if (state.phase !== "finished") return null;
    const scores = conquestScores(state.tiles, state.config.seats);
    const correct = Object.fromEntries(
      state.config.seats.map((s) => [s, state.players[s]!.correct]),
    );
    const best = Math.max(...Object.values(scores));
    const tied = state.config.seats.filter((s) => scores[s] === best);
    const right = Math.max(...tied.map((s) => correct[s]!));
    return { scores, correct, winners: tied.filter((s) => correct[s] === right) };
  },
};
