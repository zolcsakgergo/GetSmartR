import {
  actPinIt,
  initPinIt,
  type PinItState,
  pinItDone,
  pinItView,
  pinLevel,
} from "@getsmartr/core";
import * as z from "zod/mini";
import type { GameDriver } from "./driver.ts";

const schema = z.object({
  kind: z.literal("pin"),
  pin: z.int().check(z.gte(0), z.lte(1000)),
});

export const driver: GameDriver = {
  id: "pinit",
  kind: "solo",
  seats: { min: 1, max: 1 },
  actionSchema: schema,
  init: ({ seats, seed, catalog, skills, mode, levels }) => {
    const seat = seats[0];
    if (!seat) throw new RangeError("Pin It needs one seat");
    return initPinIt({
      seed,
      playerId: seat.id,
      level: pinLevel(catalog, skills, (id) =>
        mode === "same-questions" ? (levels[id] ?? 0) : (seat.levels[id] ?? levels[id] ?? 0),
      ),
    });
  },
  act: (state, _seat, action) =>
    actPinIt(state as PinItState, action as { kind: "pin"; pin: number }),
  view: (state) => pinItView(state as PinItState),
  result(state) {
    const s = state as PinItState;
    const hit = s.throws.filter((t) => t.stars > 0).length;
    return {
      score: s.stars,
      unit: "stars",
      tiebreak: null,
      right: hit,
      wrong: s.throws.length - hit,
      finished: pinItDone(s),
      learner: null,
    };
  },
  finished: (state) => pinItDone(state as PinItState),
};
