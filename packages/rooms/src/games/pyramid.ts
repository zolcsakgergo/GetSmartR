import {
  actPyramid,
  initPyramid,
  type PyramidAction,
  type PyramidState,
  pyramidOver,
  pyramidView,
} from "@getsmartr/core";
import * as z from "zod/mini";
import type { GameDriver } from "./driver.ts";

const index = z.int().check(z.gte(0), z.lte(4));
const schema = z.object({
  kind: z.literal("fill"),
  row: index,
  col: index,
  value: z.int().check(z.gte(-1e6), z.lte(1e6)),
});

/** Every seat builds its own towers from the host's seed; the tier follows the kid's mean level (own level) or the host's levels. */
export const driver: GameDriver = {
  id: "pyramid",
  kind: "solo",
  seats: { min: 1, max: 1 },
  actionSchema: schema,
  init: ({ seats, seed, mode, levels, skills }) => {
    const seat = seats[0];
    if (!seat) throw new RangeError("Number Pyramid needs one seat");
    const own = mode === "same-questions" ? levels : seat.levels;
    const mean = skills.length
      ? skills.reduce((n, id) => n + (own[id] ?? levels[id] ?? 0), 0) / skills.length
      : 0;
    return initPyramid(
      mode === "same-questions" ? seed : `${seed}|${seat.id}`,
      Math.max(0, Math.min(4, Math.round(mean))),
    );
  },
  act: (state, _seat, action) => actPyramid(state as PyramidState, action as PyramidAction),
  view: (state) => pyramidView(state as PyramidState),
  result(state, _seat, observed) {
    const s = state as PyramidState;
    const done = pyramidOver(s);
    return {
      score: s.right,
      unit: "points",
      tiebreak:
        done && observed?.finishMs != null
          ? { value: Math.round(observed.finishMs), order: "lower" }
          : null,
      right: s.right,
      wrong: s.wrong,
      finished: done,
      learner: null,
    };
  },
  finished: (state) => pyramidOver(state as PyramidState),
};
