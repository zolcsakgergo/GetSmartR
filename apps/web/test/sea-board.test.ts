import { defaultCatalog } from "@getsmartr/core";
import { type HostMsg, newPlayerState, type PlayerState, playerReduce } from "@getsmartr/rooms";
import { expect, it } from "vitest";
import { seaRound } from "../src/app/sea/board.ts";

/**
 * Source: no answer may be lost when the teacher's page reloads. A child's answer box stays
 * locked from the moment the returned page repeats the round until it has taken the child back.
 */

const ctx = { catalog: defaultCatalog };
const host = (s: PlayerState, msg: unknown) =>
  playerReduce(s, { type: "host", msg: msg as HostMsg, now: 1_000 }, ctx).state;

it("keeps a sea game's answer box locked until a reloaded host has taken the child back", () => {
  const roundStart = {
    type: "roundStart",
    roundId: "r1",
    gameId: "reef",
    startAt: 1_000,
    durationMs: 240_000,
    playerLevels: { p1: {} },
    tables: [{ id: "t1", seats: ["p1"] }],
  };
  const view = {
    type: "view",
    roundId: "r1",
    tableId: "t1",
    rev: 1,
    ack: 0,
    view: { prompt: "3 + 4" },
  };
  let s = playerReduce(
    newPlayerState({ token: "t", nickname: "Ada", avatar: "fox", levels: {} }),
    { type: "linkUp", now: 1_000 },
    ctx,
  ).state;
  s = host(s, { type: "welcome", id: "p1", nickname: "Ada", hostNow: 1_000 });
  s = host(host(s, roundStart), view);
  expect(seaRound(s)?.waiting).toBe(false);

  s = host(s, roundStart);
  expect(seaRound(s)?.waiting).toBe(true);

  s = host(s, view);
  expect(seaRound(s)?.waiting).toBe(false);
});
