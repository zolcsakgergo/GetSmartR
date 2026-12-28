import { defaultCatalog, newLearner } from "@getsmartr/core";
import { describe, expect, it } from "vitest";
import { restoreHost, snapshotHost } from "../src/host.ts";
import { HostSession, PlayerSession, type RoundConfig } from "../src/index.ts";
import { MemoryNetwork } from "../src/memory.ts";
import { playHosted, tap } from "./arena-support.ts";
import { until } from "./helpers.ts";

async function arena(kids: number, wire = tap(new MemoryNetwork().connector())) {
  const host = await HostSession.create({ connector: wire.connector, tickMs: 10 });
  const players: PlayerSession[] = [];
  for (let i = 0; i < kids; i++) {
    players.push(
      await PlayerSession.join({
        connector: wire.connector,
        code: host.code,
        ...(i % 2 === 0 ? { roomKey: host.roomKeyText } : {}),
      }),
    );
  }
  await until(() => Object.keys(host.current.players).length === kids);
  host.admitAll();
  await until(() => players.every((p) => p.current.phase === "lobby"));
  return { host, players, wire };
}

const round = (gameId: RoundConfig["gameId"], extra: Partial<RoundConfig> = {}): RoundConfig => ({
  gameId,
  skills: ["add.within10"],
  mode: "own-level",
  durationMs: 60_000,
  ...extra,
});

describe("Hit the Target's view", () => {
  it("shows a kid the tiles and target of the round but never its solution", async () => {
    const { loadGame } = await import("../src/games/index.ts");
    const driver = await loadGame("target");
    const state = driver.init({
      seats: [{ id: "p1", levels: {}, learner: newLearner() }],
      seed: "s",
      catalog: defaultCatalog,
      skills: ["expr.steps"],
      mode: "same-questions",
      levels: {},
      settings: {},
    });
    const view = driver.view(state, "p1");
    expect(JSON.stringify(view)).not.toContain("solution");
    expect(view.step).toMatchObject({ kind: "round", tiles: expect.any(Array) });
  });
});

describe("the five games on the rooms", () => {
  it("runs Maths Fortune to ten rounds for every kid and ranks them by tokens", {
    timeout: 30_000,
  }, async () => {
    const { host, players } = await arena(3);
    await host.startRound(round("fortune"), 50);
    const first = players[0] as PlayerSession;
    await playHosted(host, players, "fortune", { right: (k) => k !== players[2] });
    const results = first.current.results?.results ?? [];
    expect(results.map((r) => r.unit)).toEqual(["tokens", "tokens", "tokens"]);
    expect(results.at(-1)?.id).toBe(players[2]?.current.id);
    expect(results[0]?.score).toBe(100);
    expect(results.at(-1)?.score).toBeLessThan(100);
    expect(results.every((r) => r.tableId !== undefined)).toBe(true);
    // The results carry no game name, so the host keeps which game they are of, through a reload too.
    expect(host.current.lastGameId).toBe("fortune");
    const saved = restoreHost(snapshotHost(host.current), { catalog: defaultCatalog }, Date.now());
    expect(saved.lastGameId).toBe("fortune");
    await host.endRoom();
  });

  it("runs Balance Scales to ten balanced scales and ranks the kid who needed fewer tries first", async () => {
    const { host, players } = await arena(2);
    await host.startRound(round("balance", { settings: { grade: 4 } }), 50);
    await playHosted(host, players, "balance", { right: (k) => k === players[0] });
    const rows = players[0]?.current.results?.results ?? [];
    expect(rows.map((r) => [r.unit, r.score, r.right, r.wrong])).toEqual([
      ["scales", 10, 10, 0],
      ["scales", 10, 10, 10],
    ]);
    expect(rows[0]?.id).toBe(players[0]?.current.id);
    await host.endRoom();
  });

  it("runs Number Pyramid for five towers and counts only the right bricks", {
    timeout: 20_000,
  }, async () => {
    const { host, players } = await arena(2);
    await host.startRound(round("pyramid", { durationMs: 6000 }), 50);
    // The second kid sends a wrong brick every time, so never finishes a tower.
    await playHosted(host, players, "pyramid", { right: (k) => k === players[0] });
    const rows = players[0]?.current.results?.results ?? [];
    const mine = rows.find((r) => r.id === players[0]?.current.id);
    const other = rows.find((r) => r.id === players[1]?.current.id);
    expect(mine?.unit).toBe("points");
    expect(mine?.wrong).toBe(0);
    expect(mine?.score).toBe(mine?.right);
    expect(mine?.score).toBeGreaterThan(5);
    expect(mine?.tiebreak?.order).toBe("lower");
    expect(other?.score).toBe(0);
    expect(other?.wrong).toBeGreaterThan(0);
    await host.endRoom();
  });

  it("runs Archipelago to square 60 and breaks a tie on the squares by the faster clock", async () => {
    const { host, players } = await arena(2);
    await host.startRound(round("archipelago"), 50);
    await playHosted(host, players, "archipelago");
    const rows = players[0]?.current.results?.results ?? [];
    expect(rows.map((r) => [r.unit, r.score])).toEqual([
      ["squares", 60],
      ["squares", 60],
    ]);
    expect(rows.every((r) => r.tiebreak?.order === "lower")).toBe(true);
    await host.endRoom();
  });

  it("runs Maths Detectives missions until the round ends and counts solved missions", async () => {
    const { host, players } = await arena(2);
    await host.startRound(round("detectives", { durationMs: 2500 }), 50);
    await playHosted(host, players, "detectives", { right: (k) => k === players[0] });
    const rows = players[0]?.current.results?.results ?? [];
    expect(rows[0]?.id).toBe(players[0]?.current.id);
    expect(rows[0]?.unit).toBe("missions");
    expect(rows[0]?.score).toBeGreaterThan(0);
    expect(rows[1]?.score).toBe(0);
    await host.endRoom();
  });

  it("runs Hit the Target for two kids, ranking them by stars", async () => {
    const { host, players } = await arena(2);
    await host.startRound(round("target", { durationMs: 120_000 }), 50);
    await playHosted(host, players, "target", { right: (k) => k === players[0] });
    const rows = players[0]?.current.results?.results ?? [];
    expect(rows.map((r) => [r.id, r.unit, r.score])).toEqual([
      [players[0]?.current.id, "stars", 15],
      [players[1]?.current.id, "stars", expect.any(Number)],
    ]);
    expect(rows[0]?.right).toBe(5);
    await host.endRoom();
  });

  it("runs a Conquest table of three through all fifteen rounds", async () => {
    const { host, players } = await arena(3);
    await host.startRound(round("conquest", { durationMs: 120_000 }), 50);
    await playHosted(host, players, "conquest", { ms: 40_000 });
    const rows = players[0]?.current.results?.results ?? [];
    expect(rows).toHaveLength(3);
    expect(new Set(rows.map((r) => r.tableId)).size).toBe(1);
    expect(rows.every((r) => r.unit === "points" && r.tiebreak?.order === "higher")).toBe(true);
    expect(rows.some((r) => r.score > 3)).toBe(true);
    await host.endRoom();
  }, 60_000);

  it("runs Maths Tricks with two tables when five kids play, each table ranking its own seats", async () => {
    const { host, players } = await arena(5);
    await host.startRound(round("tricks", { durationMs: 120_000 }), 50);
    await playHosted(host, players, "tricks", { ms: 40_000 });
    const rows = players[0]?.current.results?.results ?? [];
    expect(rows).toHaveLength(5);
    expect(rows.every((r) => r.unit === "cards")).toBe(true);
    const tables = new Map<string, number[]>();
    for (const r of rows)
      tables.set(r.tableId as string, [
        ...(tables.get(r.tableId as string) ?? []),
        r.tableRank as number,
      ]);
    expect([...tables.values()].map((v) => v.length).sort()).toEqual([2, 3]);
    for (const ranks of tables.values()) expect(Math.min(...ranks)).toBe(1);
    await host.endRoom();
  }, 60_000);
});
