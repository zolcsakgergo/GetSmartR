import { describe, expect, it } from "vitest";
import { HostSession, PlayerSession, type RoundConfig } from "../src/index.ts";
import { MemoryNetwork } from "../src/memory.ts";
import { playHosted } from "./arena-support.ts";
import { until } from "./helpers.ts";

/** Source: GETS-32's Maths Bingo, Brain Arenas first: each kid taps the called answer on their own card. */
describe("Maths Bingo in a Brain Arena", () => {
  it("runs 16 calls for each kid, scores marks and lines, and never sends the called answer", {
    timeout: 30_000,
  }, async () => {
    const connector = new MemoryNetwork().connector();
    const host = await HostSession.create({ connector, tickMs: 10 });
    const kids: PlayerSession[] = [];
    for (let i = 0; i < 2; i++)
      kids.push(
        await PlayerSession.join({ connector, code: host.code, roomKey: host.roomKeyText }),
      );
    await until(() => Object.keys(host.current.players).length === 2);
    host.admitAll();
    await until(() => kids.every((k) => k.current.phase === "lobby"));
    const config: RoundConfig = {
      gameId: "bingo",
      skills: ["add.within100.carry"],
      mode: "same-questions",
      durationMs: 180_000,
    };
    await host.startRound(config, 50);
    await until(() => kids.every((k) => k.current.round?.hosted?.view));
    const view = kids[0]?.current.round?.hosted?.view as Record<string, unknown>;
    expect((view.card as number[]).length).toBe(16);
    expect(JSON.stringify(view.call)).not.toContain('"answer"');
    await playHosted(host, kids, "bingo", { right: (k) => k === kids[0] });
    const rows = kids[0]?.current.results?.results ?? [];
    expect(rows.map((r) => [r.id === kids[0]?.current.id, r.unit, r.score])).toEqual([
      [true, "points", 46],
      [false, "points", 0],
    ]);
    await host.endRoom();
  });
});
