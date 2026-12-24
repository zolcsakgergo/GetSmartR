import { defaultCatalog } from "@getsmartr/core";
import { expect, it } from "vitest";
import {
  COUNTDOWN_MS,
  type HostEvent,
  hostReduce,
  loadGame,
  newHostState,
  PROTOCOL_VERSION,
} from "../src/index.ts";
import { solve } from "./zoo-cards.ts";

const zoo = await loadGame("zoo");

/**
 * Source: the ask that a class race counts a move reaching the host up to half a second before the host opens the card.
 * A child's page opens a card by its own estimate of the host's clock, and a move inside the gap was dropped silently.
 */
it.each([1, 160, 499])(
  "counts an answer that reaches the host %d ms before it opens the card",
  (early) => {
    const ctx = { catalog: defaultCatalog, games: { zoo } };
    let s = newHostState("ABC234");
    const run = (e: HostEvent) => {
      s = hostReduce(s, e, ctx).state;
    };
    const hello = {
      type: "hello" as const,
      protocol: PROTOCOL_VERSION,
      avatar: "🐼",
      nickname: "Swift Panda",
      token: "seat-1",
      levels: {},
    };
    run({ type: "knock", slot: 1, now: 0, hello });
    run({ type: "admitAll", now: 1 });
    run({
      type: "start",
      seed: "class-race",
      now: 2,
      config: {
        gameId: "zoo",
        mode: "same-questions",
        skills: ["add.within10"],
        durationMs: 180_000,
      },
    });
    const go = 2 + COUNTDOWN_MS;
    run({ type: "tick", now: go });
    const view = () =>
      zoo.view(s.round?.hosted?.tables[0]?.state, "p1") as {
        index: number;
        prompt: string;
        paces: number;
      };
    const answer = (seq: number, now: number) =>
      run({
        type: "action",
        slot: 1,
        now,
        msg: {
          type: "action",
          seq,
          roundId: 1,
          tableId: "t1",
          action: { index: view().index, value: solve(view().prompt) },
        },
      });
    answer(1, go + 1_000);
    expect(view()).toMatchObject({ index: 1, paces: 3 });
    answer(2, go + 1_000 + 3_000 - early);
    expect(view()).toMatchObject({ index: 2, paces: 6 });
  },
);
