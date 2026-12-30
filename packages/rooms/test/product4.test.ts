import type { Product4State, Product4View } from "@getsmartr/core";
import { describe, expect, it, onTestFinished } from "vitest";
import { HostSession, PlayerSession, type RoundConfig } from "../src/index.ts";
import { MemoryNetwork } from "../src/memory.ts";
import { playHosted } from "./arena-support.ts";
import { until } from "./helpers.ts";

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

const round = (settings: RoundConfig["settings"] = {}): RoundConfig => ({
  gameId: "product4",
  skills: ["add.within10"],
  mode: "own-level",
  durationMs: 600_000,
  settings,
});
const stateOf = (host: HostSession) =>
  host.current.round?.hosted?.tables[0]?.state as Product4State;

describe("Product Four in an arena (GETS-32: a table of 2 on the arena's game driver)", () => {
  it("seats two kids at one table and plays to a result ranked by points", async () => {
    const { host, players } = await arena(2);
    onTestFinished(() => host.endRoom());
    await host.startRound(round(), 50);
    await playHosted(host, players, "product4", { ms: 40_000 });
    const rows = players[0]?.current.results?.results ?? [];
    expect(rows.map((r) => r.id).sort()).toEqual(players.map((p) => p.current.id).sort());
    expect(rows.map((r) => r.unit)).toEqual(["points", "points"]);
    expect(rows[0]?.tableId).toBeTruthy();
    expect(rows[1]?.tableId).toBe(rows[0]?.tableId);
    const decided = [
      { score: 3, rank: 1 },
      { score: 0, rank: 2 },
    ];
    const drawn = [
      { score: 1, rank: 1 },
      { score: 1, rank: 1 },
    ];
    expect([decided, drawn]).toContainEqual(rows.map(({ score, rank }) => ({ score, rank })));
  }, 60_000);

  it("seats kids in pairs: four kids make two tables, and three kids cannot start", async () => {
    const four = await arena(4);
    await four.host.startRound(round(), 50);
    await until(() => four.players.every((p) => p.current.round?.hosted?.view));
    expect(four.host.current.round?.hosted?.tables.map((t) => t.seats.length)).toEqual([2, 2]);
    await four.host.endRoom();
    const three = await arena(3);
    await three.host.startRound(round(), 50);
    await new Promise((r) => setTimeout(r, 150));
    expect(three.host.current.phase).toBe("lobby");
    await three.host.endRoom();
  }, 60_000);

  it("sends each kid the table without the seed, and the host alone judges a pass", async () => {
    const { host, players } = await arena(2);
    await host.startRound(round({ negatives: true }), 50);
    await until(() => players.every((p) => p.current.round?.hosted?.view));
    const state = stateOf(host);
    const turn = state.turn as string;
    const mover = players.find((p) => p.current.id === turn) as PlayerSession;
    const view = mover.current.round?.hosted?.view as unknown as Product4View;
    expect(view.factors).toHaveLength(18);
    expect(view.grid).toEqual(state.grid);
    expect(JSON.stringify(view)).not.toContain(state.config.seed);
    const before = host.current.round?.hosted?.tables[0]?.log.length ?? 0;
    mover.act({ type: "pass" });
    await new Promise((r) => setTimeout(r, 150));
    expect(host.current.round?.hosted?.tables[0]?.log.length).toBe(before);
    expect(stateOf(host).turn).toBe(turn);
    await host.endRoom();
  }, 30_000);

  it("refuses a move from the seat that is not to move", async () => {
    const { host, players } = await arena(2);
    await host.startRound(round(), 50);
    await until(() => players.every((p) => p.current.round?.hosted?.view));
    const turn = stateOf(host).turn;
    const waiting = players.find((p) => p.current.id !== turn) as PlayerSession;
    waiting.act({ type: "move", clip: 0, to: 2, square: 0 });
    await new Promise((r) => setTimeout(r, 150));
    expect(host.current.round?.hosted?.tables[0]?.log.length).toBe(0);
    await host.endRoom();
  }, 30_000);
});
