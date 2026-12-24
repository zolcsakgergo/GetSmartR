import { defaultCatalog } from "@getsmartr/core";
import {
  COUNTDOWN_MS,
  type HostEvent,
  hostReduce,
  loadGame,
  newHostState,
  PROTOCOL_VERSION,
  type RoundConfig,
  restoreHost,
  snapshotHost,
} from "@getsmartr/rooms";
import { expect, it } from "vitest";
import { solve } from "../../../packages/rooms/test/zoo-cards.ts";
import { cupNext, cupPlaces, cupRounds } from "../src/app/zoo-cup.ts";

/**
 * Source: the approved knockout rule. Half of those still in go through, rounded up, and five or fewer race a final;
 * the finish closes when the places are taken or at 5:00, places left going to the furthest along and ties to whoever
 * reached that pace first; children who are out race on for their own place; late joiners race for their own place, in the
 * round already under way; a
 * child who drops out and returns keeps their spot; the rounds survive a reload of the teacher's page. The finish
 * closes on the move that takes the last place.
 */

const zoo = await loadGame("zoo");
const ctx = { catalog: defaultCatalog, games: { zoo } };
const ROUND = 300_000;

function room(children: number) {
  let s = newHostState("ABC234");
  let now = 0;
  /** What the teacher's tab holds: the room as it was at the last move that asked to be saved. */
  let saved = snapshotHost(s);
  const run = (e: HostEvent) => {
    const step = hostReduce(s, e, ctx);
    s = step.state;
    if (step.effects.some((x) => x.type === "persist")) saved = snapshotHost(s);
  };
  const knock = (slot: number) =>
    run({
      type: "knock",
      slot,
      now,
      hello: {
        type: "hello",
        protocol: PROTOCOL_VERSION,
        avatar: "🐼",
        nickname: "Swift Panda",
        token: `seat-${slot}`,
        levels: {},
      },
    });
  const seqs = new Map<number, number>();
  const slots = Array.from({ length: children }, (_, i) => i + 1);
  for (const slot of slots) knock(slot);
  run({ type: "admitAll", now });

  const start = (config: RoundConfig) => {
    now += 20_000;
    seqs.clear();
    run({ type: "start", seed: "class-race", now, config });
    now += COUNTDOWN_MS;
    run({ type: "tick", now });
  };
  /** The teacher's first round: everyone there is in. */
  const first = () => {
    const still = Object.values(s.players).flatMap((p) => (p.slot === null ? [] : [p.id]));
    start({
      gameId: "zoo",
      mode: "same-questions",
      skills: ["add.within10"],
      durationMs: ROUND,
      cup: { in: still, path: [] },
      settings: { course: 60, places: cupPlaces(still.length) },
    });
  };
  const send = (slot: number) => {
    const round = s.round;
    const table = round?.hosted?.tables.find((t) => t.seats.includes(`p${slot}`));
    if (!round || !table) return;
    const v = zoo.view(table.state, `p${slot}`);
    if (!v.prompt) return;
    const seq = (seqs.get(slot) ?? 0) + 1;
    seqs.set(slot, seq);
    run({
      type: "action",
      slot,
      now,
      msg: {
        type: "action",
        seq,
        roundId: round.roundId,
        tableId: table.id,
        action: { index: Number(v.index), value: solve(String(v.prompt)) },
      },
    });
  };
  /**
   * Plays the round out. `every(slot)` is the milliseconds between a child's right answers, or 0 for one who never
   * answers; `halfway` runs once, 30 seconds in; nobody gives more than `most` answers.
   */
  const race = (every: (slot: number) => number, halfway?: () => void, most = Infinity) => {
    const go = now;
    const due = new Map<number, number>();
    while (s.phase === "round" && now < go + ROUND + 1_000) {
      now += 100;
      if (now === go + 30_000) halfway?.();
      for (const p of Object.values(s.players)) {
        const slot = p.slot;
        const gap = slot === null ? 0 : every(slot);
        if (!slot || !gap) continue;
        if (now < (due.get(slot) ?? go + gap) || (seqs.get(slot) ?? 0) >= most) continue;
        due.set(slot, now + gap);
        send(slot);
      }
      if (s.phase === "round") run({ type: "tick", now });
    }
    if (s.phase !== "results" || !s.lastConfig || !s.lastResults)
      throw Error("The round did not end");
    return {
      ...cupNext(s.lastConfig, s.lastResults.results),
      took: now - go,
      rows: s.lastResults.results,
    };
  };
  /** The teacher's page is reloaded and every child finds their way back. */
  const reload = () => {
    s = restoreHost(saved, ctx, now);
    for (const p of Object.values(s.players)) knock(Number(p.id.slice(1)));
  };
  const admit = () => run({ type: "admitAll", now });
  const drop = (slot: number) => run({ type: "peer", slot, up: false, now });
  return {
    admit,
    knock,
    first,
    start,
    race,
    reload,
    drop,
    send,
    state: () => s,
    saved: () => saved,
  };
}

/** Child 1 answers fastest, then child 2, and so on. */
const byNumber = (slot: number) => 4_000 + slot * 100;

it("closes each finish once its places are taken and ends ten children with one winner", () => {
  const r = room(10);
  r.first();
  const one = r.race(byNumber);
  expect(one.through).toEqual(["p1", "p2", "p3", "p4", "p5"]);
  // The finish closed on the fifth child home, well before the bell.
  expect(one.took).toBeLessThan(ROUND);
  expect(one.rows.filter((row) => row.score === 60)).toHaveLength(5);
  expect(one.next?.settings?.places).toBe(1);
  r.start(one.next as RoundConfig);
  // The five who are out race on beside the finalists, and even a quicker one of them cannot win.
  const final = r.race((slot) => (slot > 5 ? 4_000 : byNumber(slot)));
  expect(final.through).toEqual(["p1"]);
  expect(final.next).toBeUndefined();
});

it("closes the finish on the last place's own move, before anyone else can get home", () => {
  const r = room(10);
  r.first();
  // All ten answer in step, so the sixth child's last answer follows the fifth's with no tick between them.
  const one = r.race(() => 4_000);
  expect(one.rows.filter((row) => row.score === 60).map((row) => row.id)).toHaveLength(5);
});

it("ends the same way when the teacher's page is reloaded during a round and between two", () => {
  const r = room(10);
  r.first();
  const one = r.race(byNumber, r.reload);
  expect(one.through).toEqual(["p1", "p2", "p3", "p4", "p5"]);
  r.reload();
  // The reloaded page works the next round out from what it saved.
  const { lastConfig, lastResults } = r.state();
  r.start(cupNext(lastConfig as RoundConfig, lastResults?.results ?? []).next as RoundConfig);
  const final = r.race(byNumber, r.reload);
  expect(final.through).toEqual(["p1"]);
  expect(final.next).toBeUndefined();
});

it("still ends with one winner when nobody gets home, the places going to the furthest along", () => {
  const r = room(10);
  r.first();
  // Only the children numbered 6 to 8 answer at all, too slowly to finish.
  const one = r.race((slot) => (slot >= 6 && slot <= 8 ? 20_000 + slot * 1_000 : 0));
  expect(one.took).toBeGreaterThanOrEqual(ROUND);
  expect(one.through.slice(0, 3)).toEqual(["p6", "p7", "p8"]);
  expect(one.through).toHaveLength(5);
  r.start(one.next as RoundConfig);
  const final = r.race(() => 0);
  expect(final.through).toHaveLength(1);
  expect(final.next).toBeUndefined();
});

it("gives a place left at the bell to whoever reached that pace first", () => {
  const r = room(4);
  r.first();
  // Both answer twice and stop, child 3 sooner than child 2, so they are level and child 3 got there first.
  const final = r.race((slot) => (slot === 3 ? 10_000 : slot === 2 ? 12_000 : 0), undefined, 2);
  expect(final.rows.slice(0, 2).map((row) => [row.id, row.score])).toEqual([
    ["p3", 2],
    ["p2", 2],
  ]);
  expect(final.through).toEqual(["p3"]);
});

it("puts first whoever the host took first when two get there in the same millisecond", () => {
  const r = room(4);
  r.first();
  r.send(3);
  r.send(2);
  const final = r.race(() => 0);
  expect(final.rows.slice(0, 2).map((row) => row.id)).toEqual(["p3", "p2"]);
  expect(final.through).toEqual(["p3"]);
});

it("keeps the spot of a child who is away and gives a late joiner no place", () => {
  const r = room(10);
  r.first();
  const one = r.race(byNumber);
  r.drop(2);
  r.knock(11);
  r.admit();
  r.start(one.next as RoundConfig);
  const playing = r.state().round?.participants ?? [];
  expect(playing).toEqual(expect.arrayContaining(["p2", "p11"]));
  expect(r.state().round?.config.cup?.in).toEqual(["p1", "p2", "p3", "p4", "p5"]);
});

/** The captain's choice on review: a late arrival joins the round under way, for a class place only. */
it("seats a child who arrives during the final, who cannot win it even by getting home first", () => {
  const r = room(4);
  r.first();
  const final = r.race(
    (slot) => (slot === 5 ? 1_000 : 10_000 + slot * 100),
    () => {
      r.knock(5);
      r.admit();
      expect(r.state().round?.participants).toContain("p5");
      // The reload replays the seat made mid-round.
      r.reload();
    },
  );
  expect(final.rows.map((row) => row.id)[0]).toBe("p5");
  expect(final.rows[0]?.score).toBe(60);
  expect(final.through).toEqual(["p1"]);
});

it("seats a child who is out and was away when the round started, on coming back", () => {
  const r = room(10);
  r.first();
  const one = r.race(byNumber);
  r.drop(9);
  r.start(one.next as RoundConfig);
  expect(r.state().round?.participants).not.toContain("p9");
  r.knock(9);
  expect(r.state().round?.participants).toContain("p9");
  // The seat is saved with the knock, before any move or board could save it.
  expect(r.saved().state.round?.participants).toContain("p9");
  r.send(9);
  const final = r.race(() => 0);
  expect(final.rows.find((row) => row.id === "p9")?.right).toBe(1);
  expect(final.through).not.toContain("p9");
});

// Source: the knockout's round count on the class screen ("Round 1 of 3"). Half of those still in go through, rounded up,
// and five or fewer race a final, so 11 children take three rounds: 11, then 6, then 3 in the final.
it.each([
  { still: 11, done: 0, rounds: 3 },
  { still: 6, done: 1, rounds: 3 },
  { still: 6, done: 0, rounds: 2 },
  { still: 13, done: 0, rounds: 3 },
  { still: 5, done: 0, rounds: 1 },
  { still: 2, done: 0, rounds: 1 },
])(
  "a knockout of $still still in after $done rounds runs $rounds rounds",
  ({ still, done, rounds }) => {
    expect(cupRounds(still, done)).toBe(rounds);
  },
);
