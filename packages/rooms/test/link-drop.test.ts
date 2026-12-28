import { createBrowserMemory, type StorageLike } from "@getsmartr/memory";
import { expect, it } from "vitest";
import {
  HostSession,
  type LinkListener,
  PlayerSession,
  type RoomConnector,
  type RoundConfig,
} from "../src/index.ts";
import { MemoryNetwork } from "../src/memory.ts";
import { until } from "./helpers.ts";
import { solve } from "./zoo-cards.ts";

// Source: the bug where a Zoo Escape answer sent just as the child's own connection dropped was lost without a word,
// and the same card came back with its box open.

const storage = (): StorageLike => {
  const m = new Map<string, string>();
  return {
    getItem: (k) => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: (k) => void m.delete(k),
    get length() {
      return m.size;
    },
    key: (i) => [...m.keys()][i] ?? null,
  };
};

/** A kid's link that can drop under the next thing they send, which then never arrives. */
function droppable(inner: RoomConnector) {
  const drop = { next: false };
  const connector: RoomConnector = {
    claim: (...a) => inner.claim(...a),
    join: async (code) => {
      const link = await inner.join(code);
      let listener: LinkListener;
      const listen = link.listen.bind(link);
      const send = link.send.bind(link);
      link.listen = (l) => {
        listener = l;
        listen(l);
      };
      link.send = (frame) => {
        if (!drop.next) return send(frame);
        drop.next = false;
        link.close();
        listener.closed("dropped");
      };
      return link;
    },
  };
  return { connector, drop };
}

it("counts a Zoo Escape answer that left as the child's connection dropped, without it being given again", async () => {
  const network = new MemoryNetwork().connector();
  const { connector, drop } = droppable(network);
  const host = await HostSession.create({
    connector: network,
    memory: createBrowserMemory(storage()),
  });
  const kid = await PlayerSession.join({
    connector,
    code: host.code,
    roomKey: host.roomKeyText,
    retryMs: 50,
  });
  await until(() => Object.keys(host.current.players).length === 1);
  host.admitAll();
  await until(() => kid.current.phase === "lobby");
  await host.startRound(
    {
      gameId: "zoo",
      mode: "same-questions",
      skills: ["add.within10"],
      durationMs: 180_000,
    } as RoundConfig,
    300,
  );
  const view = () => kid.current.round?.hosted?.view as { index: number; prompt: string };
  await until(() => !!view()?.prompt && !!kid.current.round?.started);
  drop.next = true;
  kid.act({ index: 0, value: solve(view().prompt) });
  await until(() => kid.current.phase === "connecting");
  await until(() => view().index === 1, 3000);
  expect(view().index).toBe(1);
  await host.endRoom();
});
