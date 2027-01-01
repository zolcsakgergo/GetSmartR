import {
  type AnswerValue,
  type Catalog,
  type GameState,
  type Learner,
  type LegacyGameId,
  type Minigame,
  minigames,
  type PlayerRoundStats,
  type RoomMode,
  rankScores,
  rngFromString,
  roundAwards,
} from "@getsmartr/core";
import { type GameDriver, type HostedGameId, isHosted, type SeatResult } from "./games/index.ts";
import {
  buildHosted,
  driverOf,
  type HostedRun,
  hostedAction,
  hostedHostAction,
  hostedTimers,
  initTable,
  noteAway,
  noteBack,
  openTables,
  placementPoints,
  rankHosted,
  seatRound,
  TABLE_IDS,
  type TableRun,
  tableOf,
  teamRound,
  validSettings,
  viewEffects,
} from "./hosted.ts";
import { BOARD_INTERVAL_MS, boardDue, buildBoard } from "./leaderboard.ts";
import {
  catalogFor,
  type Levels,
  learnerFromLevels,
  levelsFromLearner,
  medianLevels,
  sanitizeLevels,
} from "./levels.ts";
import { isAvatar, isGeneratedName, uniqueName } from "./names.ts";
import {
  type ActionMsg,
  type AnswerMsg,
  type BoardRow,
  type HelloMsg,
  HOST_SLOT,
  type HostMsg,
  MAX_PLAYERS,
  MIN_ELAPSED_MS,
  PROTOCOL_VERSION,
  parseHostMsg,
  type Reaction,
  type ResultRow,
  type RoundSettings,
  type STANDINGS,
} from "./protocol.ts";
import { gradeAnswer, initGame, legacyGame, type ReplayedAnswer, replay } from "./replay.ts";

/**
 * The host's browser is the room's referee. This reducer holds everything the referee knows and is pure:
 * events in (with the time they happened), new state and a list of effects out. The session code around it
 * seals and sends the effects and owns the clock.
 */

export const COUNTDOWN_MS = 3000;
/** Late answers have this grace period except in Zoo Escape, which stops at its three-minute deadline. */
export const END_GRACE_MS = 2000;
/** How early an answer may arrive, by the host's clock, and still count. */
export const START_SLACK_MS = 500;
/** Longest round-trip time the host will give a kid credit for when judging how long an answer took. */
export const MAX_RTT_CREDIT_MS = 2000;

export interface RoundConfig {
  gameId: LegacyGameId | HostedGameId;
  skills: string[];
  mode: RoomMode;
  durationMs: number;
  /** Same-questions mode: the levels everyone plays. Missing skills default to the room's median level. */
  levels?: Levels;
  target?: number;
  lives?: number;
  /** Hosted games: seating, turn timer and game options. */
  settings?: RoundSettings;
  /** Set by the host as a round starts; see `catalogFor`. */
  sums?: number;
  /** A knockout: who is still in, and how many were in each earlier round. */
  cup?: { in: readonly string[]; path: readonly number[] };
}

export interface HostPlayer {
  id: string;
  token: string;
  nickname: string;
  avatar: string;
  /** Seat on the relay, or null while the kid is disconnected. */
  slot: number | null;
  admitted: boolean;
  levels: Levels;
  /** Points over every round in this room. */
  total: number;
  previousScore: number | null;
  rttMs: number;
  lastReactAt: number;
}

export interface RoundRun {
  roundId: number;
  config: RoundConfig;
  /** Levels used in same-questions mode, after defaults. */
  levels: Levels;
  seed: string;
  startAt: number;
  endsAt: number;
  /** Who plays this round. Kids who join later watch. */
  participants: string[];
  /** Knockout racers the start went on without: reconnecting does not seat them before the next race. */
  out?: string[];
  games: Record<string, GameState>;
  /** Every accepted answer, so a reload can replay them. */
  log: Record<string, LoggedAnswer[]>;
  lastAnswerAt: Record<string, number>;
  /**
   * When a kid reached a Race target: the later of the answer's arrival and the round start plus the kid's game clock,
   * which counts every wrong-answer pause, so skipping a pause in a modified browser gains no place. The earliest wins.
   */
  finishedAt: Record<string, number>;
  dirty: boolean;
  lastBoardAt: number | null;
  /** Hosted games: the tables and their clocks. Null for the games each kid runs in their own browser. */
  hosted: HostedRun | null;
}

export interface LoggedAnswer {
  /** The time the kid reported, which rates its own level; elapsedMs is the believed time that scores it. */
  ratedMs?: number;
  index: number;
  value: AnswerValue;
  elapsedMs: number;
}

export type HostPhase = "lobby" | "countdown" | "round" | "results" | "closed";

export interface HostState {
  phase: HostPhase;
  code: string;
  locked: boolean;
  autoAdmit: boolean;
  nextPlayer: number;
  nextRound: number;
  players: Record<string, HostPlayer>;
  /** `scores` adds each round's own score to a kid's total; `placement` adds points for the place they came in. */
  standings: (typeof STANDINGS)[number];
  round: RoundRun | null;
  lastResults: Extract<HostMsg, { type: "roundEnd" }> | null;
  /** The game those results are of, which results saved before they named it do not; absent in a room older still. */
  lastGameId?: string | null;
  /** How the host ran that round, from which a knockout's next one follows. */
  lastConfig?: RoundConfig;
}

export type HostEvent =
  | { type: "knock"; slot: number; hello: HelloMsg; now: number }
  | { type: "admit"; id: string; now: number }
  | { type: "decline"; id: string; now: number }
  | { type: "admitAll"; now: number }
  | { type: "setLocked"; locked: boolean }
  | { type: "setAutoAdmit"; on: boolean }
  | {
      type: "start";
      config: RoundConfig;
      seed: string;
      now: number;
      countdownMs?: number | undefined;
      /** Only these kids play: the ones whose pages were ready. */
      only?: readonly string[] | undefined;
    }
  | { type: "answer"; slot: number; msg: AnswerMsg; now: number }
  | { type: "action"; slot: number; msg: ActionMsg; now: number }
  | { type: "hostAction"; id: string; now: number }
  | { type: "setStandings"; standings: (typeof STANDINGS)[number] }
  | { type: "react"; slot: number; kind: Reaction; now: number }
  | { type: "ping"; slot: number; id: number; rttMs: number | undefined; now: number }
  | { type: "peer"; slot: number; up: boolean; now: number }
  | { type: "tick"; now: number }
  | { type: "toLobby"; now: number }
  /** The host ends a running round early; what has been played counts. */
  | { type: "stop" }
  | { type: "close"; reason: "host-ended" | "time-limit" };

export type HostEffect =
  | { type: "send"; to: number | "all"; msg: HostMsg }
  | { type: "reaction"; id: string; kind: Reaction }
  | { type: "persist" }
  | { type: "endRoom" };

export interface HostContext {
  catalog: Catalog;
  /** Hosted games already loaded; a round of one cannot start before its game is here. */
  games?: Partial<Record<HostedGameId, GameDriver>>;
  /** Printed decks for rounds the host set to printed play. */
  decks?: Partial<Record<HostedGameId, unknown>>;
}

export interface Step {
  state: HostState;
  effects: HostEffect[];
}

export function newHostState(code: string): HostState {
  return {
    phase: "lobby",
    code,
    locked: false,
    autoAdmit: false,
    nextPlayer: 1,
    nextRound: 1,
    players: {},
    standings: "scores",
    round: null,
    lastResults: null,
  };
}

const same = (state: HostState): Step => ({ state, effects: [] });

export const admittedPlayers = (s: HostState): HostPlayer[] =>
  Object.values(s.players).filter((p) => p.admitted);

/** Results as one kid gets them: classmates' standings without their skill levels. */
export function forKid(msg: Extract<HostMsg, { type: "roundEnd" }>, id: string): HostMsg {
  return {
    ...msg,
    // An undefined field is not in the message that is sent.
    results: msg.results.map((row) => (row.id === id ? row : { ...row, levels: undefined })),
  };
}

export function currentLobby(s: HostState): Extract<HostMsg, { type: "lobby" }> {
  return {
    type: "lobby",
    players: admittedPlayers(s).map(({ id, nickname, avatar }) => ({ id, nickname, avatar })),
    locked: s.locked,
    ...(s.round ? { running: true } : {}),
  };
}

/** What a knocking kid is sent: no roster, only whether a round is running. */
const knockReply = (s: HostState, slot: number): HostEffect => ({
  type: "send",
  to: slot,
  msg: { ...currentLobby(s), players: [], locked: false },
});

const findByToken = (s: HostState, token: string): HostPlayer | undefined =>
  Object.values(s.players).find((p) => p.token === token);

const findBySlot = (s: HostState, slot: number): HostPlayer | undefined =>
  Object.values(s.players).find((p) => p.slot === slot);

function withPlayer(s: HostState, p: HostPlayer): HostState {
  return { ...s, players: { ...s.players, [p.id]: p } };
}

function welcome(s: HostState, p: HostPlayer, now: number): HostEffect {
  const held = s.round?.participants.includes(p.id) ? (s.round.log[p.id]?.length ?? 0) : null;
  return {
    type: "send",
    to: p.slot as number,
    msg: {
      type: "welcome",
      protocol: PROTOCOL_VERSION,
      id: p.id,
      nickname: p.nickname,
      hostNow: now,
      ...(s.round && held !== null ? { round: { roundId: s.round.roundId, held } } : {}),
    },
  };
}

function roundStartFor(s: HostState, round: RoundRun, id: string): HostMsg {
  const hosted = round.hosted as HostedRun;
  const own = s.players[id]?.levels;
  return {
    type: "roundStart",
    roundId: round.roundId,
    gameId: round.config.gameId,
    skills: round.config.skills,
    mode: round.config.mode,
    startAt: round.startAt,
    durationMs: round.config.durationMs,
    levels: round.levels,
    playerLevels: own ? { [id]: own } : {},
    tables: hosted.tables.map((t) => ({ id: t.id, seats: t.seats })),
    ...(hosted.teams ? { teams: hosted.teams.map((t) => ({ id: t.id, seats: t.members })) } : {}),
    ...(round.config.settings ? { settings: round.config.settings } : {}),
  };
}

/** A logged answer as a replay takes it: the value, the time it was scored in and the time it was rated in. */
const logged = (a: LoggedAnswer): ReplayedAnswer => ({
  v: a.value,
  s: a.elapsedMs,
  r: a.ratedMs ?? a.elapsedMs,
});

/** Room for one kid's answers in a frame the relay still takes; a longer log would get the host dropped. */
const MAX_REPLAY_CHARS = 20_000;

/** A kid back in a round they run themselves gets it again, with every answer the host holds, to carry on from. */
function rejoinOwn(s: HostState, round: RoundRun, p: HostPlayer): Step {
  const done = (round.log[p.id] ?? []).map(logged);
  if (JSON.stringify(done).length > MAX_REPLAY_CHARS) return same(s);
  const msg = {
    ...round.config,
    type: "roundStart",
    roundId: round.roundId,
    seed: round.seed,
    startAt: round.startAt,
    levels: round.levels,
    playerLevels: { [p.id]: p.levels },
    done,
  } as HostMsg;
  // Marked dirty so the next board carries this kid's rank to their fresh page.
  return {
    state: { ...s, round: { ...round, dirty: true } },
    effects: [{ type: "send", to: p.slot as number, msg }],
  };
}

/** A kid back in a hosted round gets the round's description and their table's current view again. */
function rejoin(s: HostState, ctx: HostContext, p: HostPlayer, now: number): Step {
  const round = s.round;
  if (!round || p.slot === null || !round.participants.includes(p.id)) return same(s);
  if (!round.hosted) return rejoinOwn(s, round, p);
  // A hold that ran out while the kid was away is settled before they return, not renewed by it.
  const late = s.phase === "round" ? hostedTimers(ctx, s, round, now) : null;
  const settled = late?.state.round ?? round;
  const back = noteBack(ctx, settled, p.id, now);
  const state = { ...(late?.state ?? s), round: back };
  const table = tableOf(back, p.id);
  const effects: HostEffect[] = [
    ...(late?.effects ?? []),
    { type: "send", to: p.slot, msg: roundStartFor(state, back, p.id) },
  ];
  if (table && s.phase !== "results") {
    effects.push(...viewEffects(ctx, state, back, table, p.id));
    // Boards go out only after a move changes them, so an idle table may send none; the returning kid is sent one
    // directly rather than waiting for another move to show their score and rank.
    effects.push({ type: "send", to: p.slot, msg: hostedBoard(state, ctx, back) });
  }
  return { state, effects };
}

/** A child arriving while a knockout round runs races in it, with no cup bit, so no place can be theirs. */
function seatLate(s: HostState, ctx: HostContext, id: string, now: number): HostState {
  const { round } = s;
  const p = s.players[id] as HostPlayer;
  const hosted = round?.hosted;
  if (
    !round?.config.cup ||
    !hosted ||
    round.participants.includes(id) ||
    round.out?.includes(id) ||
    now >= round.endsAt
  )
    return s;
  const seatLevels = { ...hosted.seatLevels, [id]: p.levels };
  const tid = TABLE_IDS(hosted.tables.length);
  const table = {
    id: tid,
    seats: [id],
    state: initTable(
      ctx,
      round.config,
      round.seed,
      round.levels,
      seatLevels,
      driverOf(ctx, round.config.gameId),
      tid,
      [id],
      undefined,
      hosted.version,
    ),
    rev: 0,
    deadlines: {},
    shownAt: { [id]: Math.max(now, round.startAt) },
    log: [],
    done: false,
    finishMs: null,
  };
  return {
    ...s,
    round: {
      ...round,
      participants: [...round.participants, id],
      dirty: true,
      hosted: { ...hosted, seatLevels, tables: [...hosted.tables, table] },
    },
  };
}

function admit(s: HostState, ctx: HostContext, id: string, now: number): Step {
  const p = s.players[id];
  if (!p || p.admitted) return same(s);
  if (admittedPlayers(s).length >= MAX_PLAYERS) {
    return {
      state: s,
      effects:
        p.slot === null
          ? []
          : [{ type: "send", to: p.slot, msg: { type: "denied", reason: "full" } }],
    };
  }
  const opened = withPlayer(s, { ...p, admitted: true });
  const next = p.slot === null ? opened : seatLate(opened, ctx, id, now);
  const effects: HostEffect[] = [];
  if (p.slot !== null) effects.push(welcome(next, p, now));
  effects.push({ type: "send", to: "all", msg: currentLobby(next) }, { type: "persist" });
  const seated = rejoin(next, ctx, next.players[id] as HostPlayer, now);
  return { state: seated.state, effects: [...effects, ...seated.effects] };
}

function knock(s: HostState, ctx: HostContext, slot: number, hello: HelloMsg, now: number): Step {
  if (s.phase === "closed") return same(s);
  const deny = (reason: "protocol" | "name" | "locked" | "full"): Step => ({
    state: s,
    effects: [{ type: "send", to: slot, msg: { type: "denied", reason } }],
  });
  if (hello.protocol !== PROTOCOL_VERSION) return deny("protocol");
  const occupant = findBySlot(s, slot);
  if (occupant && occupant.token !== hello.token) {
    if (occupant.admitted) s = withPlayer(s, { ...occupant, slot: null });
    else {
      const { [occupant.id]: _gone, ...players } = s.players;
      s = { ...s, players };
    }
  }
  const known = findByToken(s, hello.token);
  if (known) {
    // Same kid back after a reload or a dropped connection: they keep their seat, name and points.
    const back = { ...known, slot };
    const here = withPlayer(s, back);
    // A child who was away at the start and takes no place is seated on coming back, too.
    const next = back.admitted ? seatLate(here, ctx, back.id, now) : here;
    // A seat that moves to a second tab would leave the first one waiting for ever.
    const moved: HostEffect[] =
      known.slot === null || known.slot === slot
        ? []
        : [{ type: "send", to: known.slot, msg: { type: "denied", reason: "tab" } }];
    if (!back.admitted) return { state: next, effects: [...moved, knockReply(s, slot)] };
    const effects: HostEffect[] = [
      ...moved,
      welcome(next, back, now),
      { type: "send", to: "all", msg: currentLobby(next) },
    ];
    // A kid whose link or page dropped as the round ended has not had the results.
    const last = s.phase === "results" ? s.lastResults : null;
    if (last?.results.some((r) => r.id === back.id)) {
      effects.push({ type: "send", to: slot, msg: forKid(last, back.id) });
    }
    const resumed = rejoin(next, ctx, back, now);
    // A seat made here is saved at once: seated again in another order after a reload, a child's page would wait for
    // a table that no longer is theirs.
    if (next !== here) effects.push({ type: "persist" });
    return { state: resumed.state, effects: [...effects, ...resumed.effects] };
  }
  if (!isGeneratedName(hello.nickname)) return deny("name");
  if (s.locked) return deny("locked");
  if (Object.keys(s.players).length >= MAX_PLAYERS) return deny("full");
  const taken = new Set(Object.values(s.players).map((p) => p.nickname));
  const id = `p${s.nextPlayer}`;
  const player: HostPlayer = {
    id,
    token: hello.token,
    nickname: uniqueName(hello.nickname, taken),
    avatar: isAvatar(hello.avatar) ? hello.avatar : "🦊",
    slot,
    admitted: false,
    levels: sanitizeLevels(ctx.catalog, hello.levels),
    total: 0,
    previousScore: null,
    rttMs: 0,
    lastReactAt: 0,
  };
  const next = withPlayer({ ...s, nextPlayer: s.nextPlayer + 1 }, player);
  const step: Step = s.autoAdmit
    ? admit(next, ctx, id, now)
    : {
        state: next,
        effects: [knockReply(next, slot)],
      };
  return { state: step.state, effects: [...step.effects, { type: "persist" }] };
}

function startHosted(
  s: HostState,
  ctx: HostContext,
  config: RoundConfig,
  seed: string,
  now: number,
  countdownMs: number,
  participants: HostPlayer[],
): Step {
  if (!config.skills.every((id) => ctx.catalog.byId.has(id)))
    throw new RangeError("Unknown round skill");
  const settings = validSettings(config.settings);
  if (!settings) throw new RangeError("Invalid round settings");
  const driver = driverOf(ctx, config.gameId);
  if (
    settings.source !== undefined &&
    settings.source !== "generated" &&
    settings.source !== "printed"
  )
    throw new RangeError("Unknown question source");
  if (settings.source === "printed") {
    if (driver.packs && !driver.packs.includes(String(settings.pack)))
      throw new RangeError("Unknown printed pack");
    if (!ctx.decks?.[config.gameId as HostedGameId])
      throw new RangeError("The printed deck is not loaded");
  }
  if (
    settings.mission !== undefined &&
    (typeof settings.mission !== "number" ||
      !Number.isInteger(settings.mission) ||
      settings.mission < 1 ||
      settings.mission > 10)
  )
    throw new RangeError("Unknown mission");
  const levels: Levels = {
    ...medianLevels(
      ctx.catalog,
      config.skills,
      participants.map((p) => p.levels),
    ),
    ...sanitizeLevels(ctx.catalog, config.levels ?? {}),
  };
  // A table game needs at least two kids; with fewer the host does not start rather than seat a kid alone.
  if (settings.play !== undefined && settings.play !== "tables" && settings.play !== "teams")
    throw new RangeError("Unknown way to play");
  const grouped =
    settings.play === "teams"
      ? teamRound(ctx.catalog, { ...config, settings }, seed, participants, levels, driver)
      : null;
  const seating =
    settings.play === "teams"
      ? (grouped?.seating ?? null)
      : seatRound(ctx.catalog, config, seed, participants, levels, driver);
  if (!seating) return same(s);
  // Who is still in a knockout travels as one bit for each table, which every child's round start lists in order.
  const { cup } = config;
  if (cup)
    settings.cup = participants.reduce((n, p, i) => (cup.in.includes(p.id) ? n + 2 ** i : n), 0);
  const run = { ...config, settings };
  const hosted = buildHosted(ctx, run, seed, levels, s.players, driver, seating, grouped?.groups);
  const startAt = now + countdownMs;
  const roundId = s.nextRound;
  const round: RoundRun = {
    roundId,
    config: run,
    levels,
    seed,
    startAt,
    endsAt: startAt + config.durationMs + (config.gameId === "zoo" ? 0 : END_GRACE_MS),
    participants: participants.map((p) => p.id),
    games: {},
    log: {},
    lastAnswerAt: {},
    finishedAt: {},
    dirty: true,
    lastBoardAt: null,
    hosted,
  };
  // Dealt on the Go just counted to, once: each child holds their first view through the count-in.
  const opened = openTables(ctx, { ...s, round }, round, startAt);
  const draft = { ...s, round: opened.round };
  const message = parseHostMsg({
    ...roundStartFor(draft, opened.round, participants[0]?.id as string),
    playerLevels: Object.fromEntries(participants.map((p) => [p.id, p.levels])),
  });
  if (!message || message.type !== "roundStart")
    throw new RangeError("Invalid round configuration");
  return {
    state: { ...draft, phase: "countdown", nextRound: roundId + 1, lastResults: null },
    effects: [{ type: "send", to: "all", msg: message }, ...opened.effects, { type: "persist" }],
  };
}

function start(
  s: HostState,
  ctx: HostContext,
  asked: RoundConfig,
  seed: string,
  now: number,
  countdownMs: number,
  only?: readonly string[],
): Step {
  if (s.phase !== "lobby" && s.phase !== "results") return same(s);
  // A child still in a knockout keeps a place while away, and is shown their race on coming back. A connected one who
  // is still fetching is left out, like any child `only` does not name.
  const participants = admittedPlayers(s).filter((p) =>
    p.slot === null ? asked.cup?.in.includes(p.id) : (only?.includes(p.id) ?? true),
  );
  if (participants.length === 0) return same(s);
  const config = { ...asked, sums: 2 };
  if (isHosted(config.gameId)) {
    const step = startHosted(s, ctx, config, seed, now, countdownMs, participants);
    const { round } = step.state;
    if (!only || !config.cup || !round) return step;
    const out = admittedPlayers(s).flatMap((p) =>
      p.slot === null || only.includes(p.id) ? [] : [p.id],
    );
    return { ...step, state: { ...step.state, round: { ...round, out } } };
  }
  if (!config.skills.every((id) => ctx.catalog.byId.has(id)))
    throw new RangeError("Unknown round skill");
  const levels: Levels = {
    ...medianLevels(
      ctx.catalog,
      config.skills,
      participants.map((p) => p.levels),
    ),
    ...sanitizeLevels(ctx.catalog, config.levels ?? {}),
  };
  const startAt = now + countdownMs;
  const roundId = s.nextRound;
  const message = parseHostMsg({
    type: "roundStart",
    roundId,
    gameId: config.gameId,
    skills: config.skills,
    mode: config.mode,
    seed,
    sums: config.sums,
    startAt,
    durationMs: config.durationMs,
    levels,
    playerLevels: Object.fromEntries(participants.map((p) => [p.id, p.levels])),
    ...(config.target === undefined ? {} : { target: config.target }),
    ...(config.lives === undefined ? {} : { lives: config.lives }),
  });
  if (!message || message.type !== "roundStart")
    throw new RangeError("Invalid round configuration");
  const games: Record<string, GameState> = {};
  for (const p of participants)
    games[p.id] = initGame(ctx.catalog, config, seed, p.id, levels, p.levels);
  const round: RoundRun = {
    roundId,
    config,
    levels,
    seed,
    startAt,
    endsAt: startAt + config.durationMs + END_GRACE_MS,
    participants: participants.map((p) => p.id),
    games,
    log: Object.fromEntries(participants.map((p) => [p.id, []])),
    lastAnswerAt: {},
    finishedAt: {},
    dirty: true,
    lastBoardAt: null,
    hosted: null,
  };
  return {
    state: { ...s, phase: "countdown", nextRound: roundId + 1, round, lastResults: null },
    effects: [
      {
        type: "send",
        to: "all",
        msg: message,
      },
      { type: "persist" },
    ],
  };
}

/**
 * A kid's reported time is believed only inside a window the host can verify: at least 300 ms, and no more
 * than the time since the host last heard from that kid (or the round began) plus their round-trip time.
 */
export function clampElapsed(reported: number, sinceLastMs: number, rttMs: number): number {
  const upper = Math.max(MIN_ELAPSED_MS, sinceLastMs + Math.min(rttMs, MAX_RTT_CREDIT_MS));
  return Math.round(Math.min(Math.max(reported, MIN_ELAPSED_MS), upper));
}

function applyAnswer(
  s: HostState,
  round: RoundRun,
  playerId: string,
  a: LoggedAnswer,
  arrivedAt: number,
  replay = false,
): RoundRun | null {
  const game = legacyGame(round.config.gameId);
  const state = round.games[playerId];
  if (!state || state.index !== a.index) return null;
  const step = game.next(state);
  if (step.done) return null;
  const since = arrivedAt - (round.lastAnswerAt[playerId] ?? round.startAt);
  const elapsed = replay
    ? Math.max(MIN_ELAPSED_MS, a.elapsedMs)
    : clampElapsed(a.elapsedMs, since, s.players[playerId]?.rttMs ?? 0);
  // Scoring uses the clamped time, but the kid rated its own answer with the time it reported, and the next
  // own-level question depends on that rating; the host follows the kid's rating so both build the same question.
  const ratedMs = Math.max(MIN_ELAPSED_MS, a.elapsedMs);
  const out = gradeAnswer(game, state, step.question, a.value, elapsed, ratedMs);
  if (!out.outcome) return null;
  const reachedTarget =
    round.config.gameId === "race" &&
    round.finishedAt[playerId] === undefined &&
    game.result(out.state).finished;
  return {
    ...round,
    finishedAt: reachedTarget
      ? { ...round.finishedAt, [playerId]: Math.max(arrivedAt, round.startAt + out.state.clockMs) }
      : round.finishedAt,
    games: { ...round.games, [playerId]: out.state },
    log: {
      ...round.log,
      [playerId]: [...(round.log[playerId] ?? []), { ...a, elapsedMs: elapsed, ratedMs }],
    },
    lastAnswerAt: { ...round.lastAnswerAt, [playerId]: arrivedAt },
    dirty: true,
  };
}

function hostedStandings(ctx: HostContext, s: HostState, round: RoundRun) {
  const driver = driverOf(ctx, round.config.gameId);
  const hosted = round.hosted as HostedRun;
  const items = hosted.tables.flatMap((t) =>
    t.seats
      .filter((id) => hosted.teams || (s.players[id] && round.participants.includes(id)))
      .map((id) => {
        const r = driver.result(t.state, id, { finishMs: t.finishMs ?? null });
        return { id, score: r.score, tiebreak: r.tiebreak, unit: r.unit, tableId: t.id, result: r };
      }),
  );
  const byId = new Map(items.map((i) => [i.id, i.result]));
  const ranked = rankHosted(items).map((r) => ({
    ...r,
    result: byId.get(r.id) as SeatResult,
    team: undefined as string | undefined,
  }));
  if (!hosted.teams) return ranked;
  // Every member stands where their team stands and takes its score; the answers they gave are their own.
  return ranked.flatMap((r) => {
    const team = (hosted.teams ?? []).find((t) => t.id === r.id);
    return (team?.members ?? [])
      .filter((id) => s.players[id] && round.participants.includes(id))
      .map((id) => ({
        ...r,
        id,
        team: r.id,
        result: {
          ...r.result,
          right: team?.stats[id]?.right ?? 0,
          wrong: team?.stats[id]?.wrong ?? 0,
          learner: null,
        },
      }));
  });
}

function zooStars(ctx: HostContext, round: RoundRun) {
  const tables = (round.hosted as HostedRun).tables;
  const driver = driverOf(ctx, "zoo");
  return {
    total:
      Number(round.config.settings?.starBase ?? 0) +
      tables.reduce(
        (n, table) => n + Number(driver.view(table.state, table.seats[0] ?? "").stars ?? 0),
        0,
      ),
    seats: Math.max(Number(round.config.settings?.starSeats ?? 0), tables.length),
  };
}

/**
 * Best first. Every advance in a knockout has a time of its own, so only racers still at the start are level there; the
 * round's seed draws one order for them, which decides who goes through and leaves their shared rank alone.
 */
function orderHostedRows(
  rows: { id: string; nickname: string; rank: number }[],
  round: RoundRun,
): void {
  const cup = round.config.gameId === "zoo" && round.config.cup;
  const drawn = cup ? rngFromString(`${round.seed}|cup-zero`).shuffle([...cup.in].sort()) : [];
  const place = (id: string) => drawn.indexOf(id) + 1 || drawn.length + 1;
  rows.sort(
    (a, b) => a.rank - b.rank || place(a.id) - place(b.id) || a.nickname.localeCompare(b.nickname),
  );
}

type BoardMsg = Extract<HostMsg, { type: "board" }>;

function hostedBoard(s: HostState, ctx: HostContext, round: RoundRun): BoardMsg {
  const rows = hostedStandings(ctx, s, round).map((r) => {
    const p = s.players[r.id] as HostPlayer;
    return {
      id: r.id,
      nickname: p.nickname,
      avatar: p.avatar,
      rank: r.rank,
      score: r.score,
      streak: 0,
      unit: r.unit,
      tiebreak: r.tiebreak,
    };
  });
  orderHostedRows(rows, round);
  if (round.config.gameId === "zoo" && (round.hosted?.version ?? 0) >= 8) {
    const { total, seats } = zooStars(ctx, round);
    // Zoo has no leaderboard streak; its first two rows carry the class total and seat count, including departed seats.
    if (rows[0]) rows[0].streak = total;
    if (rows[1]) rows[1].streak = seats;
  }
  return { type: "board", roundId: round.roundId, rows };
}

function boardMsg(s: HostState, round: RoundRun): BoardMsg {
  const rows = buildBoard(
    round.participants.map((id) => {
      const p = s.players[id] as HostPlayer;
      const g = round.games[id] as GameState;
      return {
        id,
        nickname: p.nickname,
        avatar: p.avatar,
        score: g.score,
        streak: g.streak,
        unit: "points" as const,
        tiebreak: null,
      };
    }),
  );
  // The live board and the results are one leaderboard, so a Race shows its finishers in finishing order too.
  const ranks = new Map(
    rankResults(
      round,
      rows.map((r) => ({ id: r.id, result: { score: r.score } })),
    ).map((r) => [r.id, r.rank]),
  );
  const ranked = rows
    .map((r) => ({ ...r, rank: ranks.get(r.id) as number }))
    .sort((a, b) => a.rank - b.rank);
  return { type: "board", roundId: round.roundId, rows: ranked };
}

/** What the next board message would carry: the host's own big screen reads the same ranks the kids do. */
export function currentBoard(s: HostState, ctx: HostContext): BoardRow[] {
  const round = s.round;
  if (!round) return [];
  // A table round keeps its scores in the tables, which a resumed host rebuilds before this is read.
  return (round.hosted ? hostedBoard(s, ctx, round) : boardMsg(s, round)).rows;
}

/** The awards a round would hand out if it ended now, from the same figures the final results use. */
export function currentAwards(s: HostState): Extract<HostMsg, { type: "roundEnd" }>["awards"] {
  const round = s.round;
  // A table round has no per-kid award figures at any point: its awards are null in the results too.
  const stats: PlayerRoundStats[] = (round?.hosted ? [] : (round?.participants ?? [])).map((id) => {
    const r = minigames[(round as RoundRun).config.gameId as LegacyGameId].result(
      (round as RoundRun).games[id] as GameState,
    );
    return {
      playerId: id,
      score: r.score,
      bestStreak: r.bestStreak,
      fastestRightMs: r.fastestRightMs,
      previousScore: (s.players[id] as HostPlayer).previousScore,
    };
  });
  return roundAwards(stats);
}

/** Race to N is won by whoever reaches the target first; everyone else is ranked by points beneath them. */
function rankResults(
  round: RoundRun,
  results: readonly { id: string; result: { score: number } }[],
): { id: string; rank: number }[] {
  const at = round.finishedAt;
  const winners = results
    .filter((r) => at[r.id] !== undefined)
    .sort((a, b) => (at[a.id] as number) - (at[b.id] as number) || b.result.score - a.result.score)
    .map((r, i) => ({ id: r.id, rank: i + 1 }));
  const rest = rankScores(
    results.filter((r) => at[r.id] === undefined).map((r) => ({ id: r.id, score: r.result.score })),
  ).map((r) => ({ id: r.id, rank: r.rank + winners.length }));
  return [...winners, ...rest];
}

function finish(s: HostState, ctx: HostContext, round: RoundRun): Step {
  const game = legacyGame(round.config.gameId);
  const results = round.participants.map((id) => ({
    id,
    result: game.result(round.games[id] as GameState),
    player: s.players[id] as HostPlayer,
  }));
  const stats: PlayerRoundStats[] = results.map((r) => ({
    playerId: r.id,
    score: r.result.score,
    bestStreak: r.result.bestStreak,
    fastestRightMs: r.result.fastestRightMs,
    previousScore: r.player.previousScore,
  }));
  const players = { ...s.players };
  const levelsById: Record<string, Levels> = {};
  for (const r of results) {
    const updated: Learner = r.result.learner;
    const levels = levelsFromLearner(ctx.catalog, updated, round.config.skills, r.player.levels);
    levelsById[r.id] = levels;
    players[r.id] = {
      ...r.player,
      levels,
      total: r.player.total + r.result.score,
      previousScore: r.result.score,
    };
  }
  const ranked = rankResults(round, results);
  const rankOf = new Map(ranked.map((r) => [r.id, r.rank]));
  if (s.standings === "placement")
    for (const r of results) {
      const p = players[r.id] as HostPlayer;
      players[r.id] = {
        ...p,
        total:
          p.total - r.result.score + placementPoints(rankOf.get(r.id) as number, results.length),
      };
    }
  const rows: ResultRow[] = results
    .map((r) => ({
      id: r.id,
      nickname: r.player.nickname,
      avatar: r.player.avatar,
      rank: rankOf.get(r.id) as number,
      score: r.result.score,
      total: (players[r.id] as HostPlayer).total,
      right: r.result.right,
      wrong: r.result.wrong,
      bestStreak: r.result.bestStreak,
      fastestRightMs: r.result.fastestRightMs,
      levels: levelsById[r.id] as Levels,
      unit: "points" as const,
      tiebreak: null,
      placement: placementPoints(rankOf.get(r.id) as number, results.length),
    }))
    .sort((a, b) => a.rank - b.rank || a.nickname.localeCompare(b.nickname));
  const msg = {
    type: "roundEnd" as const,
    roundId: round.roundId,
    gameId: round.config.gameId,
    results: rows,
    awards: roundAwards(stats),
  };
  return {
    state: {
      ...s,
      phase: "results",
      players,
      round: null,
      lastResults: msg,
      lastGameId: round.config.gameId,
    },
    effects: [{ type: "send", to: "all", msg }, { type: "persist" }],
  };
}

function tickHosted(s: HostState, ctx: HostContext, round: RoundRun, now: number): Step {
  const passed = hostedTimers(ctx, s, round, now);
  const state = passed?.state ?? s;
  const live = state.round as RoundRun;
  const effects = passed?.effects ?? [];
  const hosted = live.hosted as HostedRun;
  if (hosted.tables.every((t) => t.done) || now >= live.endsAt) {
    const done = finishHosted(state, ctx, live);
    return { state: done.state, effects: [...effects, ...done.effects] };
  }
  if (boardDue(live.lastBoardAt, now, live.dirty)) {
    const next = { ...live, dirty: false, lastBoardAt: now };
    return {
      state: { ...state, round: next },
      effects: [
        ...effects,
        { type: "send", to: "all", msg: hostedBoard(state, ctx, live) },
        { type: "persist" },
      ],
    };
  }
  return { state, effects };
}

/** A move that closes the round ends it at once: left to the next tick, later moves would still take a place. */
function settle(step: Step, ctx: HostContext): Step {
  const round = step.state.round as RoundRun;
  const { tables } = round.hosted as HostedRun;
  if (!driverOf(ctx, round.config.gameId).closed?.(tables)) return step;
  const done = finishHosted(step.state, ctx, round);
  return { state: done.state, effects: [...step.effects, ...done.effects] };
}

function finishHosted(s: HostState, ctx: HostContext, round: RoundRun): Step {
  const standings = hostedStandings(ctx, s, round);
  const hosted = round.hosted as HostedRun;
  const players = { ...s.players };
  const rows: ResultRow[] = [];
  for (const r of standings) {
    const p = s.players[r.id] as HostPlayer;
    const placement = placementPoints(r.rank, hosted.teams?.length ?? standings.length);
    const driver = driverOf(ctx, round.config.gameId);
    const levels = r.result.learner
      ? levelsFromLearner(
          ctx.catalog,
          r.result.learner,
          driver.rated ? [...driver.rated] : round.config.skills,
          p.levels,
        )
      : p.levels;
    const total = p.total + (s.standings === "placement" ? placement : r.score);
    // previousScore stays: a hosted score is in the game's own unit, which a points-based improvement award cannot compare.
    players[r.id] = { ...p, levels, total };
    rows.push({
      id: r.id,
      nickname: p.nickname,
      avatar: p.avatar,
      rank: r.rank,
      score: r.score,
      total,
      right: r.result.right,
      ...(round.config.gameId === "zoo" ? {} : { wrong: r.result.wrong }),
      ...(r.team ? { team: r.team } : {}),
      bestStreak: 0,
      fastestRightMs: null,
      levels,
      unit: r.unit,
      tiebreak: r.tiebreak,
      tableId: r.tableId,
      tableRank: r.tableRank,
      placement,
    });
  }
  orderHostedRows(rows, round);
  if (round.config.gameId === "zoo" && (hosted.version ?? 0) >= 8) {
    const { total, seats } = zooStars(ctx, round);
    // Zoo has no streak or fastest-answer award; one result keeps both figures even if everyone else leaves.
    if (rows[0]) {
      rows[0].bestStreak = total;
      rows[0].fastestRightMs = seats;
    }
  }
  const msg = {
    type: "roundEnd" as const,
    roundId: round.roundId,
    gameId: round.config.gameId,
    results: rows,
    awards: { bestStreak: null, fastestRight: null, mostImproved: null },
    seed: round.seed,
  };
  return {
    state: {
      ...s,
      phase: "results",
      players,
      round: null,
      lastResults: msg,
      lastGameId: round.config.gameId,
      lastConfig: round.config,
    },
    effects: [{ type: "send", to: "all", msg }, { type: "persist" }],
  };
}

export function hostReduce(s: HostState, e: HostEvent, ctx: HostContext): Step {
  const step = reduce(s, e, ctx);
  // Kids still knocking hold no room key, so the round starting or ending is told to each of them alone.
  if (!s.round !== !step.state.round) {
    const waiting = Object.values(step.state.players).filter((p) => !p.admitted && p.slot !== null);
    step.effects.push(...waiting.map((p) => knockReply(step.state, p.slot as number)));
  }
  return step;
}

function reduce(s: HostState, e: HostEvent, ctx: HostContext): Step {
  if (s.phase === "closed") return same(s);
  switch (e.type) {
    case "knock":
      return knock(s, ctx, e.slot, e.hello, e.now);
    case "admit":
      return admit(s, ctx, e.id, e.now);
    case "admitAll": {
      let step: Step = same(s);
      for (const p of Object.values(s.players)) {
        const next = admit(step.state, ctx, p.id, e.now);
        step = { state: next.state, effects: [...step.effects, ...next.effects] };
      }
      return step;
    }
    case "decline": {
      const p = s.players[e.id];
      if (!p) return same(s);
      const { [e.id]: _gone, ...rest } = s.players;
      let round = s.round;
      if (round) {
        const { [e.id]: _game, ...games } = round.games;
        const { [e.id]: _log, ...log } = round.log;
        const { [e.id]: _last, ...lastAnswerAt } = round.lastAnswerAt;
        const { [e.id]: _fin, ...finishedAt } = round.finishedAt;
        round = {
          ...round,
          participants: round.participants.filter((id) => id !== e.id),
          games,
          log,
          lastAnswerAt,
          finishedAt,
          dirty: true,
        };
        // A table keeps the seat of a kid who was sent away; the host passes for it until the round ends.
        if (round.hosted) round = noteAway(round, e.id, e.now);
      }
      const next = { ...s, players: rest, round };
      const effects: HostEffect[] = [];
      if (p.slot !== null)
        effects.push({ type: "send", to: p.slot, msg: { type: "denied", reason: "declined" } });
      if (p.admitted) effects.push({ type: "send", to: "all", msg: currentLobby(next) });
      effects.push({ type: "persist" });
      return { state: next, effects };
    }
    case "setLocked": {
      const next = { ...s, locked: e.locked };
      return {
        state: next,
        effects: [{ type: "send", to: "all", msg: currentLobby(next) }, { type: "persist" }],
      };
    }
    case "setAutoAdmit":
      return { state: { ...s, autoAdmit: e.on }, effects: [{ type: "persist" }] };
    case "start":
      return start(s, ctx, e.config, e.seed, e.now, e.countdownMs ?? COUNTDOWN_MS, e.only);
    case "setStandings":
      return { state: { ...s, standings: e.standings }, effects: [{ type: "persist" }] };
    case "action": {
      const round = s.round;
      const p = findBySlot(s, e.slot);
      if (!round?.hosted || !p || e.msg.roundId !== round.roundId) return same(s);
      if (e.now >= round.endsAt || !round.participants.includes(p.id)) return same(s);
      if (s.phase === "round") return settle(hostedAction(ctx, s, round, p, e.msg, e.now), ctx);
      if (s.phase !== "countdown") return same(s);
      // A kid's clock may run ahead of the host's: their move counts as made at Go, and the host's tick still opens the
      // round. One too early for that is only acknowledged, or their page would wait for ever on it.
      if (e.now >= round.startAt - START_SLACK_MS)
        return settle(hostedAction(ctx, s, round, p, e.msg, Math.max(e.now, round.startAt)), ctx);
      const seqs = { ...round.hosted.seqs, [p.id]: e.msg.seq };
      const seen = { ...round, hosted: { ...round.hosted, seqs } };
      const table = tableOf(seen, p.id);
      return {
        state: { ...s, round: seen },
        effects: table ? viewEffects(ctx, s, seen, table, p.id) : [],
      };
    }
    case "hostAction": {
      const round = s.round;
      if (
        s.phase !== "round" ||
        !round?.hosted ||
        !(round.participants.includes(e.id) || round.hosted.teams?.some((t) => t.id === e.id)) ||
        e.now >= round.endsAt
      )
        return same(s);
      return hostedHostAction(ctx, s, round, e.id, e.now);
    }
    case "answer": {
      const round = s.round;
      const p = findBySlot(s, e.slot);
      // The kid's clock and the host's tick may disagree by a few hundred milliseconds about when the round began,
      // and dropping the first answer would leave that kid's whole round out of step with the host.
      const begun =
        s.phase === "round" ||
        (s.phase === "countdown" && round !== null && e.now >= round.startAt - START_SLACK_MS);
      if (!begun || !round || !p || e.msg.roundId !== round.roundId) return same(s);
      if (e.now >= round.endsAt) return same(s);
      const game = round.games[p.id];
      // One refused answer would otherwise leave every later one with the wrong index for the rest of the round.
      // A welcome says how many answers are held, and the kid sends the rest again. A replay asks for none, so one
      // resend can never call for another.
      if (game && e.msg.index > game.index && !e.msg.replay)
        return { state: s, effects: [welcome(s, p, e.now)] };
      const live = s.phase === "round" ? s : { ...s, phase: "round" as const };
      const next = applyAnswer(
        live,
        round,
        p.id,
        { index: e.msg.index, value: e.msg.value as AnswerValue, elapsedMs: e.msg.elapsedMs },
        e.now,
        e.msg.replay === true,
      );
      return next ? { state: { ...live, round: next }, effects: [{ type: "persist" }] } : same(s);
    }
    case "react": {
      const p = findBySlot(s, e.slot);
      if (!p?.admitted || e.now - p.lastReactAt < 1000) return same(s);
      return {
        state: withPlayer(s, { ...p, lastReactAt: e.now }),
        effects: [{ type: "reaction", id: p.id, kind: e.kind }],
      };
    }
    case "ping": {
      const p = findBySlot(s, e.slot);
      const next = p && e.rttMs !== undefined ? withPlayer(s, { ...p, rttMs: e.rttMs }) : s;
      return {
        state: next,
        effects: [{ type: "send", to: e.slot, msg: { type: "pong", id: e.id, hostNow: e.now } }],
      };
    }
    case "peer": {
      if (e.up || e.slot === HOST_SLOT) return same(s);
      const p = findBySlot(s, e.slot);
      if (!p) return same(s);
      if (!p.admitted) {
        const { [p.id]: _gone, ...players } = s.players;
        return { state: { ...s, players }, effects: [{ type: "persist" }] };
      }
      const dropped = withPlayer(s, { ...p, slot: null });
      const next =
        dropped.round?.hosted && s.phase !== "results"
          ? { ...dropped, round: noteAway(dropped.round, p.id, e.now) }
          : dropped;
      return {
        state: next,
        effects: [{ type: "send", to: "all", msg: currentLobby(next) }, { type: "persist" }],
      };
    }
    case "tick": {
      const round = s.round;
      if (!round) return same(s);
      if (s.phase === "countdown" && e.now >= round.startAt) {
        if (round.hosted) return same({ ...s, phase: "round" });
        return reduce({ ...s, phase: "round" }, e, ctx);
      }
      if (s.phase !== "round") return same(s);
      if (round.hosted) return tickHosted(s, ctx, round, e.now);
      const allDone = round.participants.every(
        (id) => legacyGame(round.config.gameId).next(round.games[id] as GameState).done,
      );
      if (allDone || e.now >= round.endsAt) return finish(s, ctx, round);
      if (boardDue(round.lastBoardAt, e.now, round.dirty)) {
        const next = { ...round, dirty: false, lastBoardAt: e.now };
        return {
          state: { ...s, round: next },
          effects: [{ type: "send", to: "all", msg: boardMsg(s, round) }, { type: "persist" }],
        };
      }
      return same(s);
    }
    case "stop":
      if (s.phase !== "round" || !s.round) return same(s);
      return s.round.hosted ? finishHosted(s, ctx, s.round) : finish(s, ctx, s.round);
    case "toLobby":
      if (s.phase !== "results") return same(s);
      return {
        state: { ...s, phase: "lobby" },
        effects: [
          { type: "send", to: "all", msg: { ...currentLobby(s), restart: true } },
          { type: "persist" },
        ],
      };
    case "close":
      return {
        state: { ...s, phase: "closed", players: {}, round: null, lastResults: null },
        effects: [
          { type: "send", to: "all", msg: { type: "closed", reason: e.reason } },
          { type: "endRoom" },
        ],
      };
  }
}

export { BOARD_INTERVAL_MS, MIN_ELAPSED_MS };

/** The parts of a round that cannot be rebuilt from other parts. Games are replayed from the answer log. */
export interface HostSnapshot {
  state: Omit<HostState, "round" | "players"> & {
    players: Record<string, HostPlayer>;
    round:
      | (Omit<RoundRun, "games" | "hosted"> & {
          hosted: (Omit<HostedRun, "tables"> & { tables: Omit<TableRun, "state">[] }) | null;
        })
      | null;
  };
}

export function snapshotHost(s: HostState): HostSnapshot {
  const players = Object.fromEntries(
    Object.entries(s.players).map(([id, p]) => [id, { ...p, slot: null }]),
  );
  const round = s.round
    ? (({ games: _g, hosted, ...rest }) => ({
        ...rest,
        hosted: hosted && {
          ...hosted,
          tables: hosted.tables.map(({ state: _state, ...table }) => table),
        },
      }))(s.round)
    : null;
  return { state: { ...s, players, round } };
}

/** Rebuilds the referee after a reload: every kid is disconnected until they knock again with their token. */
export function restoreHost(snap: HostSnapshot, ctx: HostContext, now: number): HostState {
  const { round, ...saved } = snap.state;
  const rest = { ...saved, standings: saved.standings ?? "scores" };
  if (!round) return { ...rest, round: null };
  if (round.hosted) {
    // Tables are rebuilt from the seed and replayed move by move, so a reload cannot change a die or a draw.
    const driver = driverOf(ctx, round.config.gameId);
    const { hosted } = round;
    const tables = hosted.tables.map((t) => {
      let state = initTable(
        ctx,
        round.config,
        round.seed,
        round.levels,
        hosted.seatLevels,
        driver,
        t.id,
        t.seats,
        hosted.teams,
        // A snapshot from before games were versioned names none.
        hosted.version ?? (driver.version ? 1 : undefined),
      );
      for (const a of t.log) state = driver.act(state, a.seat, a.action, a.elapsedMs);
      return { ...t, state };
    });
    // Every kid is absent after a reload, so each seat's hold starts now; a kid back inside it keeps the seat.
    const away = { ...hosted.away };
    for (const id of round.participants) away[id] ??= now;
    return { ...rest, round: { ...round, games: {}, hosted: { ...hosted, tables, away } } };
  }
  const games: Record<string, GameState> = {};
  for (const id of round.participants) {
    const p = rest.players[id];
    if (!p) continue;
    games[id] = replay(
      initGame(ctx.catalog, round.config, round.seed, p.id, round.levels, p.levels),
      (round.log[id] ?? []).map(logged),
    );
  }
  return { ...rest, round: { ...round, games, hosted: null } };
}
