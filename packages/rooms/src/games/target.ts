import {
  actTarget,
  initTarget,
  nextTarget,
  TARGET_ROUNDS,
  TARGET_SKILL,
  type TargetAction,
  type TargetState,
} from "@getsmartr/core";
import * as z from "zod/mini";
import type { GameDriver } from "./driver.ts";

const schema = z.object({
  kind: z.literal("answer"),
  order: z.array(z.int().check(z.gte(0), z.lte(4))).check(z.maxLength(5)),
  ops: z.array(z.enum(["+", "-", "*", "/"])).check(z.maxLength(4)),
});

export const driver: GameDriver = {
  id: "target",
  kind: "solo",
  seats: { min: 1, max: 1 },
  rated: [TARGET_SKILL],
  actionSchema: schema,
  init: ({ seats, seed, catalog, skills, mode, levels }) => {
    const seat = seats[0];
    if (!seat) throw new RangeError("Hit the Target needs one seat");
    return initTarget({
      gameId: "target",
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
    actTarget(state as TargetState, action as unknown as TargetAction, elapsedMs),
  view(state) {
    const s = state as TargetState;
    const step = nextTarget(s);
    return {
      stars: s.stars,
      round: s.round,
      last: s.last,
      step:
        step.kind === "round"
          ? { kind: "round", tiles: step.round.tiles, target: step.round.target }
          : step,
    };
  },
  result(state) {
    const s = state as TargetState;
    return {
      score: s.stars,
      unit: "stars",
      tiebreak: null,
      right: s.exact,
      wrong: s.round - s.exact,
      finished: s.round >= TARGET_ROUNDS,
      learner: s.learner,
    };
  },
  finished: (state) => (state as TargetState).round >= TARGET_ROUNDS,
};
