import * as z from "zod/mini";

/** Protocol v1. Every message travels sealed; these schemas run after unsealing, so a damaged or hostile frame stops here. */
export const PROTOCOL_VERSION = 1;
export const MAX_PLAYERS = 40;
/** The `to` of a frame every player receives. Slot 0 is the host, slots 1 to 40 are players. */
export const BROADCAST = 255;
export const HOST_SLOT = 0;
/** Longest sealed text a frame may carry. A full round's results for 40 kids is about 14,000 characters sealed; a kid's own frames stay far below the smaller limit. */
export const MAX_HOST_CT = 32_768;
export const MAX_PLAYER_CT = 4096;

const text = (max: number) => z.string().check(z.minLength(1), z.maxLength(max));
const int = (min: number, max: number) => z.int().check(z.gte(min), z.lte(max));
const ms = int(0, 24 * 60 * 60 * 1000);

export const REACTIONS = ["clap", "thumbsup", "star", "heart", "laugh"] as const;

const answerValue = z.union([
  z.number().check(z.gte(-1e9), z.lte(1e9)),
  z.boolean(),
  z.object({ n: int(-1e6, 1e6), d: int(-1e6, 1e6) }),
  z.array(int(-1e6, 1e6)).check(z.maxLength(12)),
]);

const levels = z.record(text(64), int(0, 99)).check(z.refine((r) => Object.keys(r).length <= 32));

export const gameId = z.enum(["sprint", "race", "survival"]);
export const roomMode = z.enum(["own-level", "same-questions"]);

// Player to host
export const helloMsg = z.object({
  type: z.literal("hello"),
  protocol: z.int(),
  nickname: text(40),
  avatar: text(8),
  levels,
  /** Random value kept in the kid's tab; it lets the same kid take their seat back after a reload. */
  token: text(64),
});
export const answerMsg = z.object({
  type: z.literal("answer"),
  roundId: int(1, 1e6),
  index: int(0, 10_000),
  value: answerValue,
  elapsedMs: ms,
  /** Sent again after the host reloaded, so answers it never saved are caught up in order. */
  replay: z.optional(z.boolean()),
});
export const reactMsg = z.object({ type: z.literal("react"), kind: z.enum(REACTIONS) });
export const pingMsg = z.object({
  type: z.literal("ping"),
  id: int(0, 1e6),
  /** The kid's own measurement of the last round trip, which helps the host judge answer times. */
  rttMs: z.optional(int(0, 60_000)),
});

export const playerMsg = z.discriminatedUnion("type", [helloMsg, answerMsg, reactMsg, pingMsg]);

// Host to player
const lobbyPlayer = z.object({ id: text(16), nickname: text(40), avatar: text(8) });
const boardRow = z.object({
  id: text(16),
  nickname: text(40),
  avatar: text(8),
  rank: int(1, 1000),
  score: int(0, 1e7),
  streak: int(0, 10_000),
});
const resultRow = z.object({
  id: text(16),
  nickname: text(40),
  avatar: text(8),
  rank: int(1, 1000),
  score: int(0, 1e7),
  total: int(0, 1e8),
  right: int(0, 10_000),
  wrong: int(0, 10_000),
  bestStreak: int(0, 10_000),
  fastestRightMs: z.nullable(ms),
  levels: z.optional(levels),
});
const award = z.nullable(z.object({ playerIds: z.array(text(16)), value: z.number() }));

export const welcomeMsg = z.object({
  type: z.literal("welcome"),
  protocol: z.int(),
  id: text(16),
  /** Only on the typed-code join: the room key, travelling under the key from the exchange. */
  roomKey: z.optional(text(64)),
  /** The name the host settled on; it can differ from the asked name by a number. */
  nickname: text(40),
  hostNow: z.number(),
  /** Present while this kid is in a round: how many of its answers the host already holds, so only the rest are replayed. */
  round: z.optional(z.object({ roundId: int(1, 1e6), held: int(0, 10_000) })),
});
export const deniedMsg = z.object({
  type: z.literal("denied"),
  reason: z.enum(["full", "locked", "name", "declined", "protocol"]),
});
export const lobbyMsg = z.object({
  type: z.literal("lobby"),
  players: z.array(lobbyPlayer).check(z.maxLength(MAX_PLAYERS)),
  locked: z.boolean(),
  /** Set when the host takes the room from the results back to the lobby; no other roster ends the results. */
  restart: z.optional(z.boolean()),
});
export const roundStartMsg = z.object({
  type: z.literal("roundStart"),
  roundId: int(1, 1e6),
  gameId,
  skills: z.array(text(64)).check(z.minLength(1), z.maxLength(8)),
  mode: roomMode,
  seed: text(64),
  /** In the host's clock; a kid subtracts the offset measured at join. */
  startAt: z.number(),
  durationMs: int(1000, 30 * 60 * 1000),
  /** Same-questions mode: the levels everyone plays at. */
  levels,
  /** The receiving player's own levels, keyed by player id. */
  playerLevels: z.optional(z.record(text(16), levels)),
  target: z.optional(int(1, 100)),
  lives: z.optional(int(1, 20)),
});
export const boardMsg = z.object({
  type: z.literal("board"),
  roundId: int(1, 1e6),
  rows: z.array(boardRow).check(z.maxLength(MAX_PLAYERS)),
});
export const roundEndMsg = z.object({
  type: z.literal("roundEnd"),
  roundId: int(1, 1e6),
  results: z.array(resultRow).check(z.maxLength(MAX_PLAYERS)),
  awards: z.object({ bestStreak: award, fastestRight: award, mostImproved: award }),
});
export const reactionMsg = z.object({
  type: z.literal("reaction"),
  id: text(16),
  kind: z.enum(REACTIONS),
});
/** One second's reactions in a single frame, since every frame is sealed once per kid. */
export const reactionsMsg = z.object({
  type: z.literal("reactions"),
  items: z
    .array(z.object({ id: text(16), kind: z.enum(REACTIONS) }))
    .check(z.maxLength(MAX_PLAYERS)),
});
export const closedMsg = z.object({
  type: z.literal("closed"),
  reason: z.enum(["host-ended", "host-gone", "time-limit"]),
});
export const pongMsg = z.object({
  type: z.literal("pong"),
  id: int(0, 1e6),
  hostNow: z.number(),
});

export const hostMsg = z.discriminatedUnion("type", [
  welcomeMsg,
  deniedMsg,
  lobbyMsg,
  roundStartMsg,
  boardMsg,
  roundEndMsg,
  reactionMsg,
  reactionsMsg,
  closedMsg,
  pongMsg,
]);

export type HelloMsg = z.infer<typeof helloMsg>;
export type AnswerMsg = z.infer<typeof answerMsg>;
export type PlayerMsg = z.infer<typeof playerMsg>;
export type HostMsg = z.infer<typeof hostMsg>;
export type WelcomeMsg = z.infer<typeof welcomeMsg>;
export type RoundStartMsg = z.infer<typeof roundStartMsg>;
export type BoardMsg = z.infer<typeof boardMsg>;
export type BoardRow = z.infer<typeof boardRow>;
export type RoundEndMsg = z.infer<typeof roundEndMsg>;
export type ResultRow = z.infer<typeof resultRow>;
export type LobbyPlayer = z.infer<typeof lobbyPlayer>;
export type Reaction = (typeof REACTIONS)[number];

export function parsePlayerMsg(raw: unknown): PlayerMsg | null {
  const r = z.safeParse(playerMsg, raw);
  return r.success ? r.data : null;
}
export function parseHostMsg(raw: unknown): HostMsg | null {
  const r = z.safeParse(hostMsg, raw);
  return r.success ? r.data : null;
}

/** What the relay moves. The relay stamps `from`; clients cannot choose it. */
export const clientFrame = z.object({
  t: z.literal("frame"),
  to: int(0, BROADCAST),
  k: z.enum(["r", "p"]),
  pub: z.optional(text(128)),
  ct: text(MAX_HOST_CT),
});
export type ClientFrame = z.infer<typeof clientFrame>;

/** The host never believes an answer was given faster than this, so players round up to it too and both sides rate the same elapsed time. */
export const MIN_ELAPSED_MS = 300;

/** Frames the host sends per second at most, kept under the relay's 100 per second per-socket allowance. */
export const HOST_SEND_BUDGET = 80;
