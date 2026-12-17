import {
  type AnswerValue,
  type Catalog,
  type GameState,
  type Learner,
  type LegacyGameId,
  type Minigame,
  minigames,
  type PlayerRoundStats,
  type Question,
  type RoomMode,
  rankScores,
  roundAwards,
} from "@getsmartr/core";
import { BOARD_INTERVAL_MS, boardDue, buildBoard } from "./leaderboard.ts";
import {
  type Levels,
  learnerFromLevels,
  levelsFromLearner,
  medianLevels,
  sanitizeLevels,
} from "./levels.ts";
import { isAvatar, isGeneratedName, uniqueName } from "./names.ts";
import {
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
} from "./protocol.ts";

/**
 * The host's browser is the room's referee. This reducer holds everything the referee knows and is pure:
 * events in (with the time they happened), new state and a list of effects out. The session code around it
 * seals and sends the effects and owns the clock.
 */

export const COUNTDOWN_MS = 3000;
/** After a round's nominal end, late answers are still welcome for this long. */
export const END_GRACE_MS = 2000;
/** How early an answer may arrive, by the host's clock, and still count. */
export const START_SLACK_MS = 500;
/** Longest round-trip time the host will give a kid credit for when judging how long an answer took. */
export const MAX_RTT_CREDIT_MS = 2000;

export interface RoundConfig {
  gameId: LegacyGameId;
  skills: string[];
  mode: RoomMode;
  durationMs: number;
  /** Same-questions mode: the levels everyone plays. Missing skills default to the room's median level. */
  levels?: Levels;
  target?: number;
  lives?: number;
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
  round: RoundRun | null;
  lastResults: Extract<HostMsg, { type: "roundEnd" }> | null;
}

export type HostEvent =
  | { type: "knock"; slot: number; hello: HelloMsg; now: number }
  | { type: "admit"; id: string; now: number }
  | { type: "decline"; id: string; now: number }
  | { type: "admitAll"; now: number }
  | { type: "setLocked"; locked: boolean }
  | { type: "setAutoAdmit"; on: boolean }
  | { type: "start"; config: RoundConfig; seed: string; now: number; countdownMs?: number }
  | { type: "answer"; slot: number; msg: AnswerMsg; now: number }
  | { type: "react"; slot: number; kind: Reaction; now: number }
  | { type: "ping"; slot: number; id: number; rttMs: number | undefined; now: number }
  | { type: "peer"; slot: number; up: boolean; now: number }
  | { type: "tick"; now: number }
  | { type: "toLobby"; now: number }
  | { type: "close"; reason: "host-ended" | "time-limit" };

export type HostEffect =
  | { type: "send"; to: number | "all"; msg: HostMsg }
  | { type: "reaction"; id: string; kind: Reaction }
  | { type: "persist" }
  | { type: "endRoom" };

export interface HostContext {
  catalog: Catalog;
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
    round: null,
    lastResults: null,
  };
}

const same = (state: HostState): Step => ({ state, effects: [] });

export const admittedPlayers = (s: HostState): HostPlayer[] =>
  Object.values(s.players).filter((p) => p.admitted);

export function currentLobby(s: HostState): Extract<HostMsg, { type: "lobby" }> {
  return {
    type: "lobby",
    players: admittedPlayers(s).map(({ id, nickname, avatar }) => ({ id, nickname, avatar })),
    locked: s.locked,
  };
}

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

function admit(s: HostState, id: string, now: number): Step {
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
  const next = withPlayer(s, { ...p, admitted: true });
  const effects: HostEffect[] = [];
  if (p.slot !== null) effects.push(welcome(next, p, now));
  effects.push({ type: "send", to: "all", msg: currentLobby(next) }, { type: "persist" });
  return { state: next, effects };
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
    const next = withPlayer(s, back);
    const effects: HostEffect[] = back.admitted
      ? [welcome(next, back, now), { type: "send", to: "all", msg: currentLobby(next) }]
      : [{ type: "send", to: slot, msg: { type: "lobby", players: [], locked: false } }];
    return { state: next, effects };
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
    ? admit(next, id, now)
    : {
        state: next,
        effects: [{ type: "send", to: slot, msg: { type: "lobby", players: [], locked: false } }],
      };
  return { state: step.state, effects: [...step.effects, { type: "persist" }] };
}

function initGame(
  ctx: HostContext,
  config: RoundConfig,
  seed: string,
  p: HostPlayer,
  levels: Levels,
): GameState {
  return minigames[config.gameId].init({
    gameId: config.gameId,
    catalog: ctx.catalog,
    seed,
    playerId: p.id,
    mode: config.mode,
    skillIds: config.skills,
    levels,
    learner: learnerFromLevels(ctx.catalog, p.levels),
    durationMs: config.durationMs,
    ...(config.target === undefined ? {} : { target: config.target }),
    ...(config.lives === undefined ? {} : { lives: config.lives }),
  });
}

function start(
  s: HostState,
  ctx: HostContext,
  config: RoundConfig,
  seed: string,
  now: number,
  countdownMs: number,
): Step {
  if (s.phase !== "lobby" && s.phase !== "results") return same(s);
  const participants = admittedPlayers(s).filter((p) => p.slot !== null);
  if (participants.length === 0) return same(s);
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
  for (const p of participants) games[p.id] = initGame(ctx, config, seed, p, levels);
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

function gradeAnswer(
  game: Minigame,
  state: GameState,
  question: Question,
  value: AnswerValue,
  scoredMs: number,
  ratedMs: number,
) {
  const out = game.answer(state, question, value, scoredMs);
  if (!out.outcome || ratedMs === scoredMs) return out;
  const rated = game.answer(state, question, value, ratedMs);
  return { ...out, state: { ...out.state, learner: rated.state.learner } };
}

function applyAnswer(
  s: HostState,
  round: RoundRun,
  playerId: string,
  a: LoggedAnswer,
  arrivedAt: number,
  replay = false,
): RoundRun | null {
  const game = minigames[round.config.gameId];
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

function boardMsg(s: HostState, round: RoundRun): HostMsg {
  const rows = buildBoard(
    round.participants.map((id) => {
      const p = s.players[id] as HostPlayer;
      const g = round.games[id] as GameState;
      return { id, nickname: p.nickname, avatar: p.avatar, score: g.score, streak: g.streak };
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
export function currentBoard(s: HostState): BoardRow[] {
  const msg = s.round ? boardMsg(s, s.round) : null;
  return msg?.type === "board" ? msg.rows : [];
}

/** The awards a round would hand out if it ended now, from the same figures the final results use. */
export function currentAwards(s: HostState): Extract<HostMsg, { type: "roundEnd" }>["awards"] {
  const round = s.round;
  const stats: PlayerRoundStats[] = (round?.participants ?? []).map((id) => {
    const r = minigames[(round as RoundRun).config.gameId].result(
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
  const game = minigames[round.config.gameId];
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
    }))
    .sort((a, b) => a.rank - b.rank || a.nickname.localeCompare(b.nickname));
  const msg = {
    type: "roundEnd" as const,
    roundId: round.roundId,
    results: rows,
    awards: roundAwards(stats),
  };
  return {
    state: { ...s, phase: "results", players, round: null, lastResults: msg },
    effects: [{ type: "send", to: "all", msg }, { type: "persist" }],
  };
}

export function hostReduce(s: HostState, e: HostEvent, ctx: HostContext): Step {
  if (s.phase === "closed") return same(s);
  switch (e.type) {
    case "knock":
      return knock(s, ctx, e.slot, e.hello, e.now);
    case "admit":
      return admit(s, e.id, e.now);
    case "admitAll": {
      let step: Step = same(s);
      for (const p of Object.values(s.players)) {
        const next = admit(step.state, p.id, e.now);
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
      return start(s, ctx, e.config, e.seed, e.now, e.countdownMs ?? COUNTDOWN_MS);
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
      const next = withPlayer(s, { ...p, slot: null });
      return {
        state: next,
        effects: [{ type: "send", to: "all", msg: currentLobby(next) }, { type: "persist" }],
      };
    }
    case "tick": {
      const round = s.round;
      if (!round) return same(s);
      if (s.phase === "countdown" && e.now >= round.startAt) {
        return hostReduce({ ...s, phase: "round" }, e, ctx);
      }
      if (s.phase !== "round") return same(s);
      const allDone = round.participants.every(
        (id) => minigames[round.config.gameId].next(round.games[id] as GameState).done,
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
    round: Omit<RoundRun, "games"> | null;
  };
}

export function snapshotHost(s: HostState): HostSnapshot {
  const players = Object.fromEntries(
    Object.entries(s.players).map(([id, p]) => [id, { ...p, slot: null }]),
  );
  const round = s.round ? (({ games: _g, ...rest }) => rest)(s.round) : null;
  return { state: { ...s, players, round } };
}

/** Rebuilds the referee after a reload: every kid is disconnected until they knock again with their token. */
export function restoreHost(snap: HostSnapshot, ctx: HostContext): HostState {
  const { round, ...rest } = snap.state;
  if (!round) return { ...rest, round: null };
  const games: Record<string, GameState> = {};
  const game = minigames[round.config.gameId];
  for (const id of round.participants) {
    const p = rest.players[id];
    if (!p) continue;
    let g = initGame(ctx, round.config, round.seed, p, round.levels);
    for (const a of round.log[id] ?? []) {
      const step = game.next(g);
      if (step.done) break;
      g = gradeAnswer(game, g, step.question, a.value, a.elapsedMs, a.ratedMs ?? a.elapsedMs).state;
    }
    games[id] = g;
  }
  return { ...rest, round: { ...round, games } };
}
