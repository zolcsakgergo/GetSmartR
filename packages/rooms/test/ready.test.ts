import { describe, expect, it } from "vitest";
import { HostSession, PlayerSession, type RoundConfig } from "../src/index.ts";
import { MemoryNetwork } from "../src/memory.ts";
import { until } from "./helpers.ts";

/**
 * The approved loading plan: the teacher's device asks the class to get ready, one countdown starts once the racers
 * are ready, stale readiness is dropped, and a child who is left out waits for the next round.
 */

const SPRINT: RoundConfig = {
  gameId: "sprint",
  skills: ["add.within10"],
  mode: "same-questions",
  durationMs: 1500,
};

/** A child whose page is ready only when `arrive` is called. */
async function child(host: HostSession, net: MemoryNetwork) {
  const asked: { gameId: string; n: number }[] = [];
  let arrive = () => {};
  const session = await PlayerSession.join({
    connector: net.connector(),
    code: host.code,
    roomKey: host.roomKeyText,
    prepare: (gameId, n) => {
      asked.push({ gameId, n });
      return new Promise<void>((done) => {
        arrive = done;
      });
    },
  });
  return { session, asked, arrive: () => arrive() };
}

async function classOfTwo() {
  const net = new MemoryNetwork();
  const host = await HostSession.create({ connector: net.connector(), tickMs: 20 });
  const fast = await child(host, net);
  const slow = await child(host, net);
  await until(() => Object.keys(host.current.players).length === 2);
  host.admitAll();
  await until(() => fast.session.current.lobby.length === 2);
  return { net, host, fast, slow };
}

describe("getting a class ready", () => {
  it("counts a child only once their page has what the named game needs", async () => {
    const { host, fast, slow } = await classOfTwo();
    host.prepare("sprint", true);
    await until(() => fast.asked.length === 1 && slow.asked.length === 1);
    expect(fast.asked[0]).toEqual({ gameId: "sprint", n: 1 });
    // Both pages have answered that they are fetching, and neither is ready.
    await until(() => host.answered(true).length === 2);
    expect(host.answered()).toEqual([]);
    fast.arrive();
    await until(() => host.answered().length > 0);
    expect(host.answered()).toEqual([fast.session.current.id]);
    slow.arrive();
    await until(() => host.answered().length === 2);
    await host.endRoom();
  });

  it("drops an answer to a start that has since been replaced", async () => {
    const { host, fast, slow } = await classOfTwo();
    host.prepare("sprint", true);
    await until(() => fast.asked.length === 1);
    host.prepare("zoo", true);
    // The first start's download lands before the page has heard of the second.
    fast.arrive();
    await until(() => fast.asked.length === 2 && slow.asked.length === 2);
    slow.arrive();
    await until(() => host.answered().length > 0);
    expect(host.answered()).toEqual([slow.session.current.id]);
    await host.endRoom();
  });

  it("asks a child who is let in later, so they are waited for too", async () => {
    const { net, host } = await classOfTwo();
    host.prepare("sprint", true);
    const third = await child(host, net);
    await until(() => Object.keys(host.current.players).length === 3);
    host.admitAll();
    await until(() => third.asked.length === 1);
    expect(third.asked[0]).toEqual({ gameId: "sprint", n: 1 });
    await host.endRoom();
  });

  it("starts without a child who is not ready, who is told a round runs and plays the next", async () => {
    const { host, fast, slow } = await classOfTwo();
    host.prepare("sprint", true);
    await until(() => fast.asked.length === 1);
    fast.arrive();
    await until(() => host.answered().length === 1);
    await host.startRound(SPRINT, 50, host.answered());
    expect(host.current.round?.participants).toEqual([fast.session.current.id]);
    await until(() => slow.session.current.running === true);
    expect(slow.session.current.phase).toBe("lobby");
    await until(() => fast.session.current.phase === "results", 8000);
    host.backToLobby();
    await host.startRound(SPRINT, 50);
    await until(() => slow.session.current.phase === "playing");
    await host.endRoom();
  });
});
