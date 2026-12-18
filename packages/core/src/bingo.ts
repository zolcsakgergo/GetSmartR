import { checkAnswer } from "./answers.ts";
import { getSkill } from "./catalog.ts";
import { generateQuestion } from "./generators.ts";
import type { RoomMode } from "./minigames.ts";
import { rngFromString } from "./prng.ts";
import { applyAnswer, type Learner, pickLevel, ratingOf } from "./rating.ts";
import type { AnswerValue, Catalog, Question } from "./types.ts";

export const BINGO_SIDE = 4;
export const BINGO_CELLS = BINGO_SIDE * BINGO_SIDE;
/** Marks a completed row, column or diagonal earns on top of its cells. */
export const BINGO_LINE_BONUS = 3;
/** The solo card's clock. */
export const BINGO_SOLO_MS = 180_000;

export interface BingoConfig {
  catalog: Catalog;
  seed: string;
  playerId: string;
  mode: RoomMode;
  skillIds: string[];
  levels?: Record<string, number>;
  learner: Learner;
}

export interface BingoState {
  config: BingoConfig;
  /** The 16 questions called one at a time; each answer is on the card. */
  calls: Question[];
  /** The numbers on this kid's card, row by row. */
  card: number[];
  marked: boolean[];
  /** How many calls are used up. */
  called: number;
  right: number;
  wrong: number;
  learner: Learner;
}

export type BingoAction = { kind: "tap"; cell: number };

const LINES: number[][] = (() => {
  const n = BINGO_SIDE;
  const rows = Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => r * n + c));
  const cols = Array.from({ length: n }, (_, c) => Array.from({ length: n }, (_, r) => r * n + c));
  return [
    ...rows,
    ...cols,
    Array.from({ length: n }, (_, i) => i * n + i),
    Array.from({ length: n }, (_, i) => i * n + n - 1 - i),
  ];
})();

/** Questions with a number answer only, so every call can sit on a card; repeated answers are used only when a skill is too small to give 16 different ones. */
function makeCalls(config: BingoConfig): Question[] {
  const calls: Question[] = [];
  const seen = new Set<number>();
  const n = config.skillIds.length;
  if (!n) throw new RangeError("A game needs at least one skill");
  for (let pass = 0; pass < 2 && calls.length < BINGO_CELLS; pass++) {
    for (let i = 0; i < 300 && calls.length < BINGO_CELLS; i++) {
      const skillId = config.skillIds[i % n] as string;
      const skill = getSkill(config.catalog, skillId);
      const own = config.mode === "own-level";
      const level = own
        ? pickLevel(skill, ratingOf(config.learner, skillId).theta)
        : (config.levels?.[skillId] ?? 0);
      const seed = own ? `${config.seed}:${config.playerId}:bingo` : `${config.seed}:bingo`;
      const q = generateQuestion(config.catalog, seed, skillId, level, i + pass * 300);
      if (q.answer.kind !== "number") continue;
      if (pass === 0 && seen.has(q.answer.value)) continue;
      seen.add(q.answer.value);
      calls.push({ ...q, index: calls.length });
    }
  }
  if (calls.length < BINGO_CELLS) throw new RangeError("These skills give no number answers");
  return calls;
}

export function initBingo(config: BingoConfig): BingoState {
  const calls = makeCalls(config);
  const card = rngFromString(`${config.seed}:bingo:card:${config.playerId}`).shuffle(
    calls.map((q) => (q.answer.kind === "number" ? q.answer.value : 0)),
  );
  return {
    config,
    calls,
    card,
    marked: card.map(() => false),
    called: 0,
    right: 0,
    wrong: 0,
    learner: config.learner,
  };
}

export const bingoDone = (s: BingoState): boolean => s.called >= s.calls.length;
export const bingoCall = (s: BingoState): Question | null => s.calls[s.called] ?? null;
export const bingoLines = (marked: readonly boolean[]): number =>
  LINES.filter((line) => line.every((i) => marked[i])).length;
export const bingoScore = (s: BingoState): number =>
  s.marked.filter(Boolean).length + BINGO_LINE_BONUS * bingoLines(s.marked);

/** Tapping the cell that holds the called answer marks it; any other tap spends the call with no mark. */
export function actBingo(s: BingoState, action: BingoAction, elapsedMs: number): BingoState {
  const call = bingoCall(s);
  if (
    !call ||
    action.kind !== "tap" ||
    !Number.isInteger(action.cell) ||
    action.cell < 0 ||
    action.cell >= BINGO_CELLS ||
    !Number.isFinite(elapsedMs) ||
    elapsedMs < 0
  )
    return s;
  const right =
    !s.marked[action.cell] && checkAnswer(call.answer, s.card[action.cell] as AnswerValue);
  return {
    ...s,
    called: s.called + 1,
    marked: s.marked.map((m, i) => m || (right && i === action.cell)),
    right: s.right + Number(right),
    wrong: s.wrong + Number(!right),
    learner: applyAnswer(s.learner, s.config.catalog, {
      skillId: call.skillId,
      level: call.level,
      right,
      elapsedMs,
      timeLimitMs: call.timeLimitMs,
    }),
  };
}
