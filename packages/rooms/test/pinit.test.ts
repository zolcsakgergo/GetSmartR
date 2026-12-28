import { describe, expect, it } from "vitest";
import { HostSession, PlayerSession, type RoundConfig } from "../src/index.ts";
import { MemoryNetwork } from "../src/memory.ts";
import { playHosted } from "./arena-support.ts";
import { until } from "./helpers.ts";

const round: RoundConfig = {
  gameId: "pinit",
  skills: ["add.within10"],
  mode: "own-level",
  durationMs: 600_000,
};

async function arena(kids: number) {
  const connector = new MemoryNetwork().connector();
  const host = await HostSession.create({ connector, tickMs: 10 });
  const players: PlayerSession[] = [];
  for (let i = 0; i < kids; i++)
    players.push(await PlayerSession.join({ connector, code: host.code }));
  await until(() => Object.keys(host.current.players).length === kids);
  host.admitAll();
  await until(() => players.every((p) => p.current.phase === "lobby"));
  return { host, players };
}

describe("Pin It in a Brain Arena", () => {
  it("scores 30 stars for ten exact pins and ranks a worse kid below", async () => {
    const { host, players } = await arena(2);
    await host.startRound(round, 50);
    await until(() => players.every((p) => p.current.phase === "playing"));
    await playHosted(host, players, "pinit", {
      right: (kid) => kid === players[0],
      ms: 40_000,
    });
    const rows = players[0]?.current.results?.results ?? [];
    const best = rows.find((r) => r.id === players[0]?.current.id);
    const other = rows.find((r) => r.id === players[1]?.current.id);
    expect(best).toMatchObject({ score: 30, unit: "stars", rank: 1 });
    expect(other?.score).toBeLessThan(30);
    expect(other?.rank).toBe(2);
    await host.endRoom();
  }, 60_000);

  it("sends a kid only the current target, never the seed or later targets", async () => {
    const { host, players } = await arena(1);
    await host.startRound(round, 50);
    await until(() => players[0]?.current.round?.hosted?.view != null);
    const view = players[0]?.current.round?.hosted?.view as Record<string, unknown>;
    expect(players[0]?.current.round?.start.seed).toBeUndefined();
    expect(Object.keys(view).sort()).toEqual(["done", "last", "level", "round", "stars", "target"]);
    expect(view.round).toBe(0);
    await host.endRoom();
  }, 20_000);
});
