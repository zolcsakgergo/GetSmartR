import {
  actBingo,
  type BingoAction,
  type BingoState,
  bingoCall,
  bingoDone,
  bingoLines,
  bingoScore,
  initBingo,
} from "@getsmartr/core";
import * as z from "zod/mini";
import { hideQuestion } from "./common.ts";
import type { GameDriver } from "./driver.ts";

const schema = z.object({
  kind: z.literal("tap"),
  cell: z.int().check(z.gte(0), z.lte(15)),
});

export const driver: GameDriver = {
  id: "bingo",
  kind: "solo",
  seats: { min: 1, max: 1 },
  actionSchema: schema,
  init: ({ seats, seed, catalog, skills, mode, levels }) => {
    const seat = seats[0];
    if (!seat) throw new RangeError("Bingo needs one seat");
    return initBingo({
      catalog,
      seed,
      playerId: seat.id,
      mode,
      skillIds: skills,
      levels,
      learner: seat.learner,
    });
  },
  act: (state, _seat, action, elapsedMs) =>
    actBingo(state as BingoState, action as BingoAction, elapsedMs),
  view(state) {
    const s = state as BingoState;
    const call = bingoCall(s);
    return {
      card: s.card,
      marked: s.marked,
      called: s.called,
      total: s.calls.length,
      lines: bingoLines(s.marked),
      call: call ? hideQuestion(call) : null,
    };
  },
  result(state) {
    const s = state as BingoState;
    return {
      score: bingoScore(s),
      unit: "points",
      tiebreak: null,
      right: s.right,
      wrong: s.wrong,
      finished: bingoDone(s),
      learner: s.learner,
    };
  },
  finished: (state) => bingoDone(state as BingoState),
};
