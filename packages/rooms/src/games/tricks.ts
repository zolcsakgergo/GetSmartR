import {
  getSkill,
  TRICKS_POWERS,
  type TricksAction,
  type TricksLevel,
  type TricksState,
  tricks,
} from "@getsmartr/core";
import * as z from "zod/mini";
import { answerValue, wrongAnswer } from "./common.ts";
import type { GameDriver, HostedInit } from "./driver.ts";

const schema = z.object({
  type: z.literal("play"),
  cards: z.array(z.int().check(z.gte(0), z.lte(3))).check(z.minLength(1), z.maxLength(2)),
  answers: z.array(answerValue).check(z.minLength(1), z.maxLength(2)),
  power: z.optional(z.enum(TRICKS_POWERS)),
});

/** A kid's place in the three Tricks decks: the share of the round's skills' levels they have reached. */
function trickLevel(input: HostedInit, seat: HostedInit["seats"][number]): TricksLevel {
  let share = 0;
  for (const id of input.skills) {
    const top = Math.max(1, getSkill(input.catalog, id).levels.length - 1);
    const level =
      input.mode === "same-questions" ? input.levels[id] : (seat.levels[id] ?? input.levels[id]);
    share += (level ?? 0) / top;
  }
  share /= input.skills.length;
  return share < 1 / 3 ? "WT" : share < 2 / 3 ? "WA" : "EE";
}

export const driver: GameDriver = {
  id: "tricks",
  kind: "table",
  seats: { min: 2, max: 4 },
  actionSchema: schema,
  init: (input) =>
    tricks.init({
      seats: input.seats.map((s) => s.id),
      seed: input.seed,
      levels: Object.fromEntries(input.seats.map((s) => [s.id, trickLevel(input, s)])),
      settings: {
        deckSize: input.settings.deckSize === 27 ? 27 : 36,
        powers: input.settings.powers !== false,
      },
    }),
  act: (state, seat, action) => tricks.act(state as TricksState, seat, action as TricksAction),
  view: (state, seat) => ({ ...tricks.view(state as TricksState, seat) }),
  waiting(state) {
    const s = state as TricksState;
    return s.finished || s.turn === null ? [] : [s.turn];
  },
  pass(state, seat) {
    const card = (state as TricksState).players[seat]?.hand[0];
    return card ? { type: "play", cards: [0], answers: [wrongAnswer(card.answer)] } : null;
  },
  result(state, seat) {
    const s = state as TricksState;
    return {
      score: s.players[seat]?.score ?? 0,
      unit: "cards",
      tiebreak: null,
      right: 0,
      wrong: 0,
      finished: s.finished,
      learner: null,
    };
  },
  finished: (state) => (state as TricksState).finished,
};
