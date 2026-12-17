import { describe, expect, it } from "vitest";
import { HostSession, MemoryNetwork, PlayerSession, type RoundConfig } from "../src/index.ts";
import { autoplay, until } from "./helpers.ts";

const SPRINT: RoundConfig = {
  gameId: "sprint",
  skills: ["add.within10"],
  mode: "own-level",
  durationMs: 1500,
};

describe("a room on the in-memory relay", () => {
  it("lets kids in by link and by code, then runs a round with the same board everywhere", async () => {
    const net = new MemoryNetwork();
    const connector = net.connector();
    const host = await HostSession.create({ connector, tickMs: 20 });
    const byLink = await PlayerSession.join({ connector, code: host.code, roomKey: host.roomKeyText });
    const byCode = await PlayerSession.join({ connector, code: host.code.toLowerCase() });
    await until(() => Object.keys(host.current.players).length === 2);
    expect(Object.values(host.current.players).every((p) => !p.admitted)).toBe(true);
    host.admitAll();
    await until(() => byLink.current.phase === "lobby" && byCode.current.phase === "lobby");
    expect(byCode.current.lobby).toHaveLength(2);

    host.startRound({ ...SPRINT }, 100);
    const stops = [autoplay(byLink), autoplay(byCode, { wrong: true })];
    await until(() => byLink.current.phase === "results" && byCode.current.phase === "results", 8000);
    stops.forEach((s) => s());

    const a = byLink.current.results;
    const b = byCode.current.results;
    expect(a).toEqual(b);
    expect(a?.results[0]?.rank).toBe(1);
    expect(a?.results[0]?.score).toBeGreaterThan(0);
    expect(a?.results[1]?.score).toBe(0);
    expect(host.current.phase).toBe("results");
    host.backToLobby();
    await until(() => byLink.current.phase === "lobby");
    await host.endRoom();
    await until(() => byLink.current.phase === "ended");
    expect(byLink.current.endedReason).toBe("host-ended");
    expect(net.hub(host.code)).toBeUndefined();
  });
});
