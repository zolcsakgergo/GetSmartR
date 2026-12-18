import { checkAnswer, withoutHiddenOperand } from "./answers.ts";
import { defaultCatalog } from "./catalog.ts";
import { generateQuestion } from "./generators.ts";
import { rngFromString } from "./prng.ts";
import type { TableGame } from "./tablegame.ts";
import type { AnswerValue, Question } from "./types.ts";

export const TRICKS_ANSWERS = [
  12, 18, 24, 28, 32, 36, 40, 42, 45, 48, 54, 56, 60, 63, 64, 66, 72, 75, 80, 81, 84, 90, 96, 100,
  108, 120, 144, 16, 30, 38, 50, 58, 68, 78, 88, 112,
] as const;
export const TRICKS_POWERS = [
  "reverse",
  "bullseye50",
  "bullseye100",
  "doubleTrouble",
  "doublePower",
  "bonus25",
  "middleWins",
  "luckySeven",
  "hotPotato",
] as const;
export type TricksPower = (typeof TRICKS_POWERS)[number];
export type TricksLevel = "WT" | "WA" | "EE";
export interface TricksConfig {
  seats: readonly string[];
  seed: string;
  levels: Readonly<Record<string, TricksLevel>>;
  settings?: { deckSize?: 27 | 36; powers?: boolean };
  /** Printed cards to deal instead of generated ones; every seat shuffles the same pack. */
  /** Printed questions per seat; kids at one table may hold different packs. */
  printed?: Readonly<Record<string, readonly Question[]>>;
  /** Same questions for every seat: the generated cards no longer depend on whose deck they are. */
  shared?: boolean;
}
type Player = {
  hand: Question[];
  deck: Question[];
  powers: TricksPower[];
  score: number;
  /** Plays marked right and wrong, for the results; a pass is neither. */
  right?: number;
  wrong?: number;
};
type Play = { seat: string; cards: Question[]; right: boolean; value: number };
export interface TricksState {
  config: TricksConfig;
  players: Record<string, Player>;
  leader: string;
  turn: string | null;
  power: TricksPower | null;
  plays: Play[];
  lastTrick: { winner: string | null; cards: number } | null;
  finished: boolean;
}
export type TricksAction =
  | {
      type: "play";
      cards: number[];
      answers: AnswerValue[];
      power?: TricksPower;
    }
  /** Sits the trick out: no card leaves the hand and none counts toward the winner's haul. */
  | { type: "pass" };
export type TricksLegal = { type: "play"; cardCount: number; powers: readonly TricksPower[] };
type VisibleQuestion = Omit<Question, "answer" | "index">;
export interface TricksPublicView {
  leader: string;
  turn: string | null;
  power: TricksPower | null;
  played: string[];
  counts: Record<string, { hand: number; deck: number; powers: number; score: number }>;
  lastTrick: TricksState["lastTrick"];
  finished: boolean;
}
export interface TricksView extends TricksPublicView {
  hand: VisibleQuestion[];
  powers: TricksPower[];
}
export interface TricksResult {
  scores: Record<string, number>;
  winners: string[];
}
const levelNumber: Record<TricksLevel, number> = { WT: 0, WA: 1, EE: 2 };

function winner(plays: Play[], power: TricksPower | null): string | null {
  const valid = plays.filter((p) => p.right);
  if (!valid.length) return null;
  if (power === "middleWins") {
    const sorted = [...valid].sort((a, b) => a.value - b.value);
    const middle = sorted[Math.floor((sorted.length - 1) / 2)]!.value;
    return valid.find((p) => p.value === middle)!.seat;
  }
  const rank = (v: number) => {
    switch (power) {
      case "reverse":
        return -v;
      case "bullseye50":
        return -Math.abs(v - 50);
      case "bullseye100":
        return -Math.abs(v - 100);
      case "luckySeven":
        return -Math.min(((v % 7) + 7) % 7, (7 - (((v % 7) + 7) % 7)) % 7);
      case "hotPotato":
        return Math.abs(v - 75);
      default:
        return v;
    }
  };
  return valid.reduce((best, p) => (rank(p.value) > rank(best.value) ? p : best)).seat;
}
function nextSeat(
  state: TricksState,
  after: string,
  players: Record<string, Player>,
  exclude: string[] = [],
): string | null {
  const seats = state.config.seats;
  const start = seats.indexOf(after);
  for (let i = 1; i <= seats.length; i++) {
    const seat = seats[(start + i) % seats.length]!;
    if (players[seat]!.hand.length && !exclude.includes(seat)) return seat;
  }
  return null;
}
export const tricks: TableGame<
  TricksConfig,
  TricksState,
  TricksAction,
  TricksView,
  TricksPublicView,
  TricksResult,
  TricksLegal
> = {
  init(config) {
    const { seats, seed } = config;
    const size = config.settings?.deckSize ?? 36;
    if (
      seats.length < 2 ||
      seats.length > 4 ||
      new Set(seats).size !== seats.length ||
      seats.some((s) => !s || !Object.hasOwn(levelNumber, config.levels[s] ?? "")) ||
      (size !== 27 && size !== 36)
    )
      throw new RangeError(
        "Tricks needs 2–4 distinct seats with WT, WA or EE levels and 27 or 36 cards",
      );
    const players = Object.fromEntries(
      seats.map((seat) => {
        const level = levelNumber[config.levels[seat]!]!;
        const pool: Question[] = config.printed?.[seat]
          ? config.printed[seat].slice(0, size).map((q, index) => ({ ...q, index }))
          : TRICKS_ANSWERS.slice(0, size).map((target, index) =>
              generateQuestion(
                defaultCatalog,
                config.shared ? seed : `${seed}|${seat}`,
                "expr.target",
                level,
                index,
                { target },
              ),
            );
        const deck = rngFromString(`${seed}|${seat}|deck`).shuffle(pool);
        const powers =
          config.settings?.powers === false
            ? []
            : rngFromString(`${seed}|${seat}|power`).shuffle(TRICKS_POWERS).slice(0, 2);
        return [seat, { hand: deck.slice(0, 4), deck: deck.slice(4), powers, score: 0 }];
      }),
    );
    return {
      config: structuredClone(config),
      players,
      leader: seats[0]!,
      turn: seats[0]!,
      power: null,
      plays: [],
      lastTrick: null,
      finished: false,
    };
  },
  legal(state, seat) {
    if (state.finished || state.turn !== seat) return [];
    const player = state.players[seat];
    if (!player) return [];
    return [
      {
        type: "play",
        cardCount: 1,
        powers: seat === state.leader ? player.powers.filter((p) => p !== "doubleTrouble") : [],
      },
      ...(seat === state.leader &&
      player.hand.length >= 2 &&
      player.powers.includes("doubleTrouble")
        ? [{ type: "play" as const, cardCount: 2, powers: ["doubleTrouble" as const] }]
        : []),
    ];
  },
  act(state, seat, action) {
    if (state.finished || state.turn !== seat) return state;
    const player = state.players[seat];
    if (!player) return state;
    let players = state.players;
    let plays: Play[];
    let activePower = state.power;
    if (action.type === "pass") {
      // A pass spends the seat's turn and its top card, which is scored for nobody, so a table whose only cards are
      // an absent seat's still runs out.
      if (player.hand.length === 0) return state;
      players = { ...state.players, [seat]: { ...player, hand: player.hand.slice(1) } };
      plays = [...state.plays, { seat, cards: [], right: false, value: 0 }];
    } else if (action.type === "play") {
      const power = action.power ?? null;
      if (power && (seat !== state.leader || !player.powers.includes(power))) return state;
      const count = power === "doubleTrouble" ? 2 : 1;
      if (
        action.cards.length !== count ||
        action.answers.length !== count ||
        new Set(action.cards).size !== count ||
        action.cards.some((i) => !Number.isInteger(i) || i < 0 || i >= player.hand.length)
      )
        return state;
      const cards = action.cards.map((i) => player.hand[i]!);
      const right = cards.every((card, i) => checkAnswer(card.answer, action.answers[i]!));
      let value = cards.reduce(
        (sum, card) => sum + (card.answer.kind === "number" ? card.answer.value : 0),
        0,
      );
      if (power === "doublePower") value *= 2;
      if (power === "bonus25") value += 25;
      players = {
        ...state.players,
        [seat]: {
          ...player,
          hand: player.hand.filter((_, i) => !action.cards.includes(i)),
          powers: power ? player.powers.filter((p) => p !== power) : player.powers,
          right: (player.right ?? 0) + (right ? 1 : 0),
          wrong: (player.wrong ?? 0) + (right ? 0 : 1),
        },
      };
      plays = [...state.plays, { seat, cards, right, value }];
      activePower = power ?? state.power;
    } else return state;
    const turn = nextSeat(
      state,
      seat,
      players,
      plays.map((p) => p.seat),
    );
    if (turn) return { ...state, players, plays, turn, power: activePower };
    players = { ...players };
    const winningSeat = winner(plays, activePower);
    const cardCount = plays.reduce((sum, p) => sum + p.cards.length, 0);
    if (winningSeat)
      players[winningSeat] = {
        ...players[winningSeat]!,
        score: players[winningSeat]!.score + cardCount,
      };
    for (const id of state.config.seats) {
      const p = players[id]!;
      const draw = Math.min(4 - p.hand.length, p.deck.length);
      players[id] = { ...p, hand: [...p.hand, ...p.deck.slice(0, draw)], deck: p.deck.slice(draw) };
    }
    const leader = nextSeat(state, state.leader, players);
    return {
      ...state,
      players,
      plays: [],
      power: null,
      leader: leader ?? state.leader,
      turn: leader,
      finished: leader === null,
      lastTrick: { winner: winningSeat, cards: cardCount },
    };
  },
  publicView(state) {
    return {
      leader: state.leader,
      turn: state.turn,
      power: state.power,
      played: state.plays.map((p) => p.seat),
      counts: Object.fromEntries(
        state.config.seats.map((s) => {
          const p = state.players[s]!;
          return [
            s,
            { hand: p.hand.length, deck: p.deck.length, powers: p.powers.length, score: p.score },
          ];
        }),
      ),
      lastTrick: state.lastTrick ? { ...state.lastTrick } : null,
      finished: state.finished,
    };
  },
  view(state, seat) {
    const p = state.players[seat];
    if (!state.config.seats.includes(seat) || !p) throw new RangeError("Unknown seat");
    return {
      ...tricks.publicView(state),
      hand: p.hand.map(({ answer: _answer, index: _index, ...question }) =>
        structuredClone(withoutHiddenOperand(question)),
      ),
      powers: [...p.powers],
    };
  },
  result(state) {
    if (!state.finished) return null;
    const scores = Object.fromEntries(state.config.seats.map((s) => [s, state.players[s]!.score]));
    const best = Math.max(...Object.values(scores));
    return { scores, winners: state.config.seats.filter((s) => scores[s] === best) };
  },
};
