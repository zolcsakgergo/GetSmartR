import {
  type ArchipelagoAction,
  type ArchipelagoState,
  actArchipelago,
  initArchipelago,
  nextArchipelago,
} from "@getsmartr/core";
import * as z from "zod/mini";
import { answerValue, hideQuestion } from "./common.ts";
import type { GameDriver } from "./driver.ts";

const schema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("roll") }),
  z.object({ kind: z.literal("answer"), value: answerValue }),
]);

export const FINISH_SQUARE = 60;

export const driver: GameDriver = {
  id: "archipelago",
  kind: "solo",
  seats: { min: 1, max: 1 },
  actionSchema: schema,
  init: ({ seats, seed, catalog, skills, mode, levels }) => {
    const seat = seats[0];
    if (!seat) throw new RangeError("Archipelago needs one seat");
    return initArchipelago({
      gameId: "archipelago",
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
    actArchipelago(state as ArchipelagoState, action as ArchipelagoAction, elapsedMs),
  view(state) {
    const s = state as ArchipelagoState;
    const step = nextArchipelago(s);
    return {
      square: s.square,
      turn: s.turn,
      die: s.die,
      lastRiskMove: s.lastRiskMove,
      step:
        step.kind === "question"
          ? "question" in step
            ? {
                kind: "question",
                challenge: step.challenge,
                square: step.square,
                die: step.die,
                question: hideQuestion(step.question),
              }
            : {
                kind: "question",
                challenge: step.challenge,
                square: step.square,
                die: step.die,
                card: { id: step.card.id, question: step.card.question },
              }
          : step,
    };
  },
  result(state) {
    const s = state as ArchipelagoState;
    const done = s.square >= FINISH_SQUARE;
    return {
      score: s.square,
      unit: "squares",
      tiebreak: done ? { value: Math.round(s.elapsedMs), order: "lower" } : null,
      right: s.right,
      wrong: s.wrong,
      finished: done,
      learner: s.learner,
    };
  },
  finished: (state) => (state as ArchipelagoState).square >= FINISH_SQUARE,
};
