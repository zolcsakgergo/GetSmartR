import { createBrowserMemory, type StorageLike } from "@getsmartr/memory";
import { HostSession, PlayerSession, type PlayerState, type RoundConfig } from "@getsmartr/rooms";
import { MemoryNetwork } from "@getsmartr/rooms/memory";
import { describe, expect, it, vi } from "vitest";
import { until } from "../../../packages/rooms/test/helpers.ts";
import { solve } from "../../../packages/rooms/test/zoo-cards.ts";

// Source: the bug where a child's answer, given just as the teacher's reloaded page came back, was lost without a
// word, so the card stayed.

// Shark Nap's board reads the page's address as it loads, and the games it offers next read its width.
vi.hoisted(() => {
  vi.stubGlobal("location", new URL("https://getsmartr.test/"));
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});
const { napRound } = await import("../src/app/nap.ts");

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

const view = (s: PlayerState) =>
  s.round?.hosted?.view as { prompt: string; n?: number; index?: number };

const games = [
  {
    gameId: "zoo",
    // The Zoo Escape board's own lock: it lives inside the board, which needs a page.
    locked: (s: PlayerState) => {
      const h = s.round?.hosted;
      return !h || h.ack < h.seq || !!h.resync || !!s.hostAway;
    },
    answer: (s: PlayerState) => ({ index: view(s).index, value: solve(view(s).prompt) }),
    answered: (s: PlayerState) => view(s).index,
  },
  {
    gameId: "nap",
    locked: (s: PlayerState) => !!napRound(s)?.waiting,
    answer: (s: PlayerState) => ({ n: view(s).n, value: solve(`${view(s).prompt} = ?`) }),
    answered: (s: PlayerState) => view(s).n,
  },
];

describe.each(games)("$gameId: the teacher reloads", ({ gameId, locked, answer, answered }) => {
  it.each([
    ["before the round's first save", 0],
    ["after the round's first save", 700],
  ])("%s, and the child's answer at the moment the box unlocks counts", async (_n, wait) => {
    const connector = new MemoryNetwork().connector();
    const memory = createBrowserMemory(storage());
    const host = await HostSession.create({ connector, memory });
    const kid = await PlayerSession.join({ connector, code: host.code, roomKey: host.roomKeyText });
    await until(() => Object.keys(host.current.players).length === 1);
    host.admitAll();
    await until(() => kid.current.phase === "lobby");
    await host.startRound(
      {
        gameId,
        mode: "same-questions",
        skills: ["add.within10"],
        durationMs: 180_000,
      } as RoundConfig,
      300,
    );
    await until(() => !!view(kid.current)?.prompt && !!kid.current.round?.started);
    const first = answered(kid.current);
    await new Promise((r) => setTimeout(r, wait));
    host.detach();
    await until(() => kid.current.hostAway);
    let sent = false;
    const stop = kid.subscribe((s) => {
      if (sent || locked(s)) return;
      sent = true;
      const move = answer(s);
      queueMicrotask(() => kid.act(move));
    });
    const again = await HostSession.resume({ connector, memory });
    try {
      await until(() => answered(kid.current) !== first, 2000);
    } finally {
      stop();
      await again?.endRoom();
    }
    expect(sent).toBe(true);
  });
});
