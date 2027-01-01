import * as z from "zod/mini";

/** Protocol v2. Every message travels sealed; these schemas run after unsealing, so a damaged or hostile frame stops here. */
export const PROTOCOL_VERSION = 2;
export const MAX_PLAYERS = 40;
/** The `to` of a frame every player receives. Slot 0 is the host, slots 1 to 40 are players. */
export const BROADCAST = 255;
export const HOST_SLOT = 0;
/** Longest sealed text a frame may carry. A full round's results for 40 kids is about 14,000 characters sealed; a kid's own frames stay far below the smaller limit. */
export const MAX_HOST_CT = 32_768;
export const MAX_PLAYER_CT = 4096;
/** How long a room stays open before the relay ends it. The help page quotes it, so it lives beside the other limits. */
export const ROOM_LIFE_MS = 3 * 60 * 60 * 1000;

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

export const LEGACY_GAME_IDS = ["sprint", "race", "survival"] as const;
/** Games the host runs for the kids: it keeps the seed and the game state, and each kid receives only their own view. */
export const HOSTED_GAME_IDS = [
  "fortune",
  "archipelago",
  "detectives",
  "conquest",
  "tricks",
  "bingo",
  "pinit",
  "balance",
  "zoo",
  "nap",
  "gulp",
  "reef",
  "juggle",
  "pyramid",
  "product4",
  "tug",
  "target",
] as const;
export const gameId = z.enum([...LEGACY_GAME_IDS, ...HOSTED_GAME_IDS]);

/** What a score counts, so a board that mixes games can say what each number is. */
export const unit = z.enum([
  "points",
  "tokens",
  "squares",
  "missions",
  "cards",
  "stars",
  "scales",
  "boosts",
  "creatures",
]);
/** Breaks a tie between equal scores: `lower` or `higher` value wins. */
export const tiebreak = z.nullable(
  z.object({ value: z.number().check(z.gte(0), z.lte(1e9)), order: z.enum(["lower", "higher"]) }),
);

export const MAX_TEAMS = 5;
export const PLAY_MODES = ["tables", "teams"] as const;
export const SEATING = ["random", "level"] as const;
export const STANDINGS = ["scores", "placement"] as const;
export const DEFAULT_TURN_MS = 60_000;
/** A seat whose connection dropped keeps its place this long before the host passes for it. */
export const SEAT_HOLD_MS = 2 * 60 * 1000;
const settingValue = z.union([z.string().check(z.maxLength(16)), z.number(), z.boolean()]);
/** Round settings are a small closed bag; the host validates the keys each game reads. */
export const roundSettings = z
  .record(text(24), settingValue)
  .check(z.refine((r) => Object.keys(r).length <= 12));
export type RoundSettings = z.infer<typeof roundSettings>;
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
  /** A link join seals a fixed word under the room key, so the host can tell a kid who holds the key from one who guessed it. */
  proof: z.optional(text(400)),
});
export const answerMsg = z.object({
  type: z.literal("answer"),
  roundId: int(1, 1e6),
  index: int(0, 10_000),
  value: answerValue,
  elapsedMs: ms,
  /** Sent again, so answers the host refused, or never saved before a reload, are caught up in order. */
  replay: z.optional(z.boolean()),
});
/**
 * A move in a hosted game. The host checks `action` against the game's own schema; `seq` rises with every action a
 * kid sends so a repeated or reordered frame is ignored, and `tableId` must be the table the kid sits at.
 */
export const actionMsg = z.object({
  type: z.literal("action"),
  roundId: int(1, 1e6),
  tableId: text(8),
  seq: int(1, 1e6),
  action: z.record(text(16), z.unknown()),
});
export const reactMsg = z.object({ type: z.literal("react"), kind: z.enum(REACTIONS) });
export const pingMsg = z.object({
  type: z.literal("ping"),
  id: int(0, 1e6),
  /** The kid's own measurement of the last round trip, which helps the host judge answer times. */
  rttMs: z.optional(int(0, 60_000)),
});

/**
 * The kid's page holds everything it needs to play the start the host numbered, or with `wait` has begun to fetch it.
 */
export const readyMsg = z.object({
  type: z.literal("ready"),
  n: int(1, 1e6),
  wait: z.optional(z.boolean()),
});

export const playerMsg = z.discriminatedUnion("type", [
  readyMsg,
  helloMsg,
  answerMsg,
  actionMsg,
  reactMsg,
  pingMsg,
]);

// Host to player
const table = z.object({
  id: text(8),
  seats: z.array(text(16)).check(z.minLength(1), z.maxLength(5)),
});
/** Team play: a team is one seat of a table, and `seats` lists the kids who play for it. */
const team = z.object({
  id: text(8),
  seats: z.array(text(16)).check(z.minLength(1), z.maxLength(MAX_PLAYERS)),
});
const lobbyPlayer = z.object({ id: text(16), nickname: text(40), avatar: text(8) });
const boardRow = z.object({
  id: text(16),
  nickname: text(40),
  avatar: text(8),
  rank: int(1, 1000),
  score: int(0, 1e7),
  streak: int(0, 10_000),
  unit,
  tiebreak,
});
const resultRow = z.object({
  id: text(16),
  nickname: text(40),
  avatar: text(8),
  rank: int(1, 1000),
  score: int(0, 1e7),
  total: int(0, 1e8),
  right: int(0, 10_000),
  wrong: z.optional(int(0, 10_000)),
  bestStreak: int(0, 10_000),
  fastestRightMs: z.nullable(ms),
  levels: z.optional(levels),
  unit,
  tiebreak,
  /** Hosted games: the table the kid sat at and the rank among its seats. */
  tableId: z.optional(text(8)),
  tableRank: z.optional(int(1, 5)),
  /** Team play: the team the kid played for. */
  team: z.optional(text(8)),
  /** Points for this round's rank; the standings add them when the room counts placement. */
  placement: z.optional(int(0, 1000)),
});
const award = z.nullable(z.object({ playerIds: z.array(text(16)), value: z.number() }));

export const welcomeMsg = z.object({
  type: z.literal("welcome"),
  protocol: z.int(),
  id: text(16),
  /** The room key, sealed under the kid's own key and sent only once the host admits the kid. */
  roomKey: z.optional(text(64)),
  /** The name the host settled on; it can differ from the asked name by a number. */
  nickname: text(40),
  hostNow: z.number(),
  /** Present while this kid is in a round: how many of its answers the host already holds, so only the rest are replayed. */
  round: z.optional(z.object({ roundId: int(1, 1e6), held: int(0, 10_000) })),
});
export const deniedMsg = z.object({
  type: z.literal("denied"),
  reason: z.enum(["full", "locked", "name", "declined", "protocol", "link", "tab"]),
});
export const lobbyMsg = z.object({
  type: z.literal("lobby"),
  players: z.array(lobbyPlayer).check(z.maxLength(MAX_PLAYERS)),
  locked: z.boolean(),
  /** Set when the host takes the room from the results back to the lobby; no other roster ends the results. */
  restart: z.optional(z.boolean()),
  /** A round is counting down or running, which a child outside it cannot otherwise tell. */
  running: z.optional(z.boolean()),
});
export const roundStartMsg = z.object({
  type: z.literal("roundStart"),
  roundId: int(1, 1e6),
  gameId,
  skills: z.array(text(64)).check(z.minLength(1), z.maxLength(8)),
  mode: roomMode,
  /** Absent for hosted games: the host keeps the seed until the round ends. */
  seed: z.optional(text(64)),
  /** Absent from a host whose page predates it; see `catalogFor`. */
  sums: z.optional(z.int()),
  /** In the host's clock; a kid subtracts the offset measured at join. */
  startAt: z.number(),
  durationMs: int(1000, 30 * 60 * 1000),
  /** Same-questions mode: the levels everyone plays at. */
  levels,
  /** The receiving player's own levels, keyed by player id. */
  playerLevels: z.optional(z.record(text(16), levels)),
  target: z.optional(int(1, 100)),
  lives: z.optional(int(1, 20)),
  /** For a kid back in a round they run themselves: each answer the host holds, with its value `v`, the time it scored in `s` and the time it rated in `r`. */
  done: z.optional(z.array(z.object({ v: answerValue, s: ms, r: ms }))),
  /** Hosted games: every table and who sits at it. A solo game seats each kid alone. */
  tables: z.optional(z.array(table).check(z.maxLength(MAX_PLAYERS))),
  settings: z.optional(roundSettings),
  /** Team play: the teams and their members. Each team's id is the seat it holds in `tables`. */
  teams: z.optional(z.array(team).check(z.minLength(2), z.maxLength(MAX_TEAMS))),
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
  /** The game these results are of: a returning kid's page may not know what was played. */
  gameId: z.optional(gameId),
  /** Hosted games: the seed, shown only now that nothing it decides can still be gained from. */
  seed: z.optional(text(64)),
});
/**
 * One kid's own view of their table, sealed under that kid's key alone. `rev` rises with every change at the table;
 * `ack` is the last action of this kid the host has dealt with, so a kid can tell a refused move from a lost frame.
 */
export const viewMsg = z.object({
  type: z.literal("view"),
  roundId: int(1, 1e6),
  tableId: text(8),
  rev: int(0, 1e6),
  ack: int(0, 1e6),
  view: z.record(text(24), z.unknown()),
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
  heldMs: z.optional(z.number()),
});

/**
 * The game to fetch: `n` is 0 when the teacher has only picked it, and numbers the start that waits for this kid to
 * answer `ready`.
 */
export const prepareMsg = z.object({
  type: z.literal("prepare"),
  gameId,
  n: int(0, 1e6),
  /** The track length the teacher's setup would give Zoo Escape; other games ignore it. */
  course: z.optional(int(0, 99)),
});

export const hostMsg = z.discriminatedUnion("type", [
  prepareMsg,
  welcomeMsg,
  deniedMsg,
  lobbyMsg,
  roundStartMsg,
  boardMsg,
  roundEndMsg,
  viewMsg,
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
export type ActionMsg = z.infer<typeof actionMsg>;
export type ViewMsg = z.infer<typeof viewMsg>;
export type Unit = z.infer<typeof unit>;
export type Tiebreak = z.infer<typeof tiebreak>;
export type TableSeats = z.infer<typeof table>;
export type TeamSeats = z.infer<typeof team>;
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
