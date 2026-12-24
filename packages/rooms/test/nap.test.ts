import { defaultCatalog, newLearner } from "@getsmartr/core";
import { expect, it } from "vitest";
import {
  COUNTDOWN_MS,
  currentBoard,
  type HostEvent,
  hostReduce,
  loadGame,
  newHostState,
  PROTOCOL_VERSION,
  restoreHost,
  snapshotHost,
} from "../src/index.ts";
import { solve } from "./zoo-cards.ts";

/**
 * Source: the approved Shark Nap plan. A right answer sneaks the child out and adds a pearl; the nth pearl carried is
 * worth n; swimming home banks them; a wrong answer drops one pearl and shows the answer. One shark for the room
 * sleeps 11 to 20 s (short 7 to 13, long 16 to 30), stirs for 3 to 4.5 s, wakes after 55% of stirs and else sleeps
 * 45% as long. It is awake for 3.2 s: whoever is out loses the pearls carried, never those at home, and a swim home
 * counts for up to 1 s after it wakes. A child's mistake never wakes it. Most points at home wins. A child's device
 * gets only its own moves and the moments everyone shares. It plays alone and in an arena of 2 to 40, the host
 * judging and timing everything, each child's sums at their own level.
 */

const nap = await loadGame("nap");
type View = {
  ph: "nap" | "stir" | "wake";
  n: number;
  prompt: string;
  carry: number;
  score: number;
  worth: number;
  out: boolean;
  lost: number;
  caught: number;
  last: { text: string; solution: number; ok: boolean; dropped: boolean } | null;
};

function child({ seed = "reef", shark = "medium", level = 0, id = "p1" } = {}) {
  let state = nap.init({
    seats: [{ id, levels: { "add.within10": level }, learner: newLearner() }],
    seed,
    catalog: defaultCatalog,
    skills: ["add.within10"],
    mode: "own-level",
    levels: { "add.within10": 0 },
    settings: { shark },
  });
  const view = () => nap.view(state, id) as unknown as View;
  const act = (action: Record<string, unknown>, at: number) => {
    const next = nap.act(state, id, nap.stamp?.(state, action, [], at) ?? action, 1000);
    const taken = next !== state;
    state = next;
    return taken;
  };
  return {
    view,
    act,
    answer: (at: number, right = true) => {
      const { n, prompt } = view();
      return act({ n, value: (solve(prompt) as number) + (right ? 0 : 1) }, at);
    },
    home: (at: number) => act({ home: true }, at),
    tick: (at: number) => {
      state = nap.tick?.(state, at) ?? state;
      return view();
    },
    state: () => state,
  };
}
/** Each change of the shark, with when it happened, watched in 10 ms steps as a child's screen would see it. */
function watch(kid: ReturnType<typeof child>, until = 180_000) {
  const changes: { at: number; ph: View["ph"] }[] = [];
  let ph = kid.view().ph;
  for (let at = 0; at <= until; at += 10) {
    const now = kid.tick(at).ph;
    if (now !== ph) changes.push({ at, ph: now });
    ph = now;
  }
  return changes;
}
/** When the shark first wakes for this seed. */
const firstWake = (seed: string) =>
  watch(child({ seed })).find((c) => c.ph === "wake")?.at as number;

it("adds a pearl for each right answer and banks them for 1, 2 and 3 points at home", () => {
  const kid = child();
  expect(kid.view()).toMatchObject({ out: false, carry: 0, score: 0 });
  kid.answer(100);
  expect(kid.view()).toMatchObject({ out: true, carry: 1, worth: 1 });
  kid.answer(200);
  expect(kid.view()).toMatchObject({ carry: 2, worth: 3 });
  kid.answer(300);
  expect(kid.view()).toMatchObject({ carry: 3, worth: 6 });
  expect(kid.home(400)).toBe(true);
  expect(kid.view()).toMatchObject({ out: false, carry: 0, score: 6 });
  // There is nothing to bring home until the next pearl.
  expect(kid.home(500)).toBe(false);
  expect(nap.result(kid.state(), "p1")).toMatchObject({ score: 6, unit: "points", right: 3 });
});

it("drops one pearl for a wrong answer, shows the right one and never goes below none", () => {
  const kid = child();
  kid.answer(100);
  kid.answer(200);
  const asked = kid.view().prompt;
  kid.answer(300, false);
  expect(kid.view().carry).toBe(1);
  expect(kid.view().last).toEqual({
    text: asked,
    solution: solve(asked),
    ok: false,
    dropped: true,
  });
  kid.answer(400, false);
  kid.answer(500, false);
  expect(kid.view()).toMatchObject({ carry: 0, score: 0 });
  expect(kid.view().last?.dropped).toBe(false);
  expect(nap.result(kid.state(), "p1")).toMatchObject({ right: 2, wrong: 3 });
});

it("takes an answer only for the sum on the screen", () => {
  const kid = child();
  const { n, prompt } = kid.view();
  kid.answer(100);
  expect(kid.act({ n, value: solve(prompt) }, 200)).toBe(false);
  expect(kid.view().carry).toBe(1);
});

it.each([
  ["short", 7, 13],
  ["medium", 11, 20],
  ["long", 16, 30],
])(
  "sleeps %s naps of %i to %i seconds, stirring 3 to 4.5 s and staying awake 3.2 s",
  (shark, a, b) => {
    const full: number[] = [];
    const after: number[] = [];
    const stirs: number[] = [];
    const awake: number[] = [];
    let woke = 0;
    for (let i = 0; i < 20; i++) {
      const changes = watch(child({ seed: `nap-${i}`, shark }), 300_000);
      // The first nap is 3 s longer, to give time to carry something.
      expect(changes[0]?.at).toBeGreaterThanOrEqual((a + 3) * 1000);
      expect(changes[0]?.at).toBeLessThanOrEqual((b + 3) * 1000 + 10);
      for (let k = 1; k < changes.length; k++) {
        const [was, now] = [changes[k - 1], changes[k]] as [
          (typeof changes)[number],
          (typeof changes)[number],
        ];
        const lasted = now.at - was.at;
        if (was.ph === "stir") {
          stirs.push(lasted);
          if (now.ph === "wake") woke++;
        } else if (was.ph === "wake") awake.push(lasted);
        else (changes[k - 2]?.ph === "stir" ? after : full).push(lasted);
      }
    }
    const within = (list: number[], low: number, high: number) => {
      expect(Math.min(...list)).toBeGreaterThanOrEqual(low - 10);
      expect(Math.max(...list)).toBeLessThanOrEqual(high + 10);
    };
    within(full, a * 1000, b * 1000);
    // After a snore the nap is 45% as long.
    within(after, a * 450, b * 450);
    within(stirs, 3000, 4500);
    within(awake, 3200, 3200);
    expect(woke / stirs.length).toBeGreaterThan(0.48);
    expect(woke / stirs.length).toBeLessThan(0.62);
  },
);

it("takes what a child is still carrying 1 s after waking, and nothing already home", () => {
  const wake = firstWake("caught");
  const kid = child({ seed: "caught" });
  kid.answer(100);
  kid.home(200);
  kid.answer(300);
  kid.answer(400);
  expect(kid.tick(wake + 990)).toMatchObject({ ph: "wake", out: true, carry: 2, lost: 0 });
  expect(kid.tick(wake + 1000)).toMatchObject({
    out: false,
    carry: 0,
    lost: 2,
    caught: 1,
    score: 1,
  });
});

it("counts a swim home up to 1 s after waking and refuses it after", () => {
  const wake = firstWake("caught");
  const quick = child({ seed: "caught" });
  quick.answer(100);
  quick.answer(200);
  expect(quick.home(wake + 990)).toBe(true);
  expect(quick.tick(wake + 2000)).toMatchObject({ score: 3, lost: 0, caught: 0 });
  const slow = child({ seed: "caught" });
  slow.answer(100);
  slow.answer(200);
  expect(slow.home(wake + 1000)).toBe(false);
  expect(slow.tick(wake + 2000)).toMatchObject({ score: 0, carry: 0, caught: 1 });
});

it("takes no answer while the shark is awake, and takes one again once it sleeps", () => {
  const wake = firstWake("caught");
  const kid = child({ seed: "caught" });
  expect(kid.answer(wake)).toBe(false);
  expect(kid.answer(wake + 3190)).toBe(false);
  expect(kid.answer(wake + 3200)).toBe(true);
});

it("keeps one shark for everyone, whatever a child answers, and never says what a stir will be", () => {
  const right = child({ seed: "one", id: "p1" });
  const wrong = child({ seed: "one", id: "p2" });
  for (let at = 100; at < 5000; at += 500) wrong.answer(at, false);
  expect(watch(wrong)).toEqual(watch(right));
  // What is sent to a child is these and no more: nothing of the shark's plan.
  expect(Object.keys(child().view()).sort()).toEqual(
    ["carry", "caught", "last", "lost", "n", "out", "ph", "prompt", "score", "worth"].sort(),
  );
});

it("asks sums at the child's own level", () => {
  const sums = (level: number) => {
    const kid = child({ level });
    return Array.from({ length: 40 }, (_, i) => {
      const s = solve(kid.view().prompt) as number;
      kid.answer(100 + i);
      return s;
    });
  };
  // add.within10 stops at 6 on its first level and at 10 on its second.
  expect(Math.max(...sums(0))).toBeLessThanOrEqual(6);
  expect(Math.max(...sums(1))).toBeGreaterThan(6);
});

it("runs a class of 40 on one shark, with the host keeping each child's pearls and points", () => {
  const ctx = { catalog: defaultCatalog, games: { nap } };
  let s = newHostState("ABC234");
  const run = (e: HostEvent) => {
    s = hostReduce(s, e, ctx).state;
  };
  for (let slot = 1; slot <= 40; slot++)
    run({
      type: "knock",
      slot,
      now: 0,
      hello: {
        type: "hello",
        protocol: PROTOCOL_VERSION,
        avatar: "🐼",
        nickname: "Swift Panda",
        token: `seat-${slot}`,
        levels: {},
      },
    });
  run({ type: "admitAll", now: 1 });
  run({
    type: "start",
    seed: "class-reef",
    now: 2,
    config: { gameId: "nap", mode: "own-level", skills: ["add.within10"], durationMs: 180_000 },
  });
  const start = 2 + COUNTDOWN_MS;
  const table = (slot: number) => {
    const t = s.round?.hosted?.tables.find((t) => t.seats.includes(`p${slot}`));
    if (!t) throw Error("Missing seat");
    return t;
  };
  const view = (slot: number) => nap.view(table(slot).state, `p${slot}`) as unknown as View;
  const seqs: Record<number, number> = {};
  const send = (slot: number, at: number, action: Record<string, unknown>) => {
    seqs[slot] = (seqs[slot] ?? 0) + 1;
    run({
      type: "action",
      slot,
      now: start + at,
      msg: { type: "action", seq: seqs[slot], roundId: 1, tableId: table(slot).id, action },
    });
  };
  /** The test's own count of each child's pearls and points, from what it sends and what the shark takes. */
  const mine = Array.from({ length: 41 }, () => ({ carry: 0, home: 0, caught: 0, seen: 0 }));
  let wakes = 0;
  let was = "nap";
  for (let at = 0; at < 180_000; at += 250) {
    run({ type: "tick", now: start + at });
    const ph = view(1).ph;
    if (ph === "wake" && was !== "wake") wakes++;
    was = ph;
    for (let slot = 1; slot <= 40; slot++) {
      const v = view(slot);
      // Everyone meets the same shark at the same moment.
      expect(v.ph).toBe(ph);
      const k = mine[slot] as (typeof mine)[number];
      if (v.caught > k.seen) {
        k.seen = v.caught;
        k.carry = 0;
        k.caught++;
      }
      // Child n acts every 1 to 4 s; some swim home early and some push their luck.
      if (at % (1000 + (slot % 4) * 1000) !== 0 || ph === "wake") continue;
      if (v.out && v.carry >= 1 + (slot % 5)) {
        k.home += (k.carry * (k.carry + 1)) / 2;
        k.carry = 0;
        send(slot, at, { home: true });
      } else {
        const right = (at / 250 + slot) % 9 !== 0;
        k.carry = right ? k.carry + 1 : Math.max(0, k.carry - 1);
        send(slot, at, { n: v.n, value: (solve(v.prompt) as number) + (right ? 0 : 1) });
      }
      expect(view(slot).carry).toBe(k.carry);
    }
    // A host reloaded mid-round rebuilds every child's pearls and points from the saved moves and its own clock.
    if (at === 90_000) {
      run({ type: "tick", now: start + at + 100 });
      const rebuilt = restoreHost(snapshotHost(s), ctx, start + at + 100);
      expect(currentBoard(rebuilt, ctx)).toEqual(currentBoard(s, ctx));
      const later = hostReduce(rebuilt, { type: "tick", now: start + at + 100 }, ctx).state;
      for (const t of later.round?.hosted?.tables ?? [])
        expect(nap.view(t.state, t.seats[0] as string)).toEqual(view(Number(t.seats[0]?.slice(1))));
    }
  }
  expect(wakes).toBeGreaterThan(2);
  expect(mine.some((k) => k.caught > 0)).toBe(true);
  run({ type: "tick", now: start + 182_000 });
  const rows = s.lastResults?.results ?? [];
  expect(rows).toHaveLength(40);
  for (let slot = 1; slot <= 40; slot++)
    expect(rows.find((r) => r.id === `p${slot}`)?.score).toBe(mine[slot]?.home);
  expect(rows[0]?.score).toBe(Math.max(...mine.map((k) => k.home)));
});

it("sends a child only their own view when the shark moves on", () => {
  const ctx = { catalog: defaultCatalog, games: { nap } };
  let s = newHostState("ABC234");
  const run = (e: HostEvent) => {
    const step = hostReduce(s, e, ctx);
    s = step.state;
    return step.effects;
  };
  for (const slot of [1, 2])
    run({
      type: "knock",
      slot,
      now: 0,
      hello: {
        type: "hello",
        protocol: PROTOCOL_VERSION,
        avatar: "🐼",
        nickname: "Swift Panda",
        token: `seat-${slot}`,
        levels: {},
      },
    });
  run({ type: "admitAll", now: 1 });
  run({
    type: "start",
    seed: "class-reef",
    now: 2,
    config: { gameId: "nap", mode: "own-level", skills: ["add.within10"], durationMs: 180_000 },
  });
  const sent: { to: unknown; ph: unknown }[] = [];
  // The round's first tick shows each child their first card.
  run({ type: "tick", now: 2 + COUNTDOWN_MS });
  // No child moves: only the host's clock does.
  for (let at = 250; at <= 30_000 && !sent.length; at += 250)
    for (const e of run({ type: "tick", now: 2 + COUNTDOWN_MS + at }))
      if (e.type === "send" && e.msg.type === "view")
        sent.push({ to: e.to, ph: (e.msg.view as View).ph });
  expect(sent).toEqual([
    { to: 1, ph: "stir" },
    { to: 2, ph: "stir" },
  ]);
});
