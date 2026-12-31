import type { AnswerValue, Catalog, GameState, Question } from "@getsmartr/core";
import { estimateClock, PING_EVERY_MS, PING_SAMPLES, type PingSample } from "./clock.ts";
import { isHosted } from "./games/index.ts";
import type { Levels } from "./levels.ts";
import {
  type ActionMsg,
  type AnswerMsg,
  type BoardRow,
  type HostMsg,
  type LobbyPlayer,
  MIN_ELAPSED_MS,
  type PlayerMsg,
  PROTOCOL_VERSION,
  type Reaction,
  type RoundEndMsg,
  type RoundStartMsg,
  type TableSeats,
  type TeamSeats,
} from "./protocol.ts";
import { initGame, legacyGame, type ReplayedAnswer, replay } from "./replay.ts";

/** A kid's side of a room, as a pure reducer like the host's. */

export type PlayerPhase =
  "connecting" | "knocking" | "waiting" | "lobby" | "playing" | "results" | "ended";

export interface Identity {
  nickname: string;
  avatar: string;
  /** Random value from this tab; it lets the same kid take their seat back after a reload. */
  token: string;
  levels: Levels;
}

export interface PlayerRound {
  start: RoundStartMsg;
  /** In this kid's own clock. */
  startsAtLocal: number;
  started: boolean;
  game: GameState | null;
  question: Question | null;
  shownAt: number;
  /** The kid may not answer before this moment after a wrong answer. */
  pausedUntil: number;
  board: BoardRow[];
  /** The last answer's outcome, for the screen to show. */
  lastRight: boolean | null;
  /** This round's answers in order, kept so a host that reloaded can be caught up. */
  sent: AnswerMsg[];
  /** Hosted games: this kid's seat and the latest view the host sent. The kid runs no game of their own. */
  hosted: HostedSeat | null;
}

export interface HostedSeat {
  tableId: string;
  /** The seats at this kid's table. */
  table: TableSeats | null;
  /** Team play: the team this kid plays for; its id is the seat the table holds. */
  team: TeamSeats | null;
  /** The newest view the host sent; older ones are ignored. */
  rev: number;
  /** The last of this kid's actions the host dealt with, as the newest view reported it. */
  ack: number;
  view: Record<string, unknown> | null;
  /** The number of this kid's last action; each new action is one higher. */
  seq: number;
  /** This kid's last action, kept in case the link drops under it. */
  move?: ActionMsg;
  /** Set when the host repeated the round to a returning kid: the next view is taken whatever its numbers, and drops any move still in flight but a Zoo Escape one the host never got. */
  resync?: boolean;
}

export interface PlayerState {
  phase: PlayerPhase;
  identity: Identity;
  id: string | null;
  nickname: string;
  lobby: LobbyPlayer[];
  locked: boolean;
  /** The host's last roster came while a round ran. */
  running: boolean;
  hostAway: boolean;
  /** The link dropped mid-round: the next welcome that names this round puts the kid back in it. */
  resuming: boolean;
  denied: string | null;
  endedReason: string | null;
  samples: PingSample[];
  pending: Record<number, number>;
  pingSeq: number;
  /** When the last ping left, by this kid's clock. */
  pingAt: number;
  offsetMs: number;
  rttMs: number | null;
  round: PlayerRound | null;
  results: RoundEndMsg | null;
  /** The last few reactions, newest last. */
  reactions: { id: string; kind: Reaction }[];
}

export type PlayerEvent =
  /** `away`: the relay has no teacher's page on the room. */
  | { type: "linkUp"; away?: boolean; now: number }
  | { type: "linkDown" }
  | { type: "host"; msg: HostMsg; now: number }
  | { type: "peer"; slot: number; up: boolean }
  /** `by` is how far the device's own clock was set forward (or back) since the last event. */
  | { type: "tick"; now: number; by?: number }
  | { type: "answer"; value: AnswerValue; now: number }
  | { type: "act"; action: Record<string, unknown>; now: number }
  | { type: "react"; kind: Reaction }
  | { type: "leave" };

export type PlayerEffect = { type: "send"; msg: PlayerMsg } | { type: "persist" };

export interface PlayerContext {
  catalog: Catalog;
}

export interface PlayerStep {
  state: PlayerState;
  effects: PlayerEffect[];
}

export function newPlayerState(identity: Identity): PlayerState {
  return {
    phase: "connecting",
    identity,
    id: null,
    nickname: identity.nickname,
    lobby: [],
    locked: false,
    running: false,
    hostAway: false,
    resuming: false,
    denied: null,
    endedReason: null,
    samples: [],
    pending: {},
    pingSeq: 0,
    pingAt: 0,
    offsetMs: 0,
    rttMs: null,
    round: null,
    results: null,
    reactions: [],
  };
}

const same = (state: PlayerState): PlayerStep => ({ state, effects: [] });

function ended(s: PlayerState, reason: string, denied: string | null = null): PlayerStep {
  return same({
    ...s,
    phase: "ended",
    identity: { ...s.identity, token: "" },
    id: null,
    lobby: [],
    locked: false,
    hostAway: false,
    resuming: false,
    denied,
    endedReason: reason,
    samples: [],
    pending: {},
    round: null,
    results: null,
    reactions: [],
  });
}

function hello(id: Identity): PlayerMsg {
  return {
    type: "hello",
    protocol: PROTOCOL_VERSION,
    nickname: id.nickname,
    avatar: id.avatar,
    levels: id.levels,
    token: id.token,
  };
}

function pingOut(s: PlayerState, now: number): PlayerStep {
  const id = s.pingSeq + 1;
  return {
    state: { ...s, pingSeq: id, pingAt: now, pending: { ...s.pending, [id]: now } },
    effects: [
      {
        type: "send",
        msg: { type: "ping", id, ...(s.rttMs === null ? {} : { rttMs: Math.round(s.rttMs) }) },
      },
    ],
  };
}

function show(round: PlayerRound, now: number): PlayerRound {
  const game = round.game;
  if (!game) return round;
  const next = legacyGame(round.start.gameId).next(game);
  return { ...round, question: next.done ? null : next.question, shownAt: now };
}

function beginRound(s: PlayerState, ctx: PlayerContext, start: RoundStartMsg): PlayerStep {
  const own = s.id === null ? undefined : start.playerLevels?.[s.id];
  // A kid who is not in the host's list for this round (joined late) watches the board.
  const playing = own !== undefined;
  const round: PlayerRound = {
    start,
    startsAtLocal: start.startAt - s.offsetMs,
    started: false,
    game: null,
    question: null,
    shownAt: 0,
    pausedUntil: 0,
    board: [],
    lastRight: null,
    sent: [],
    hosted: null,
  };
  if (playing && isHosted(start.gameId)) {
    const team = start.teams?.find((t) => t.seats.includes(s.id as string)) ?? null;
    const seat = team?.id ?? (s.id as string);
    const table = start.tables?.find((t) => t.seats.includes(seat)) ?? null;
    round.hosted = { tableId: table?.id ?? "", table, team, rev: -1, ack: 0, view: null, seq: 0 };
  } else if (playing && start.seed !== undefined) {
    round.game = initGame(
      ctx.catalog,
      start,
      start.seed,
      s.id as string,
      start.levels as Levels,
      own as Levels,
    );
    const done = (start.done ?? []) as ReplayedAnswer[];
    round.game = replay(round.game, done);
    // Held answers count as sent, so that a dropped link sends only the later ones again.
    round.sent = done.slice(0, round.game.index).map(
      (a, index) =>
        ({
          type: "answer",
          roundId: start.roundId,
          index,
          value: a.v,
          elapsedMs: a.r,
        }) as AnswerMsg,
    );
  }
  return { state: { ...s, phase: "playing", round, results: null }, effects: [] };
}

export function playerReduce(s: PlayerState, e: PlayerEvent, ctx: PlayerContext): PlayerStep {
  if (s.phase === "ended") return same(s);
  switch (e.type) {
    case "linkUp":
      return {
        state: {
          ...s,
          phase: "knocking",
          hostAway: e.away === true,
          resuming: s.phase === "playing" || s.resuming,
        },
        effects: [{ type: "send", msg: hello(s.identity) }],
      };
    case "linkDown":
      return same({ ...s, phase: "connecting", resuming: s.phase === "playing" || s.resuming });
    case "leave":
      return ended(s, "left");
    case "peer": {
      if (e.slot !== 0) return same(s);
      // The host came back (after a reload): knock again with the same token to take the seat back.
      const back = e.up && (s.id !== null || s.phase === "waiting" || s.phase === "knocking");
      // A kid with a board stays held until the host sends it again: the host is back on the relay before it
      // can take a move, and drops one without a word. Kept in hostAway: Zoo Escape's and the sea boards lock on it
      // themselves and the join page locks every other board the host sends.
      return {
        state: { ...s, hostAway: !e.up || (back && !!s.round?.hosted?.view) },
        effects: back ? [{ type: "send", msg: hello(s.identity) }] : [],
      };
    }
    case "react":
      return { state: s, effects: [{ type: "send", msg: { type: "react", kind: e.kind } }] };
    case "tick": {
      // A device clock that was set takes the offset and every time noted by it along, so nothing opens or ends early
      // while the host's clock is measured again.
      const cur = e.by
        ? {
            ...s,
            samples: [],
            pending: {},
            offsetMs: s.offsetMs - e.by,
            round: s.round && {
              ...s.round,
              startsAtLocal: s.round.startsAtLocal + e.by,
              shownAt: s.round.shownAt + e.by,
              pausedUntil: s.round.pausedUntil + e.by,
            },
          }
        : s;
      // Only an admitted kid whose link is up measures. Either way from the last ping, since a clock set back must not
      // stop the pings.
      const due =
        cur.id !== null &&
        cur.phase !== "connecting" &&
        (e.by || Math.abs(e.now - cur.pingAt) >= PING_EVERY_MS);
      const step = due ? pingOut(cur, e.now) : same(cur);
      const r = step.state.round;
      if (step.state.phase !== "playing" || !r || r.started || e.now < r.startsAtLocal) return step;
      const started = show({ ...r, started: true }, e.now);
      return { state: { ...step.state, round: started }, effects: step.effects };
    }
    case "act": {
      const r = s.round;
      const h = r?.hosted;
      // Go by the kid's clock opens input: their view is on screen already, and the next tick may still be to come.
      if (s.phase !== "playing" || !r || !h || !h.table) return same(s);
      if (!r.started && e.now < r.startsAtLocal) return same(s);
      const msg: ActionMsg = {
        type: "action",
        roundId: r.start.roundId,
        tableId: h.tableId,
        seq: h.seq + 1,
        action: e.action,
      };
      return {
        state: { ...s, round: { ...r, hosted: { ...h, seq: msg.seq, move: msg } } },
        effects: [{ type: "send", msg }],
      };
    }
    case "answer": {
      const r = s.round;
      if (s.phase !== "playing" || !r?.started || !r.game || !r.question || e.now < r.pausedUntil)
        return same(s);
      const game = legacyGame(r.start.gameId);
      const elapsed = Math.max(MIN_ELAPSED_MS, Math.round(e.now - r.shownAt));
      const out = game.answer(r.game, r.question, e.value, elapsed);
      if (!out.outcome) return same(s);
      const msg: PlayerMsg = {
        type: "answer",
        roundId: r.start.roundId,
        index: r.question.index,
        value: e.value as never,
        elapsedMs: elapsed,
      };
      const pausedUntil = e.now + out.outcome.points.pauseMs;
      const updated = show(
        {
          ...r,
          game: out.state,
          pausedUntil,
          lastRight: out.outcome.right,
          sent: [...r.sent, msg],
        },
        pausedUntil,
      );
      return { state: { ...s, round: updated }, effects: [{ type: "send", msg }] };
    }
    case "host":
      return onHost(s, e.msg, e.now, ctx);
  }
}

function onHost(s: PlayerState, msg: HostMsg, now: number, ctx: PlayerContext): PlayerStep {
  switch (msg.type) {
    // The session answers it: it changes nothing a kid's screen holds.
    case "prepare":
      return same(s);
    case "lobby": {
      const roster = { lobby: msg.players, locked: msg.locked, running: msg.running === true };
      if (s.phase === "knocking") return same({ ...s, ...roster, phase: "waiting" });
      const next: PlayerState = {
        ...s,
        ...roster,
        phase: s.phase === "results" && msg.restart === true ? "lobby" : s.phase,
      };
      // A seat keeps the sticker it was made with, while the tab may have rolled another since (on Home, before
      // coming back). The child's page shows the one the class sees.
      const seat = msg.players.find((p) => p.id === s.id);
      if (!seat || seat.avatar === s.identity.avatar) return same(next);
      return {
        state: {
          ...next,
          identity: { ...s.identity, nickname: seat.nickname, avatar: seat.avatar },
        },
        effects: [{ type: "persist" }],
      };
    }
    case "welcome": {
      const resumed = s.resuming && s.round?.start.roundId === msg.round?.roundId;
      const next: PlayerState = {
        ...s,
        id: msg.id,
        nickname: msg.nickname,
        denied: null,
        offsetMs: msg.hostNow - now,
        phase: resumed
          ? "playing"
          : s.phase === "knocking" || s.phase === "waiting"
            ? "lobby"
            : s.phase,
        resuming: false,
      };
      const step = pingOut({ ...next, samples: [], pending: {} }, now);
      const missing =
        resumed || msg.round?.roundId === s.round?.start.roundId
          ? (s.round?.sent ?? []).slice(msg.round?.held ?? 0)
          : [];
      const catchUp: PlayerEffect[] = missing.map((a) => ({
        type: "send" as const,
        msg: { ...a, replay: true },
      }));
      return { state: step.state, effects: [...step.effects, ...catchUp, { type: "persist" }] };
    }
    case "denied":
      return ended(s, `denied:${msg.reason}`, msg.reason);
    case "pong": {
      const sentAt = s.pending[msg.id];
      if (sentAt === undefined) return same(s);
      const { [msg.id]: _done, ...pending } = s.pending;
      const samples = [...s.samples, { ...msg, sentAt, receivedAt: now }].slice(-PING_SAMPLES);
      const est = estimateClock(samples);
      const next: PlayerState = {
        ...s,
        pending,
        samples,
        offsetMs: est?.offsetMs ?? s.offsetMs,
        rttMs: est?.rttMs ?? s.rttMs,
        // Also once the round runs: its bell and its cards are timed from this.
        round:
          s.round && est
            ? { ...s.round, startsAtLocal: s.round.start.startAt - est.offsetMs }
            : s.round,
      };
      return samples.length < PING_SAMPLES ? pingOut(next, now) : same(next);
    }
    case "roundStart":
      if (s.phase === "knocking" || s.phase === "waiting" || s.id === null) return same(s);
      // The host repeats a round's description to a kid who comes back; the game, seat and view they hold stay.
      if (s.round?.start.roundId === msg.roundId) {
        const { hosted } = s.round;
        const round = { ...s.round, hosted: hosted && { ...hosted, resync: true } };
        return same({ ...s, phase: "playing", round });
      }
      return beginRound(s, ctx, msg);
    case "view": {
      const r = s.round;
      const h = r?.hosted;
      if (!r || !h || msg.roundId !== r.start.roundId || msg.tableId !== h.tableId) return same(s);
      if (!h.resync && (msg.rev < h.rev || (msg.rev === h.rev && msg.ack <= h.ack))) return same(s);
      const { resync, ...held } = h;
      // A Zoo Escape move the host never got, as when the link dropped under it, is sent again. It names its card, so
      // the host ignores one it has moved past. Other games' moves do not, so theirs are not repeated.
      const again =
        resync && r.start.gameId === "zoo" && h.move && h.move.seq > msg.ack
          ? { ...h.move, seq: msg.ack + 1 }
          : null;
      const seat: HostedSeat = {
        ...held,
        rev: msg.rev,
        ack: msg.ack,
        view: msg.view,
        seq: again?.seq ?? (resync ? msg.ack : Math.max(h.seq, msg.ack)),
      };
      return {
        state: { ...s, hostAway: false, round: { ...r, hosted: seat } },
        effects: again ? [{ type: "send", msg: again }] : [],
      };
    }
    case "board": {
      const r = s.round;
      if (!r || r.start.roundId !== msg.roundId) return same(s);
      return same({ ...s, round: { ...r, board: msg.rows } });
    }
    case "roundEnd": {
      if (s.id === null || s.phase === "knocking" || s.phase === "waiting") return same(s);
      const mine = msg.results.find((row) => row.id === s.id);
      return {
        state: {
          ...s,
          phase: "results",
          // A round that ran out while the host was away ends with no view to release the hold.
          hostAway: false,
          running: false,
          results: msg,
          round: null,
          identity: mine?.levels ? { ...s.identity, levels: mine.levels } : s.identity,
        },
        effects: [{ type: "persist" }],
      };
    }
    case "reactions":
      return same({
        ...s,
        reactions: [...s.reactions, ...msg.items.map(({ id, kind }) => ({ id, kind }))].slice(-20),
      });
    case "closed":
      return ended(s, msg.reason);
  }
}
