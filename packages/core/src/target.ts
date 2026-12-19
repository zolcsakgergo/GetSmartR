import { getSkill } from "./catalog.ts";
import type { GameConfig } from "./minigames.ts";
import { rngFromString } from "./prng.ts";
import { applyAnswer, pickLevel, ratingOf } from "./rating.ts";

/** Hit the Target: join every tile with + − × ÷ so the sum comes as close to the target as possible. */
export const TARGET_ROUNDS = 5;
/** The skill whose rating picks the level; its five levels are the five sizes of tile set below. */
export const TARGET_SKILL = "expr.steps";

export type TargetOp = "+" | "-" | "*" | "/";
const OPS_BY_LEVEL: readonly string[] = ["+-", "+-*", "+-*", "+-*/", "+-*/"];
/** Per level: tiles, the largest tile and the largest target. */
const LEVELS = [
  [3, 9, 20],
  [3, 10, 60],
  [4, 12, 150],
  [4, 20, 400],
  [5, 25, 999],
] as const;

const SIGNS = { "+": "+", "-": "−", "*": "×", "/": "÷" } as const;

/** Value of tiles joined in the given order with the usual precedence; null unless every division is whole. */
export function evalTarget(
  tiles: readonly number[],
  order: readonly number[],
  ops: readonly TargetOp[],
): number | null {
  const n = tiles.length;
  if (
    order.length !== n ||
    ops.length !== n - 1 ||
    new Set(order).size !== n ||
    order.some((i) => !Number.isInteger(i) || i < 0 || i >= n)
  )
    return null;
  let sum = 0;
  let sign = 1;
  let term = tiles[order[0] as number] as number;
  for (let i = 0; i < n - 1; i++) {
    const op = ops[i];
    const t = tiles[order[i + 1] as number] as number;
    if (op === "*") term *= t;
    else if (op === "/") {
      if (t === 0 || term % t !== 0) return null;
      term /= t;
    } else {
      sum += sign * term;
      sign = op === "+" ? 1 : -1;
      term = t;
    }
  }
  return sum + sign * term;
}

export const targetText = (
  tiles: readonly number[],
  order: readonly number[],
  ops: readonly TargetOp[],
): string =>
  order
    .map((o, i) => (i ? `${SIGNS[ops[i - 1] as TargetOp]} ${tiles[o]}` : String(tiles[o])))
    .join(" ");

/** 3 stars for a hit, 2 within 5, 1 within 10. */
export const targetStars = (miss: number): number =>
  miss === 0 ? 3 : miss <= 5 ? 2 : miss <= 10 ? 1 : 0;

export interface TargetRound {
  tiles: number[];
  target: number;
  level: number;
  /** One way to hit it, as the tile order and signs. */
  solution: { order: number[]; ops: TargetOp[] };
}

/** The same seed and round give every browser the same tiles, so the host can check any answer. */
export function targetRound(seed: string, level: number, round: number): TargetRound {
  const [n, tile, max] = LEVELS[level] as (typeof LEVELS)[number];
  const rng = rngFromString(`${seed}|target|${level}|${round}`);
  const signs = OPS_BY_LEVEL[level] as string;
  for (let tries = 0; ; tries++) {
    const seq = Array.from({ length: n }, () => rng.int(1, tile));
    const ops = Array.from({ length: n - 1 }, () =>
      tries > 200 ? "+" : (rng.pick(signs.split("")) as TargetOp),
    );
    const idx = seq.map((_, i) => i);
    const value = evalTarget(seq, idx, ops);
    if (value === null || value < 1 || value > max) continue;
    const shown = rng.shuffle(idx);
    return {
      tiles: shown.map((i) => seq[i] as number),
      target: value,
      level,
      solution: { order: idx.map((i) => shown.indexOf(i)), ops },
    };
  }
}

export type TargetConfig = Omit<GameConfig, "gameId"> & { gameId: "target" };

export interface TargetState {
  config: TargetConfig;
  round: number;
  stars: number;
  exact: number;
  learner: GameConfig["learner"];
  /** How the round just played went, with a way it could have been hit. */
  last: { value: number; stars: number; solution: string } | null;
}

export type TargetStep = { kind: "done" } | { kind: "round"; round: TargetRound; index: number };
export interface TargetAction {
  kind: "answer";
  order: number[];
  ops: TargetOp[];
}

export function initTarget(config: TargetConfig): TargetState {
  if (!config.skillIds.length) throw new RangeError("A game needs at least one skill");
  return { config, round: 0, stars: 0, exact: 0, learner: config.learner, last: null };
}

function levelOf(state: TargetState): number {
  const { config } = state;
  const skill = getSkill(config.catalog, TARGET_SKILL);
  const level =
    config.mode === "own-level"
      ? pickLevel(skill, ratingOf(state.learner, TARGET_SKILL).theta)
      : (config.levels?.[TARGET_SKILL] ?? 0);
  return Math.min(LEVELS.length - 1, Math.max(0, level));
}

const seedOf = (c: TargetConfig): string =>
  c.mode === "own-level" ? `${c.seed}:${c.playerId}` : c.seed;

export function nextTarget(state: TargetState): TargetStep {
  if (state.round >= TARGET_ROUNDS) return { kind: "done" };
  return {
    kind: "round",
    index: state.round,
    round: targetRound(seedOf(state.config), levelOf(state), state.round),
  };
}

export function actTarget(
  state: TargetState,
  action: TargetAction,
  elapsedMs: number,
): TargetState {
  const step = nextTarget(state);
  if (
    step.kind !== "round" ||
    action.kind !== "answer" ||
    !Number.isFinite(elapsedMs) ||
    elapsedMs < 0
  )
    return state;
  const { tiles, target, solution, level } = step.round;
  const value = evalTarget(tiles, action.order, action.ops);
  if (value === null) return state;
  const stars = targetStars(Math.abs(value - target));
  const limit = getSkill(state.config.catalog, TARGET_SKILL).levels[level]?.timeLimitMs ?? 60_000;
  return {
    ...state,
    round: state.round + 1,
    stars: state.stars + stars,
    exact: state.exact + Number(stars === 3),
    last: { value, stars, solution: targetText(tiles, solution.order, solution.ops) },
    learner: applyAnswer(state.learner, state.config.catalog, {
      skillId: TARGET_SKILL,
      level,
      right: stars === 3,
      elapsedMs: Math.min(elapsedMs, limit),
      timeLimitMs: limit,
    }),
  };
}
