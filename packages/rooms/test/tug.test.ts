import { defaultCatalog, type TugState, tugQuestion } from "@getsmartr/core";
import { describe, expect, it } from "vitest";
import { hideQuestion } from "../src/games/common.ts";
import {
  HostSession,
  loadGame,
  PlayerSession,
  type RoundConfig,
  restoreHost,
  snapshotHost,
} from "../src/index.ts";
import { MemoryNetwork } from "../src/memory.ts";
import { correctAny, until } from "./helpers.ts";

async function arena(kids: number) {
  const net = new MemoryNetwork().connector();
  const host = await HostSession.create({ connector: net, tickMs: 10 });
  const players: PlayerSession[] = [];
  for (let i = 0; i < kids; i++)
    players.push(await PlayerSession.join({ connector: net, code: host.code }));
  await until(() => Object.keys(host.current.players).length === kids);
  host.admitAll();
  await until(() => players.every((p) => p.current.phase === "lobby"));
  return { host, players };
}

const round = (settings: RoundConfig["settings"] = { play: "teams", teams: 2 }): RoundConfig => ({
  gameId: "tug",
  skills: ["add.within10"],
  mode: "own-level",
  durationMs: 600_000,
  settings,
});
const questionOf = (p: PlayerSession) =>
  JSON.stringify((p.current.round?.hosted?.view as { question?: unknown } | undefined)?.question);
const stateOf = (host: HostSession) => host.current.round?.hosted?.tables[0]?.state as TugState;
const teamsOf = (host: HostSession) => host.current.round?.hosted?.teams ?? [];

/** Kids who answer from the host's own table, which holds the answers no kid's screen has. */
function pullers(host: HostSession, kids: PlayerSession[], rightFor: (id: string) => boolean) {
  let stop = false;
  const loop = (async () => {
    while (!stop) {
      for (const kid of kids) {
        const id = kid.current.id as string;
        const h = kid.current.round?.hosted;
        const state = host.current.round?.hosted?.tables[0]?.state as TugState | undefined;
        const q = state && h?.view && h.ack >= h.seq ? tugQuestion(state, id) : null;
        if (!q) continue;
        const v = correctAny(q.answer);
        kid.act({ kind: "answer", value: rightFor(id) ? v : typeof v === "number" ? v + 1 : "x" });
      }
      await new Promise((r) => setTimeout(r, 90));
    }
  })();
  return async () => {
    stop = true;
    await loop;
  };
}

describe("Tug of War in a Brain Arena (GETS-32: two teams, every right answer at a child's own level pulls the rope)", () => {
  it("lets every member answer on their own, and the team that leads by 10 notches wins before the bell", async () => {
    const { host, players } = await arena(4);
    await host.startRound(round(), 50);
    await until(() =>
      players.every((p) => p.current.round?.started && p.current.round?.hosted?.view),
    );
    const [first, second] = teamsOf(host);
    const winners = new Set(first?.members);
    const stop = pullers(host, players, (id) => winners.has(id));
    await until(() => players.every((p) => p.current.phase === "results"), 40_000);
    await stop();
    const rows = players[0]?.current.results?.results ?? [];
    expect(rows).toHaveLength(4);
    for (const r of rows) {
      const won = first?.members.includes(r.id) ?? false;
      expect(r.rank).toBe(won ? 1 : 2);
      expect(r.score).toBe(won ? 10 : 0);
      expect(r.wrong).toBe(won ? 0 : r.wrong);
    }
    // Ten right answers across two winners is five per member, the lead that wins; the losers answered none right.
    const sum = (ids: readonly string[] | undefined) =>
      rows.filter((r) => ids?.includes(r.id)).reduce((n, r) => n + r.right, 0);
    expect(sum(first?.members)).toBe(10);
    expect(sum(second?.members)).toBe(0);
    await host.endRoom();
  }, 60_000);

  it("gives each member their own question and never sends an answer or the seed", async () => {
    const { host, players } = await arena(4);
    await host.startRound(round(), 50);
    await until(() =>
      players.every((p) => p.current.round?.started && p.current.round?.hosted?.view),
    );
    const views = players.map((p) => p.current.round?.hosted?.view as Record<string, unknown>);
    for (const [i, v] of views.entries()) {
      const mine = tugQuestion(stateOf(host), players[i]?.current.id as string);
      expect(v.question).toEqual(hideQuestion(mine as NonNullable<typeof mine>));
      expect(v.sides).toHaveLength(2);
      expect(JSON.stringify(v)).not.toContain(stateOf(host).config.seed);
      expect(JSON.stringify(v.question)).not.toContain('"answer":');
    }
    expect(views.every((v) => (v.team as { need: unknown }).need === null)).toBe(true);
    await host.endRoom();
  }, 30_000);

  it("pulls nothing for a wrong answer, and gives the member their next question", async () => {
    const { host, players } = await arena(2);
    await host.startRound(round(), 50);
    await until(() =>
      players.every((p) => p.current.round?.started && p.current.round?.hosted?.view),
    );
    const kid = players[0] as PlayerSession;
    const before = questionOf(kid);
    const q = tugQuestion(stateOf(host), kid.current.id as string);
    const v = correctAny((q as NonNullable<typeof q>).answer);
    kid.act({ kind: "answer", value: typeof v === "number" ? v + 1 : "x" });
    await until(() => questionOf(kid) !== before);
    const view = kid.current.round?.hosted?.view as { knot: number; you: { wrong: number } };
    expect(view.knot).toBe(0);
    expect(view.you.wrong).toBe(1);
    await host.endRoom();
  }, 30_000);

  it("rebuilds the rope after a reload of the host, each member's stream where they left it", async () => {
    const { host, players } = await arena(4);
    await host.startRound(round(), 50);
    await until(() =>
      players.every((p) => p.current.round?.started && p.current.round?.hosted?.view),
    );
    const stop = pullers(host, players, () => true);
    await until(() => (host.current.round?.hosted?.tables[0]?.log.length ?? 0) >= 3);
    await stop();
    const saved = JSON.parse(JSON.stringify(snapshotHost(host.current)));
    const ctx = { catalog: defaultCatalog, games: { tug: await loadGame("tug") }, decks: {} };
    const back = restoreHost(saved, ctx, Date.now()).round?.hosted;
    expect(JSON.stringify(back?.tables[0]?.state)).toBe(
      JSON.stringify(host.current.round?.hosted?.tables[0]?.state),
    );
    expect(back?.teams).toEqual(teamsOf(host));
    await host.endRoom();
  }, 60_000);
});
