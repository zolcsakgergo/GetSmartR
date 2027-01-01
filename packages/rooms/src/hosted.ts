import type { Catalog } from "@getsmartr/core";
import * as z from "zod/mini";
import type { GameDriver, HostedGameId } from "./games/index.ts";
import { isHosted, TABLE_SIZES } from "./games/index.ts";
import type { HostEffect, HostPlayer, HostState, RoundConfig, RoundRun, Step } from "./host.ts";
import {
  catalogFor,
  type Levels,
  learnerFromLevels,
  medianLevels,
  sanitizeLevels,
} from "./levels.ts";
import {
  type ActionMsg,
  DEFAULT_TURN_MS,
  MIN_ELAPSED_MS,
  type RoundSettings,
  roundSettings,
  SEAT_HOLD_MS,
  type Tiebreak,
  type Unit,
  type ViewMsg,
} from "./protocol.ts";
import { seatTables, splitTeams } from "./seating.ts";
import { chooserOf, rightNeeded, TEAM_ID, type TeamRun, tally } from "./teams.ts";

/**
 * Hosted games: the host holds each table's state and the seed, and a kid only ever gets their own view. These
 * functions are pure like the rest of the host reducer: state in, state and effects out.
 */

export interface HostedAction {
  seat: string;
  action: Record<string, unknown>;
  elapsedMs: number;
}

export interface TableRun {
  id: string;
  seats: string[];
  /** Rebuilt from the seed and `log` after a reload, so it is not saved. */
  state: unknown;
  /** Rises with every change at the table; a kid ignores a view older than the one they hold. */
  rev: number;
  /** When each seat the table waits on runs out of time, in the host's clock. */
  deadlines: Record<string, number>;
  /** When the host last showed each seat something, which times a kid's answer. */
  shownAt: Record<string, number>;
  log: HostedAction[];
  done: boolean;
  /** The host's own offset from the round's start to the move that finished the table, or null while it plays. */
  finishMs: number | null;
}

export interface HostedRun {
  tables: TableRun[];
  turnMs: number;
  /** The last action number the host dealt with, per kid. */
  seqs: Record<string, number>;
  /** When a kid's connection dropped, per kid; the seat is held for SEAT_HOLD_MS. */
  away: Record<string, number>;
  /** Each seat's levels as the round began, so a rebuilt table deals the same cards even if a kid left. */
  seatLevels: Record<string, Levels>;
  /** The driver's version as the round began. */
  version?: number;
  /** Team play: the teams, each holding one seat of a table. Absent when kids hold the seats themselves. */
  teams?: TeamRun[];
}

export const TABLE_IDS = (i: number): string => `t${i + 1}`;

export interface Games {
  games?: Partial<Record<HostedGameId, GameDriver>>;
  /** Printed decks fetched for rounds that use them. */
  decks?: Partial<Record<HostedGameId, unknown>>;
}

export const driverOf = (ctx: Games, id: string): GameDriver => {
  const driver = isHosted(id) ? ctx.games?.[id] : undefined;
  if (!driver) throw new RangeError(`Game ${id} is not loaded`);
  return driver;
};

/** The settings a round actually uses, with a bad or missing value replaced by its default. */
export function resolveSettings(raw: RoundSettings | undefined): {
  turnMs: number;
  seating: "random" | "level";
  tableSize: number;
} {
  const s = raw ?? {};
  const turn = typeof s.turnMs === "number" ? s.turnMs : DEFAULT_TURN_MS;
  const size = typeof s.tableSize === "number" ? s.tableSize : 5;
  return {
    turnMs: Math.max(5000, Math.min(10 * 60 * 1000, Math.round(turn))),
    seating: s.seating === "level" ? "level" : "random",
    tableSize: Math.max(2, Math.min(5, Math.round(size))),
  };
}

export function validSettings(raw: unknown): RoundSettings | null {
  const r = z.safeParse(roundSettings, raw ?? {});
  return r.success ? r.data : null;
}

function levelOf(
  catalog: Catalog,
  skills: readonly string[],
  levels: Levels,
  fallback: Levels,
): number {
  let sum = 0;
  for (const id of skills) {
    const top = Math.max(1, (catalog.byId.get(id)?.levels.length ?? 1) - 1);
    sum += (levels[id] ?? fallback[id] ?? 0) / top;
  }
  return sum / Math.max(1, skills.length);
}

export function seatRound(
  catalog: Catalog,
  config: RoundConfig,
  seed: string,
  kids: readonly HostPlayer[],
  levels: Levels,
  driver: GameDriver,
): string[][] | null {
  if (driver.kind === "solo") return kids.map((k) => [k.id]);
  const settings = resolveSettings(config.settings);
  return seatTables(
    kids.map((k) => ({ id: k.id, level: levelOf(catalog, config.skills, k.levels, levels) })),
    { min: driver.seats.min, max: Math.min(driver.seats.max, settings.tableSize) },
    settings.seating,
    seed,
  );
}

/**
 * Team play: the kids split into the host's number of teams, and each team is a seat. A table game seats every team
 * at one table; a solo game gives each team a table of its own. Null when there are fewer kids than teams.
 */
export function teamRound(
  catalog: Catalog,
  config: RoundConfig,
  seed: string,
  kids: readonly HostPlayer[],
  levels: Levels,
  driver: GameDriver,
): { seating: string[][]; groups: string[][] } | null {
  if (!driver.team) throw new RangeError("This game has no team play");
  const settings = resolveSettings(config.settings);
  const count = teamCount(config.settings, driver);
  const groups = splitTeams(
    kids.map((k) => ({ id: k.id, level: levelOf(catalog, config.skills, k.levels, levels) })),
    count,
    settings.seating,
    seed,
  );
  if (!groups) return null;
  const ids = groups.map((_, i) => TEAM_ID(i));
  return { groups, seating: driver.kind === "solo" ? ids.map((id) => [id]) : [ids] };
}

/** How many teams a round has: the host's choice, 2 to 5, and never more than the game seats. */
export function teamCount(raw: RoundSettings | undefined, driver: GameDriver): number {
  const asked = raw?.teams;
  const max = driver.team?.maxTeams ?? 2;
  if (asked === undefined) return 2;
  if (typeof asked !== "number" || !Number.isInteger(asked) || asked < 2 || asked > max)
    throw new RangeError(`This game seats 2 to ${max} teams`);
  return asked;
}

function seatInfo(catalog: Catalog, id: string, levels: Levels) {
  return { id, levels, learner: learnerFromLevels(catalog, levels) };
}

export function initTable(
  ctx: Games & { catalog: Catalog },
  config: RoundConfig,
  seed: string,
  levels: Levels,
  seatLevels: Record<string, Levels>,
  driver: GameDriver,
  id: string,
  seats: string[],
  teams?: readonly TeamRun[],
  version = driver.version,
): unknown {
  const settings = config.settings ?? {};
  return driver.init({
    seats: seats.map((s) => seatInfo(ctx.catalog, s, seatLevels[s] ?? {})),
    seed: driver.kind === "solo" ? seed : `${seed}|${id}`,
    catalog: catalogFor(ctx.catalog, config.sums),
    skills: config.skills,
    mode: config.mode,
    levels,
    settings,
    ...(version === driver.version ? {} : { legacy: version }),
    ...(teams && driver.team?.each
      ? {
          teams: teams.map((t) => ({
            id: t.id,
            members: t.members.map((m) => seatInfo(ctx.catalog, m, seatLevels[m] ?? {})),
          })),
        }
      : {}),
    ...(settings.source === "printed" && isHosted(config.gameId)
      ? { deck: ctx.decks?.[config.gameId] }
      : {}),
  });
}

export function buildHosted(
  ctx: Games & { catalog: Catalog },
  config: RoundConfig,
  seed: string,
  levels: Levels,
  players: Record<string, HostPlayer>,
  driver: GameDriver,
  seating: string[][],
  groups?: string[][],
): HostedRun {
  const teams: TeamRun[] | undefined = groups?.map((members, i) => ({
    id: TEAM_ID(i),
    members,
    staged: null,
    ballots: {},
    turns: 0,
    stats: Object.fromEntries(members.map((m) => [m, { right: 0, wrong: 0 }])),
  }));
  // A team plays at the middle of its members' levels, so no one member's rating sets the questions.
  const skills = [...new Set([...config.skills, ...(driver.rated ?? [])])];
  const seatLevels = teams
    ? {
        // Each member's own levels too, for a game in which every member plays at their own level.
        ...Object.fromEntries(
          teams.flatMap((t) => t.members.map((m) => [m, (players[m] as HostPlayer).levels])),
        ),
        ...Object.fromEntries(
          teams.map((t) => [
            t.id,
            medianLevels(
              ctx.catalog,
              skills,
              t.members.map((m) => (players[m] as HostPlayer).levels),
            ),
          ]),
        ),
      }
    : Object.fromEntries(seating.flat().map((id) => [id, (players[id] as HostPlayer).levels]));
  return {
    seatLevels,
    ...(driver.version ? { version: driver.version } : {}),
    ...(teams ? { teams } : {}),
    tables: seating.map((seats, i) => {
      const id = TABLE_IDS(i);
      return {
        id,
        seats,
        state: initTable(ctx, config, seed, levels, seatLevels, driver, id, seats, teams),
        rev: 0,
        deadlines: {},
        shownAt: {},
        log: [],
        done: false,
        finishMs: null,
      };
    }),
    turnMs: resolveSettings(config.settings).turnMs,
    seqs: {},
    away: {},
  };
}

/** What the table is waiting on now, with a fresh clock for every seat that has just become the one to move. */
function nextDeadlines(
  driver: GameDriver,
  before: unknown,
  after: unknown,
  table: TableRun,
  actor: string | null,
  now: number,
  turnMs: number,
): Record<string, number> {
  if (driver.kind === "solo" || !driver.waiting) return {};
  const was = new Set(driver.waiting(before));
  const out: Record<string, number> = {};
  for (const seat of driver.waiting(after)) {
    const kept = table.deadlines[seat];
    out[seat] = was.has(seat) && seat !== actor && kept !== undefined ? kept : now + turnMs;
  }
  return out;
}

export function viewEffects(
  ctx: Games,
  s: HostState,
  round: RoundRun,
  table: TableRun,
  only?: string,
): HostEffect[] {
  const hosted = round.hosted as HostedRun;
  const driver = driverOf(ctx, round.config.gameId);
  const out: HostEffect[] = [];
  for (const seat of table.seats) {
    const team = hosted.teams?.find((t) => t.id === seat);
    for (const id of team ? team.members : [seat]) {
      if (only !== undefined && id !== only) continue;
      const p = s.players[id];
      if (p?.slot == null || !p.admitted) continue;
      const seen = driver.view(table.state, seat, team ? id : undefined);
      const view = driver.timed ? { ...seen, shownAt: table.shownAt[seat] } : seen;
      const msg: ViewMsg = {
        type: "view",
        roundId: round.roundId,
        tableId: table.id,
        rev: table.rev,
        ack: hosted.seqs[id] ?? 0,
        view: team ? { ...view, team: teamView(driver, table, team, id, hosted.away) } : view,
      };
      out.push({ type: "send", to: p.slot, msg });
    }
  }
  return out;
}

/** What a member sees of their team: who chooses, what the team needs, and who has answered (never what they answered). */
function teamView(
  driver: GameDriver,
  table: TableRun,
  team: TeamRun,
  you: string,
  away: Readonly<Record<string, number>>,
) {
  return {
    id: team.id,
    members: team.members,
    you,
    chooser: chooserOf(team, away),
    need: table.done ? null : (driver.team?.need(table.state, team.id, team.staged) ?? null),
    staged: team.staged,
    voted: Object.keys(team.ballots),
    needed: rightNeeded(team.members.length),
  };
}

/** The round just began: every table shows its first view and starts its clocks. */
export function openTables(
  ctx: Games,
  s: HostState,
  round: RoundRun,
  now: number,
): { round: RoundRun; effects: HostEffect[] } {
  const hosted = round.hosted as HostedRun;
  const driver = driverOf(ctx, round.config.gameId);
  const tables = hosted.tables.map((t) => ({
    ...t,
    shownAt: Object.fromEntries(t.seats.map((id) => [id, now])),
    deadlines:
      driver.kind === "table" && driver.waiting
        ? Object.fromEntries(driver.waiting(t.state).map((id) => [id, now + hosted.turnMs]))
        : {},
  }));
  const next = { ...round, hosted: { ...hosted, tables }, dirty: true };
  return { round: next, effects: tables.flatMap((t) => viewEffects(ctx, s, next, t)) };
}

function applyToTable(
  ctx: Games,
  round: RoundRun,
  table: TableRun,
  seat: string,
  action: Record<string, unknown>,
  now: number,
): { table: TableRun; changed: boolean } {
  const driver = driverOf(ctx, round.config.gameId);
  const hosted = round.hosted as HostedRun;
  // The host times a kid's answer itself, so a kid cannot report a faster one.
  const elapsed = Math.max(MIN_ELAPSED_MS, now - (table.shownAt[seat] ?? round.startAt));
  const move = driver.stamp?.(table.state, action, hosted.tables, now - round.startAt) ?? action;
  const after = driver.act(table.state, seat, move, elapsed);
  if (after === table.state) return { table, changed: false };
  return {
    changed: true,
    table: {
      ...table,
      state: after,
      rev: table.rev + 1,
      deadlines: nextDeadlines(driver, table.state, after, table, seat, now, hosted.turnMs),
      shownAt: Object.fromEntries(table.seats.map((id) => [id, now])),
      log: [...table.log, { seat, action: move, elapsedMs: elapsed }],
      done: driver.finished(after),
      finishMs:
        table.finishMs ?? (driver.finished(after) ? Math.max(0, now - round.startAt) : null),
    },
  };
}

function withTable(round: RoundRun, table: TableRun): RoundRun {
  const hosted = round.hosted as HostedRun;
  return {
    ...round,
    hosted: { ...hosted, tables: hosted.tables.map((t) => (t.id === table.id ? table : t)) },
    dirty: true,
  };
}

/**
 * The seat just moved: its team starts over with empty ballots, and moves on to its next chooser when the move was
 * a choice (made by the chooser, or by the timer in the chooser's place).
 */
function settleTeam(ctx: Games, round: RoundRun, before: TableRun, seat: string): RoundRun {
  const hosted = round.hosted as HostedRun;
  const team = hosted.teams?.find((t) => t.id === seat);
  if (!team) return round;
  const need = driverOf(ctx, round.config.gameId).team?.need(before.state, seat, team.staged);
  const chose =
    need === "direct" || need === "stage" || (need === "answer" && team.staged !== null);
  const next = { ...team, staged: null, ballots: {}, turns: team.turns + (chose ? 1 : 0) };
  return {
    ...round,
    hosted: { ...hosted, teams: (hosted.teams ?? []).map((t) => (t.id === seat ? next : t)) },
  };
}

/** A kid's move: refused unless the table, the numbering and the action's shape are right, then judged by the game. */
export function hostedAction(
  ctx: Games,
  entry: HostState,
  entryRound: RoundRun,
  p: HostPlayer,
  msg: ActionMsg,
  now: number,
): Step {
  // A turn that has already run out is passed first, so a late move never beats the timer that expired before it.
  const late = hostedTimers(ctx, entry, entryRound, now);
  const s = late?.state ?? entry;
  const round = s.round as RoundRun;
  const step = acceptAction(ctx, s, round, p, msg, now);
  return late ? { state: step.state, effects: [...late.effects, ...step.effects] } : step;
}

function acceptAction(
  ctx: Games,
  s: HostState,
  round: RoundRun,
  p: HostPlayer,
  msg: ActionMsg,
  now: number,
): Step {
  const hosted = round.hosted as HostedRun;
  const driver = driverOf(ctx, round.config.gameId);
  const seat = seatOf(round, p.id);
  const table = hosted.tables.find((t) => t.id === msg.tableId && t.seats.includes(seat));
  if (!table || msg.seq <= (hosted.seqs[p.id] ?? 0)) return { state: s, effects: [] };
  const parsed = z.safeParse(driver.actionSchema, msg.action);
  if (!parsed.success) return { state: s, effects: [] };
  const seqs = { ...hosted.seqs, [p.id]: msg.seq };
  const base: RoundRun = { ...round, hosted: { ...hosted, seqs } };
  const action = parsed.data as Record<string, unknown>;
  const team = hosted.teams?.find((t) => t.id === seat);
  if (team) return teamAction(ctx, s, base, table, team, p.id, action, now);
  const result = applyToTable(ctx, base, table, p.id, action, now);
  if (!result.changed) return refused(ctx, s, base, table, p.id);
  const next = withTable(base, result.table);
  const state = { ...s, round: next };
  return { state, effects: [...viewEffects(ctx, state, next, result.table), { type: "persist" }] };
}

/** A refused move still answers, so the kid can tell it was heard. */
function refused(ctx: Games, s: HostState, round: RoundRun, table: TableRun, id: string): Step {
  const state = { ...s, round };
  return { state, effects: viewEffects(ctx, state, round, table, id) };
}

/**
 * A member's move on a team's seat. A choice is the chooser's alone. An answer is a ballot: the seat moves once most
 * members are right, or once so many are wrong that most never can be, and then plays the ballot that decided it.
 */
function teamAction(
  ctx: Games,
  s: HostState,
  round: RoundRun,
  table: TableRun,
  team: TeamRun,
  id: string,
  action: Record<string, unknown>,
  now: number,
): Step {
  const driver = driverOf(ctx, round.config.gameId);
  const rules = driver.team;
  const hosted = round.hosted as HostedRun;
  const no = () => refused(ctx, s, round, table, id);
  if (!rules || table.done) return no();
  const need = rules.need(table.state, team.id, team.staged);
  const isChooser = chooserOf(team, hosted.away) === id;
  const replace = (next: TeamRun): RoundRun => ({
    ...round,
    hosted: { ...hosted, teams: (hosted.teams ?? []).map((t) => (t.id === team.id ? next : t)) },
  });
  const moved = (after: RoundRun, shown: TableRun): Step => {
    const state = { ...s, round: { ...after, dirty: true } };
    return {
      state,
      effects: [...viewEffects(ctx, state, state.round, shown), { type: "persist" }],
    };
  };
  if (rules.each) {
    const result = applyToTable(ctx, round, table, id, action, now);
    if (!result.changed) return no();
    const right = rules.right(table.state, result.table.state, id);
    const mine = team.stats[id] ?? { right: 0, wrong: 0 };
    const counted = replace({
      ...team,
      stats: {
        ...team.stats,
        [id]: { right: mine.right + (right ? 1 : 0), wrong: mine.wrong + (right ? 0 : 1) },
      },
    });
    return moved(withTable(counted, result.table), result.table);
  }
  if (need === "direct") {
    if (!isChooser) return no();
    const result = applyToTable(ctx, round, table, team.id, action, now);
    if (!result.changed) return no();
    return moved(settleTeam(ctx, withTable(round, result.table), table, team.id), result.table);
  }
  if (need === "stage") {
    const staged = isChooser ? rules.stage?.(table.state, team.id, action) : null;
    if (!staged) return no();
    const shown = { ...table, rev: table.rev + 1 };
    return moved(withTable(replace({ ...team, staged }), shown), shown);
  }
  if (need !== "answer" || team.ballots[id]) return no();
  const composed = rules.compose(team.staged, action);
  if (!composed) return no();
  const elapsed = Math.max(MIN_ELAPSED_MS, now - (table.shownAt[team.id] ?? round.startAt));
  const trial = driver.act(table.state, team.id, composed, elapsed);
  if (trial === table.state) return no();
  const right = rules.right(table.state, trial, team.id);
  const mine = team.stats[id] ?? { right: 0, wrong: 0 };
  const voted: TeamRun = {
    ...team,
    ballots: { ...team.ballots, [id]: { action: composed, right } },
    stats: {
      ...team.stats,
      [id]: { right: mine.right + (right ? 1 : 0), wrong: mine.wrong + (right ? 0 : 1) },
    },
  };
  if (tally(voted) === "wait") {
    const shown = { ...table, rev: table.rev + 1 };
    return moved(withTable(replace(voted), shown), shown);
  }
  const result = applyToTable(ctx, replace(voted), table, team.id, composed, now);
  if (!result.changed) return no();
  return moved(
    settleTeam(ctx, withTable(replace(voted), result.table), table, team.id),
    result.table,
  );
}

/** The host's own move for a seat, such as approving a Detectives mission; no kid can send it. */
export function hostedHostAction(
  ctx: Games,
  s: HostState,
  round: RoundRun,
  id: string,
  now: number,
): Step {
  const driver = driverOf(ctx, round.config.gameId);
  const hosted = round.hosted as HostedRun;
  const seat = seatOf(round, id);
  const table = hosted.tables.find((t) => t.seats.includes(seat));
  if (!driver.hostAction || !table || table.done) return { state: s, effects: [] };
  const result = applyToTable(ctx, round, table, seat, driver.hostAction, now);
  if (!result.changed) return { state: s, effects: [] };
  const next = settleTeam(ctx, withTable(round, result.table), table, seat);
  const state = { ...s, round: next };
  return { state, effects: [...viewEffects(ctx, state, next, result.table), { type: "persist" }] };
}

/** A game with a clock of its own moves every table on; nothing is saved, since the clock alone rebuilds it. */
function tickTables(ctx: Games, s: HostState, round: RoundRun, now: number): Step | null {
  const { tick } = driverOf(ctx, round.config.gameId);
  const hosted = round.hosted as HostedRun;
  const moved: TableRun[] = [];
  const tables = hosted.tables.map((t) => {
    const state = tick?.(t.state, now - round.startAt);
    if (state === t.state) return t;
    const next = { ...t, state, rev: t.rev + 1 };
    moved.push(next);
    return next;
  });
  if (!moved.length) return null;
  const current = { ...round, hosted: { ...hosted, tables } };
  const state = { ...s, round: current };
  return { state, effects: moved.flatMap((t) => viewEffects(ctx, state, current, t)) };
}

/**
 * The turn timer: a seat the table waits on, whose time has run out, is passed by the host. A seat whose connection
 * dropped is held for SEAT_HOLD_MS instead, then passed.
 */
export function hostedTimers(ctx: Games, s: HostState, round: RoundRun, now: number): Step | null {
  const driver = driverOf(ctx, round.config.gameId);
  const hosted = round.hosted as HostedRun;
  if (driver.tick) return tickTables(ctx, s, round, now);
  if (driver.kind !== "table" || !driver.waiting || !driver.pass) return null;
  let current = round;
  let state = s;
  const effects: HostEffect[] = [];
  for (const t of hosted.tables) {
    for (let guard = 0; guard < 200; guard++) {
      const table = (current.hosted as HostedRun).tables.find((x) => x.id === t.id) as TableRun;
      if (table.done) break;
      const seat = driver.waiting(table.state).find((id) => {
        const away = awaySince(current.hosted as HostedRun, id);
        const due = away === undefined ? table.deadlines[id] : away + SEAT_HOLD_MS;
        return due !== undefined && now >= due;
      });
      if (!seat) break;
      const action = driver.pass(table.state, seat);
      if (!action) break;
      const result = applyToTable(ctx, current, table, seat, action, now);
      if (!result.changed) break;
      current = settleTeam(ctx, withTable(current, result.table), table, seat);
      state = { ...state, round: current };
      effects.push(...viewEffects(ctx, state, current, result.table), { type: "persist" });
    }
  }
  return current === round ? null : { state, effects };
}

/** When a seat's kid, or a team's every member, lost their connection; a team with one member present is not away. */
function awaySince(hosted: HostedRun, seat: string): number | undefined {
  const team = hosted.teams?.find((t) => t.id === seat);
  if (!team) return hosted.away[seat];
  const since = team.members.map((m) => hosted.away[m]);
  return since.every((t) => t !== undefined) ? Math.max(...(since as number[])) : undefined;
}

export function noteAway(round: RoundRun, id: string, now: number): RoundRun {
  const hosted = round.hosted as HostedRun;
  if (!round.participants.includes(id) && !hosted.tables.some((t) => t.seats.includes(id)))
    return round;
  if (hosted.away[id] !== undefined) return round;
  return { ...round, hosted: { ...hosted, away: { ...hosted.away, [id]: now } } };
}

/** A kid is back inside the hold: their turn clock starts again, from Go if that is still to come. A kid who was never away, or whose hold ran out, keeps the clock they have. */
export function noteBack(ctx: Games, round: RoundRun, id: string, now: number): RoundRun {
  const hosted = round.hosted as HostedRun;
  const driver = driverOf(ctx, round.config.gameId);
  const since = hosted.away[id];
  if (since === undefined) return round;
  const seat = seatOf(round, id);
  const inHold = now < since + SEAT_HOLD_MS;
  const { [id]: _was, ...away } = hosted.away;
  const tables = hosted.tables.map((t) =>
    inHold &&
    driver.kind === "table" &&
    driver.waiting &&
    t.seats.includes(seat) &&
    driver.waiting(t.state).includes(seat)
      ? {
          ...t,
          deadlines: { ...t.deadlines, [seat]: Math.max(now, round.startAt) + hosted.turnMs },
        }
      : t,
  );
  return { ...round, hosted: { ...hosted, away, tables } };
}

/** The seat a kid plays: their own, or their team's. */
export function seatOf(round: RoundRun, id: string): string {
  return (round.hosted as HostedRun).teams?.find((t) => t.members.includes(id))?.id ?? id;
}

export function tableOf(round: RoundRun, id: string): TableRun | undefined {
  const seat = seatOf(round, id);
  return (round.hosted as HostedRun).tables.find((t) => t.seats.includes(seat));
}

export interface Ranked {
  id: string;
  score: number;
  tiebreak: Tiebreak;
  unit: Unit;
  tableId: string;
  tableRank: number;
  rank: number;
}

const cmpTiebreak = (a: Tiebreak, b: Tiebreak): number => {
  if (!a || !b || a.order !== b.order) return 0;
  return a.order === "lower" ? a.value - b.value : b.value - a.value;
};
const compare = (
  a: { score: number; tiebreak: Tiebreak },
  b: { score: number; tiebreak: Tiebreak },
) => b.score - a.score || cmpTiebreak(a.tiebreak, b.tiebreak);
const sameTiebreak = (a: Tiebreak, b: Tiebreak) =>
  a === b || (a !== null && b !== null && a.value === b.value && a.order === b.order);

/**
 * Ranks every kid. Inside a table the higher score wins and a tiebreak settles equal scores. The arena then orders
 * kids by their rank at their own table first and their score second, since tables play different cards.
 */
export function rankHosted(
  items: readonly { id: string; score: number; tiebreak: Tiebreak; unit: Unit; tableId: string }[],
): Ranked[] {
  const byTable = new Map<string, (typeof items)[number][]>();
  for (const it of items) byTable.set(it.tableId, [...(byTable.get(it.tableId) ?? []), it]);
  const withTable: ((typeof items)[number] & { tableRank: number })[] = [];
  for (const group of byTable.values()) {
    const sorted = [...group].sort(compare);
    sorted.forEach((it, i) => {
      const prev = withTable.at(-1);
      const tied =
        i > 0 && prev && prev.tableId === it.tableId && compare(prev, it) === 0
          ? prev.tableRank
          : i + 1;
      withTable.push({ ...it, tableRank: tied });
    });
  }
  const ordered = [...withTable].sort(
    (a, b) =>
      a.tableRank - b.tableRank ||
      compare(a, b) ||
      a.id.localeCompare(b.id, "en", { numeric: true }),
  );
  const out: Ranked[] = [];
  ordered.forEach((it, i) => {
    const prev = out[i - 1];
    const tied =
      prev &&
      prev.tableRank === it.tableRank &&
      prev.score === it.score &&
      sameTiebreak(prev.tiebreak, it.tiebreak);
    out.push({ ...it, rank: tied ? prev.rank : i + 1 });
  });
  return out;
}

/** Points for a place: first of n kids earns n, last earns 1, and kids who share a rank share its points. */
export const placementPoints = (rank: number, kids: number): number => Math.max(0, kids - rank + 1);
