import { getSkill } from "./catalog.ts";
import { rngFromString } from "./prng.ts";
import type { Catalog } from "./types.ts";

/** One number line: the range a pin may sit on, and what kind of numbers are asked for. */
export interface PinLine {
  min: number;
  max: number;
}
/** Pin It's five lines, from the easiest: 0 to 10, 0 to 100, 0 to 1000, 0 to 1 (fractions and decimals), −10 to 10. */
export const PIN_LINES: readonly PinLine[] = [
  { min: 0, max: 10 },
  { min: 0, max: 100 },
  { min: 0, max: 1000 },
  { min: 0, max: 1 },
  { min: -10, max: 10 },
];
export const PIN_THROWS = 10;
/** A pin is placed in whole thousandths of the line, so every browser and the host agree on it exactly. */
export const PIN_STEPS = 1000;
/** A pin within this share of the line earns 3, 2 and 1 stars. */
const STAR_SHARE = [0.02, 0.05, 0.1] as const;

/** The number to find. A fraction carries its numerator and denominator so the screen can print 3/4 instead of 0.75. */
export interface PinTarget {
  value: number;
  n?: number;
  d?: number;
}

export interface PinThrow {
  target: PinTarget;
  /** Where the pin went, in thousandths of the line. */
  pin: number;
  stars: number;
}

export interface PinItConfig {
  seed: string;
  playerId: string;
  /** Index into PIN_LINES. */
  level: number;
}

export interface PinItState {
  config: PinItConfig;
  throws: readonly PinThrow[];
  stars: number;
}

export type PinItAction = { kind: "pin"; pin: number };

const FRACTIONS: readonly [number, number][] = [
  [1, 2],
  [1, 4],
  [3, 4],
  [1, 5],
  [2, 5],
  [3, 5],
  [4, 5],
  [1, 8],
  [3, 8],
  [5, 8],
  [7, 8],
  [1, 10],
  [3, 10],
  [7, 10],
  [9, 10],
];

const clampLevel = (level: number): number =>
  Math.min(PIN_LINES.length - 1, Math.max(0, Math.trunc(level)));

/** The target of throw `i`: the same for everyone who shares the seed and the line. */
export function pinTarget(config: PinItConfig, i: number): PinTarget {
  const level = clampLevel(config.level);
  const rng = rngFromString(`${config.seed}|pinit|${level}|${i}`);
  const line = PIN_LINES[level] as PinLine;
  if (level !== 3) return { value: rng.int(line.min, line.max) };
  if (rng.next() < 0.5) return { value: rng.int(1, 9) / 10 };
  const [n, d] = rng.pick(FRACTIONS);
  return { value: n / d, n, d };
}

/** The line position of a target, in thousandths. */
export function pinPosition(config: PinItConfig, target: PinTarget): number {
  const line = PIN_LINES[clampLevel(config.level)] as PinLine;
  return Math.round(((target.value - line.min) / (line.max - line.min)) * PIN_STEPS);
}

/** 3, 2 or 1 star for a pin within 2%, 5% or 10% of the line from the target; 0 beyond that. */
export function pinStars(pin: number, targetPos: number): number {
  const off = Math.abs(pin - targetPos) / PIN_STEPS;
  return STAR_SHARE.filter((share) => off <= share + 1e-9).length;
}

export function initPinIt(config: PinItConfig): PinItState {
  return { config: { ...config, level: clampLevel(config.level) }, throws: [], stars: 0 };
}

export const pinItDone = (s: PinItState): boolean => s.throws.length >= PIN_THROWS;

/** The target to place now, or null once all throws are used. */
export const nextPinIt = (s: PinItState): PinTarget | null =>
  pinItDone(s) ? null : pinTarget(s.config, s.throws.length);

/** A pin outside the line or off the thousandths grid changes nothing, so the host can tell a refusal from a move. */
export function actPinIt(s: PinItState, action: PinItAction): PinItState {
  const target = nextPinIt(s);
  if (!target || action.kind !== "pin") return s;
  if (!Number.isInteger(action.pin) || action.pin < 0 || action.pin > PIN_STEPS) return s;
  const stars = pinStars(action.pin, pinPosition(s.config, target));
  return {
    ...s,
    throws: [...s.throws, { target, pin: action.pin, stars }],
    stars: s.stars + stars,
  };
}

/** The line a kid plays: the share of the chosen skills' levels they have reached, spread over the five lines. */
export function pinLevel(
  catalog: Catalog,
  skillIds: readonly string[],
  levelOf: (skillId: string) => number,
): number {
  let share = 0;
  for (const id of skillIds) {
    const top = Math.max(1, getSkill(catalog, id).levels.length - 1);
    share += levelOf(id) / top;
  }
  return clampLevel(Math.floor((share / Math.max(1, skillIds.length)) * PIN_LINES.length));
}

/** What a kid sees of a game: the number to place now and how the last pin went; never a later target. */
export function pinItView(s: PinItState) {
  const last = s.throws.at(-1);
  return {
    level: s.config.level,
    round: s.throws.length,
    stars: s.stars,
    target: nextPinIt(s),
    last: last
      ? {
          target: last.target,
          at: pinPosition(s.config, last.target),
          pin: last.pin,
          stars: last.stars,
        }
      : null,
    done: pinItDone(s),
  };
}
export type PinItView = ReturnType<typeof pinItView>;
