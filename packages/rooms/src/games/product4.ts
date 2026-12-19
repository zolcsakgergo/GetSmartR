import {
  type Product4Action,
  type Product4State,
  product4,
  product4Results,
} from "@getsmartr/core";
import * as z from "zod/mini";
import type { GameDriver } from "./driver.ts";

/** A kid's move names the clip, the factor it goes to and the square they say holds the product; a pass is the host's alone. */
const schema = z.object({
  type: z.literal("move"),
  clip: z.union([z.literal(0), z.literal(1)]),
  to: z.int().check(z.gte(-9), z.lte(9)),
  square: z.int().check(z.gte(0), z.lte(35)),
});

export const driver: GameDriver = {
  id: "product4",
  kind: "table",
  seats: { min: 2, max: 2 },
  actionSchema: schema,
  init: (input) =>
    product4.init({
      seats: [input.seats[0]?.id as string, input.seats[1]?.id as string],
      seed: input.seed,
      negatives: input.settings.negatives === true,
    }),
  act: (state, seat, action) =>
    product4.act(state as Product4State, seat, action as Product4Action),
  view: (state, seat) => ({ ...product4.view(state as Product4State, seat) }),
  waiting: (state) =>
    (state as Product4State).turn ? [(state as Product4State).turn as string] : [],
  pass: () => ({ type: "pass" }),
  result(state, seat) {
    const s = state as Product4State;
    const mine = product4Results(s).find((r) => r.seat === seat);
    return {
      score: mine?.points ?? 0,
      unit: "points",
      tiebreak: { value: mine?.squares ?? 0, order: "higher" },
      right: s.right[seat] ?? 0,
      wrong: s.wrong[seat] ?? 0,
      finished: s.finished,
      learner: null,
    };
  },
  finished: (state) => (state as Product4State).finished,
};
