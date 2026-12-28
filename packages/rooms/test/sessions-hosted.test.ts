import type { DetectiveState } from "@getsmartr/core";
import { createBrowserMemory, type StorageLike } from "@getsmartr/memory";
import { describe, expect, it } from "vitest";
import { PACK_LEVELS } from "../src/games/common.ts";
import { HostSession, PlayerSession, type RoomConnector, type RoundConfig } from "../src/index.ts";
import { MemoryNetwork } from "../src/memory.ts";
import { nextAction } from "./arena-support.ts";
import { until } from "./helpers.ts";

/**
 * The host's printed packs and Detectives controls, driven through the real host and kid sessions, so what is
 * asserted is what each kid's screen receives. Source: the approved plan's printed packs the host picks, own
 * level or the same questions for all, and Detectives with any starting mission and optional HQ checks.
 */

type Levels = Record<string, number>;
type Game = RoundConfig["gameId"];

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

async function lobby(levels: Levels[], connector: RoomConnector = new MemoryNetwork().connector()) {
  const host = await HostSession.create({
    connector,
    tickMs: 10,
    memory: createBrowserMemory(storage()),
  });
  const kids: PlayerSession[] = [];
  for (const [i, l] of levels.entries())
    kids.push(
      await PlayerSession.join({
        connector,
        code: host.code,
        levels: l,
        ...(i % 2 === 0 ? { roomKey: host.roomKeyText } : {}),
      }),
    );
  await until(() => Object.keys(host.current.players).length === levels.length);
  host.admitAll();
  await until(() => kids.every((k) => k.current.phase === "lobby"));
  return { host, kids, connector };
}

const config = (
  gameId: Game,
  settings: RoundConfig["settings"],
  extra: Partial<RoundConfig> = {},
) =>
  ({
    gameId,
    skills: ["expr.target"],
    mode: "same-questions",
    durationMs: 60_000,
    settings,
    ...extra,
  }) as RoundConfig;

/** What a kid's own screen holds for the round: the view the host sealed to them. */
const screen = (k: PlayerSession) => JSON.stringify(k.current.round?.hosted?.view ?? null);
const viewOf = (k: PlayerSession) =>
  (k.current.round?.hosted?.view ?? {}) as Record<string, unknown>;

/** Each game shows its first printed card at once or after one opening move, which is made as the kid would. */
const opening: Partial<Record<Game, Record<string, unknown>>> = {
  fortune: { kind: "choose", risk: "medium" },
  archipelago: { kind: "roll" },
  conquest: { type: "choose", difficulty: "easy" },
};

async function showCard(game: Game, kids: PlayerSession[], mark: string) {
  const move = opening[game];
  await until(() => kids.every((k) => k.current.round?.hosted?.view));
  if (move) {
    await new Promise((r) => setTimeout(r, 300));
    for (const k of kids) k.act(move);
  }
  await until(() =>
    kids.every((k) => screen(k).includes(mark) || (!move && screen(k).length > 20)),
  );
}

const GAMES: [Game, string, string][] = [
  ["fortune", "VIOLET", "VIOLET • "],
  ["archipelago", "BLUE", '"id":"B'],
  ["detectives", "GOLD", "MISSION 01 • GOLD"],
  ["conquest", "TURQUOISE", "TURQUOISE • "],
  ["tricks", "AMBER", "AMBER "],
];

describe("host-picked printed packs, as each kid's screen receives them", () => {
  it.each(GAMES)(
    "%s: every kid gets the host's %s pack, and generated play stays the default",
    {
      timeout: 20_000,
    },
    async (game, pack, mark) => {
      const printed = await lobby([{}, {}]);
      await printed.host.startRound(config(game, { source: "printed", pack }), 50);
      await showCard(game, printed.kids, mark);
      for (const k of printed.kids) expect(screen(k)).toContain(mark);
      await printed.host.endRoom();

      const generated = await lobby([{}, {}]);
      await generated.host.startRound(config(game, undefined), 50);
      await until(() => generated.kids.every((k) => k.current.round?.hosted?.view));
      if (opening[game]) {
        await new Promise((r) => setTimeout(r, 300));
        for (const k of generated.kids) k.act(opening[game] as Record<string, unknown>);
        await until(() => generated.kids.every((k) => (k.current.round?.hosted?.ack ?? 0) >= 1));
      }
      for (const k of generated.kids) expect(screen(k)).not.toContain(mark);
      await generated.host.endRoom();
    },
  );

  // [game, host's pack, rating skill, low and high rating, what each kid's first card must carry]
  const OWN: [Game, string, string, number, number, string, string][] = [
    ["fortune", "CORAL", "expr.steps", 0, 3, "CORAL • ", "CRIMSON • "],
    ["archipelago", "BLUE", "expr.steps", 1, 3, '"id":"P', '"id":"G'],
    ["detectives", "RED", "expr.target", 1, 3, "MISSION 01 • RED", "MISSION 01 • GOLD"],
    ["conquest", "ORANGE", "expr.steps", 0, 4, "ORANGE • ", "AZURE • "],
  ];
  it.each(OWN)(
    "%s: own-level play gives each kid the pack made for their rating",
    {
      timeout: 20_000,
    },
    async (game, pack, skill, low, high, lowMark, highMark) => {
      const { host, kids } = await lobby([{ [skill]: low }, { [skill]: high }]);
      await host.startRound(
        config(game, { source: "printed", pack }, { mode: "own-level", skills: [skill] }),
        50,
      );
      await until(() => kids.every((k) => k.current.round?.hosted?.view));
      const move = opening[game];
      if (move) {
        await new Promise((r) => setTimeout(r, 300));
        for (const k of kids) k.act(move);
      }
      const [a, b] = kids as [PlayerSession, PlayerSession];
      await until(() => screen(a).includes(lowMark) && screen(b).includes(highMark));
      expect(screen(a)).not.toContain(highMark);
      expect(screen(b)).not.toContain(lowMark);
      await host.endRoom();
    },
  );

  it("own-level play hands each kid the pack made for their rating, and keeps it through a host reload", {
    timeout: 20_000,
  }, async () => {
    const { host, kids, connector } = await lobby([{ "expr.target": 1 }, { "expr.target": 3 }]);
    await host.startRound(
      config("tricks", { source: "printed", pack: "AMBER" }, { mode: "own-level" }),
      50,
    );
    await until(() => kids.every((k) => viewOf(k).hand !== undefined));
    const packOf = (k: PlayerSession) => {
      const hand = viewOf(k).hand as { id: string }[];
      return [...new Set(hand.map((c) => c.id.split(" ")[0] as string))];
    };
    const levelOf = (k: PlayerSession) =>
      packOf(k).map((p) => PACK_LEVELS.tricks[p as keyof typeof PACK_LEVELS.tricks]);
    expect(levelOf(kids[0] as PlayerSession)).toEqual([1]);
    expect(levelOf(kids[1] as PlayerSession)).toEqual([3]);
    const before = kids.map((k) =>
      JSON.stringify((viewOf(k).hand as { id: string }[]).map((c) => c.id)),
    );

    const viewsBefore = kids.map((k) => viewOf(k));
    // The snapshot is taken as the tab would keep it, then the host comes back from it.
    const memory = (host as unknown as { opts: { memory: ReturnType<typeof createBrowserMemory> } })
      .opts.memory;
    await new Promise((r) => setTimeout(r, 400));
    host.detach();
    const again = await HostSession.resume({ connector, memory, tickMs: 10 });
    expect(again).not.toBeNull();
    // A kid keeps the view it had until the restored host sends a new one, so wait for the replacement object.
    await until(
      () => kids.every((k, i) => k.current.hostAway === false && viewOf(k) !== viewsBefore[i]),
      8000,
    );
    expect(
      kids.map((k) => JSON.stringify((viewOf(k).hand as { id: string }[]).map((c) => c.id))),
    ).toEqual(before);
    expect(levelOf(kids[0] as PlayerSession)).toEqual([1]);
    expect(levelOf(kids[1] as PlayerSession)).toEqual([3]);
    await again?.endRoom();
  });

  // Source: the approved knockout's Stop control ends it, also while the next round's code is still loading.
  it("starts no round that was stopped while its game was loading", async () => {
    const { host } = await lobby([{}, {}]);
    const starting = host.startRound(config("tricks", undefined), 50);
    host.backToLobby();
    await starting;
    expect(host.current.phase).toBe("lobby");
    await host.endRoom();
  });

  it("refuses a pack no game offers and starts no round", async () => {
    const { host } = await lobby([{}, {}]);
    await expect(
      (async () => host.startRound(config("tricks", { source: "printed", pack: "NOPE" }), 50))(),
    ).rejects.toThrow(/pack/);
    expect(host.current.phase).toBe("lobby");
    await host.endRoom();
  });
});

describe("the host's own board for a table round", () => {
  it("lists every seated kid in the game's own unit, and still does after the host reloads", {
    timeout: 20_000,
  }, async () => {
    const { host, kids, connector } = await lobby([{ "expr.target": 2 }, { "expr.target": 2 }]);
    await host.startRound(config("archipelago", { source: "printed", pack: "BLUE" }), 50);
    await until(() => kids.every((k) => viewOf(k).hand !== undefined || screen(k).length > 20));
    const seen = (b: typeof host.board) => b.map((r) => [r.nickname, r.unit]).sort();
    const expected = kids.map((k) => [k.current.nickname, "squares"]).sort();
    expect(seen(host.board)).toEqual(expected);
    const memory = (host as unknown as { opts: { memory: ReturnType<typeof createBrowserMemory> } })
      .opts.memory;
    await new Promise((r) => setTimeout(r, 400));
    host.detach();
    const again = await HostSession.resume({ connector, memory, tickMs: 10 });
    expect(again).not.toBeNull();
    expect(seen(again?.board ?? [])).toEqual(expected);
    await again?.endRoom();
  });
});

describe("Detectives host controls through the sessions", () => {
  it("starts at the chosen mission, holds a solved one for the host, and takes the approval only from the host", {
    timeout: 20_000,
  }, async () => {
    const { host, kids } = await lobby([{}, {}]);
    await host.startRound(config("detectives", { hostCheck: true, mission: 2 }), 50);
    const kid = kids[0] as PlayerSession;
    await until(() => viewOf(kid).mission !== undefined);
    expect(viewOf(kid).mission).toBe(2);

    await new Promise((r) => setTimeout(r, 300));
    const id = kid.current.id as string;
    const table = host.current.round?.hosted?.tables.find((t) => t.seats.includes(id));
    kid.act(nextAction("detectives", table?.state, id) as Record<string, unknown>);
    await until(() => viewOf(kid).phase === "host-check");

    kid.act({ kind: "approve" });
    // The kid's schema has no approve, so the host drops it without a reply; give it time to arrive.
    await new Promise((r) => setTimeout(r, 500));
    expect(viewOf(kid).phase).toBe("host-check");
    const held = host.current.round?.hosted?.tables.find((t) => t.seats.includes(id));
    expect((held?.state as DetectiveState | undefined)?.phase).toBe("host-check");

    host.hostAction(id);
    await until(() => viewOf(kid).phase !== "host-check");
    await host.endRoom();
  });

  it.each([0, 11, 2.5])("refuses mission %s and starts no round", async (mission) => {
    const { host } = await lobby([{}, {}]);
    await expect(
      (async () => host.startRound(config("detectives", { mission }), 50))(),
    ).rejects.toThrow("Unknown mission");
    expect(host.current.phase).toBe("lobby");
    await host.endRoom();
  });
});
