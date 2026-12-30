import { createBrowserMemory, type StorageLike } from "@getsmartr/memory";
import { afterEach, describe, expect, it } from "vitest";
import {
  ConnectError,
  HostSession,
  type LinkListener,
  PlayerSession,
  type RoomConnector,
  type RoomLink,
  type RoundConfig,
} from "../src/index.ts";
import { MemoryNetwork } from "../src/memory.ts";
import { roundStartMsg } from "../src/protocol.ts";
import { correct, until } from "./helpers.ts";

// Source: the whole-app usability findings on coming back to an arena. A child who reloaded or dropped out sat out the
// round and lost the results; a teacher offline for a minute and a half lost the class; a child offline for over two
// minutes, or who left and joined again, was lost or became a second child.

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

/** One device's way to the relay, which can lose its network: the open link drops and new ones fail until it is back. */
function device(inner: RoomConnector) {
  const net = { down: false, refused: 0 };
  let cut = () => {};
  const open = async (make: () => Promise<RoomLink>) => {
    if (net.down) {
      net.refused++;
      throw new ConnectError("unreachable");
    }
    const link = await make();
    const listen = link.listen.bind(link);
    link.listen = (listener: LinkListener) => {
      cut = () => {
        link.close();
        listener.closed("dropped");
      };
      listen(listener);
    };
    return link;
  };
  const connector: RoomConnector = {
    claim: (...a) => open(() => inner.claim(...a)),
    join: (code) => open(() => inner.join(code)),
  };
  return {
    connector,
    net,
    drop: () => {
      net.down = true;
      cut();
    },
  };
}

const SPRINT: RoundConfig = {
  gameId: "sprint",
  skills: ["add.within10"],
  mode: "own-level",
  durationMs: 60_000,
};

let rooms: HostSession[] = [];
afterEach(async () => {
  for (const host of rooms) await host.endRoom();
  rooms = [];
});

async function arena() {
  const network = new MemoryNetwork().connector();
  const teacher = device(network);
  const host = await HostSession.create({ connector: teacher.connector, tickMs: 20, retryMs: 2 });
  rooms.push(host);
  return { network, teacher, host };
}

/** A child's tab: what it remembers outlives the page, so `open` again is a reload. */
function child(host: HostSession, network: RoomConnector) {
  const memory = createBrowserMemory(storage());
  const dev = device(network);
  return {
    ...dev,
    memory,
    open: () =>
      PlayerSession.join({
        connector: dev.connector,
        code: host.code,
        roomKey: host.roomKeyText,
        memory,
        retryMs: 2,
      }),
  };
}

const seated = (host: HostSession) => Object.values(host.current.players);
const answered = (host: HostSession, id: string | null) =>
  host.current.round?.log[id as string]?.length ?? 0;

async function answer(kid: PlayerSession, host: HostSession, times: number): Promise<void> {
  // As long as the other waits on a class of forty: every child's answer can be in flight at once.
  const ms = 15_000;
  for (let i = 0; i < times; i++) {
    const before = answered(host, kid.current.id);
    await until(() => !!kid.current.round?.started && !!kid.current.round.question, ms);
    const question = kid.current.round?.question;
    if (!question) throw new Error("No question to answer");
    kid.answer(correct(question.answer));
    await until(() => answered(host, kid.current.id) === before + 1, ms);
    // The pause after an answer, in which the next one is not taken.
    await new Promise((r) => setTimeout(r, 350));
  }
}

describe("a child coming back to a round they run themselves", { timeout: 30_000 }, () => {
  it("carries on after a reload with the answers, score and question they had", async () => {
    const { network, host } = await arena();
    const tab = child(host, network);
    const before = await tab.open();
    await until(() => seated(host).length === 1);
    host.admitAll();
    await until(() => before.current.phase === "lobby");
    await host.startRound({ ...SPRINT }, 100);
    await answer(before, host, 3);
    const id = before.current.id;
    const question = before.current.round?.question;
    before.detach();

    const after = await tab.open();
    await until(() => after.current.phase === "playing");
    expect(after.current.id).toBe(id);
    expect(seated(host)).toHaveLength(1);
    // The host's own record of the game is what the class screen ranks.
    const tally = (g?: { index: number; score: number; right: number; streak: number } | null) =>
      g && { index: g.index, score: g.score, right: g.right, streak: g.streak };
    expect(tally(after.current.round?.game)).toEqual(
      tally(host.current.round?.games[id as string]),
    );
    expect(after.current.round?.game?.right).toBe(3);
    await until(() => !!after.current.round?.question);
    expect(after.current.round?.question).toEqual(question);
    await answer(after, host, 1);
    expect(answered(host, id)).toBe(4);
  });

  it("is shown the sticker the class sees, though the tab picked another before coming back", async () => {
    const { network, host } = await arena();
    const tab = child(host, network);
    const before = await tab.open();
    await until(() => seated(host).length === 1);
    host.admitAll();
    await until(() => before.current.phase === "lobby");
    before.detach();
    const seat = seated(host)[0];
    // What changing the language or the die on Home leaves in the tab.
    const other =
      seat?.avatar === "🦊"
        ? { name: "Wise Koala", avatar: "🐨" }
        : { name: "Calm Fox", avatar: "🦊" };
    tab.memory.set("name", other.name);
    tab.memory.set("avatar", other.avatar);

    const after = await tab.open();
    await until(() => after.current.identity.avatar === seat?.avatar);
    expect(after.current.nickname).toBe(seat?.nickname);
    // The next reload starts from the same pair.
    await until(() => tab.memory.get("avatar") === seat?.avatar);
    expect(tab.memory.get("name")).toBe(seat?.nickname);
  });

  it("gets the results of a round that ended while their page was away", async () => {
    const { network, host } = await arena();
    const tab = child(host, network);
    const before = await tab.open();
    await until(() => seated(host).length === 1);
    host.admitAll();
    await until(() => before.current.phase === "lobby");
    await host.startRound({ ...SPRINT, durationMs: 3000 }, 100);
    await answer(before, host, 1);
    before.detach();
    await until(() => host.current.phase === "results", 8000);

    const after = await tab.open();
    await until(() => after.current.phase === "results");
    const own = after.current.results?.results.find((r) => r.id === after.current.id);
    expect(own?.right).toBe(1);
    expect(own?.levels).toBeDefined();
  });

  it("brings a whole class of forty back at once without the relay dropping the teacher", async () => {
    const { network, host } = await arena();
    const tabs = Array.from({ length: 40 }, () => child(host, network));
    const kids = await Promise.all(tabs.map((t) => t.open()));
    await until(() => seated(host).length === 40, 15_000);
    host.admitAll();
    await until(() => kids.every((k) => k.current.phase === "lobby"), 15_000);
    await host.startRound({ ...SPRINT }, 100);
    await until(() => kids.every((k) => !!k.current.round?.started), 15_000);
    for (const kid of kids) kid.detach();
    await until(() => seated(host).every((p) => p.slot === null), 15_000);

    const back = await Promise.all(tabs.map((t) => t.open()));
    await until(() => back.every((k) => k.current.phase === "playing"), 20_000);
    expect(seated(host)).toHaveLength(40);
    expect(host.linkDown).toBe(false);
  }, 60_000);
});

describe("a teacher dropping while a whole class plays", { timeout: 60_000 }, () => {
  it("takes back the same round with every seat, and the one child who went meanwhile marked away", async () => {
    const { network, teacher, host } = await arena();
    const tabs = Array.from({ length: 40 }, () => child(host, network));
    const kids = await Promise.all(tabs.map((t) => t.open()));
    await until(() => seated(host).length === 40, 15_000);
    host.admitAll();
    await until(() => kids.every((k) => k.current.phase === "lobby"), 15_000);
    await host.startRound({ ...SPRINT }, 100);
    await until(() => kids.every((k) => !!k.current.round?.started), 15_000);
    const roundId = host.current.round?.roundId;
    const [goes, ...stay] = kids as [PlayerSession, ...PlayerSession[]];

    teacher.drop();
    goes.detach();
    await until(() => teacher.net.refused > 0);
    teacher.net.down = false;
    await until(() => !host.linkDown, 15_000);
    let droppedAgain = false;
    host.subscribe(() => {
      droppedAgain ||= host.linkDown;
    });

    await until(() => host.current.players[goes.current.id as string]?.slot === null);
    expect(host.current.phase).toBe("round");
    expect(host.current.round?.roundId).toBe(roundId);
    expect(seated(host)).toHaveLength(40);
    expect(seated(host).filter((p) => p.slot === null)).toHaveLength(1);
    await Promise.all(stay.map((kid) => answer(kid, host, 1)));
    expect(droppedAgain).toBe(false);
  });
});

describe("a child whose own network is gone for a long time", { timeout: 30_000 }, () => {
  it("keeps trying and comes back as the same child", async () => {
    const { network, host } = await arena();
    const tab = child(host, network);
    const kid = await tab.open();
    await until(() => seated(host).length === 1);
    host.admitAll();
    await until(() => kid.current.phase === "lobby");
    const id = kid.current.id;

    tab.drop();
    // Well past the thirty tries that used to end the arena for this child.
    await until(() => tab.net.refused > 40 || kid.current.phase === "ended", 10_000);
    expect(kid.current.phase).toBe("connecting");
    tab.net.down = false;
    await until(() => kid.current.phase === "lobby");
    expect(kid.current.id).toBe(id);
    expect(seated(host)).toHaveLength(1);
  });

  it("comes back as the same child after leaving and joining again", async () => {
    const { network, host } = await arena();
    const tab = child(host, network);
    const kid = await tab.open();
    await until(() => seated(host).length === 1);
    host.admitAll();
    await until(() => kid.current.phase === "lobby");
    const id = kid.current.id;
    const name = seated(host)[0]?.nickname;
    expect(name).toBeTruthy();
    kid.leave();
    await until(() => seated(host)[0]?.slot === null);

    const again = await tab.open();
    await until(() => again.current.phase === "lobby");
    expect(again.current.id).toBe(id);
    expect(seated(host).map((p) => p.nickname)).toEqual([name]);
  });
});

describe("a teacher whose connection drops", { timeout: 30_000 }, () => {
  it("is told, keeps the room past the old give-up, and marks who went meanwhile as away", async () => {
    const { network, teacher, host } = await arena();
    const stays = await child(host, network).open();
    const goes = await child(host, network).open();
    await until(() => seated(host).length === 2);
    host.admitAll();
    await until(() => stays.current.phase === "lobby" && goes.current.phase === "lobby");

    teacher.drop();
    goes.detach();
    // Well past the twenty tries that used to close the arena.
    await until(() => teacher.net.refused > 30 || host.current.phase === "closed", 10_000);
    expect(host.current.phase).toBe("lobby");
    expect(host.linkDown).toBe(true);
    teacher.net.down = false;
    await until(() => !host.linkDown);
    expect(host.lost).toBe(false);
    expect(host.current.players[goes.current.id as string]?.slot).toBeNull();
    expect(host.current.players[stays.current.id as string]?.slot).not.toBeNull();
    await host.startRound({ ...SPRINT }, 100);
    await until(() => !!stays.current.round?.started);
  });
});

describe("the answers a returning child is sent", () => {
  it("are refused whole unless every row is an answer with its two times", () => {
    const takes = (row: unknown) =>
      roundStartMsg.safeParse({
        type: "roundStart",
        roundId: 1,
        gameId: SPRINT.gameId,
        skills: SPRINT.skills,
        mode: SPRINT.mode,
        startAt: 0,
        durationMs: SPRINT.durationMs,
        levels: {},
        done: [row],
      }).success;
    expect(takes({ v: 7, s: 1200, r: 1150 })).toBe(true);
    for (const row of [
      [],
      { v: 7, s: 1200 },
      { v: 7, s: "1200", r: 1150 },
      { v: 7, s: -1, r: 1150 },
      { v: 7, s: 1200, r: 12.5 },
    ])
      expect(takes(row), JSON.stringify(row)).toBe(false);
  });
});
