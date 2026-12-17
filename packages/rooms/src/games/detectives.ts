import {
  actDetectives,
  type DetectiveAction,
  type DetectiveColour,
  type DetectiveState,
  detectiveColours,
  initDetectives,
  nextDetectives,
} from "@getsmartr/core";
import * as z from "zod/mini";
import { hideQuestion } from "./common.ts";
import type { GameDriver } from "./driver.ts";

const schema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("answer"), code: z.string().check(z.regex(/^\d{6}$/)) }),
  z.object({ kind: z.literal("approve") }),
]);

export const driver: GameDriver = {
  id: "detectives",
  kind: "solo",
  seats: { min: 1, max: 1 },
  actionSchema: schema,
  init: ({ seats, seed, catalog, skills, mode, levels, settings }) => {
    const seat = seats[0];
    if (!seat) throw new RangeError("Detectives needs one seat");
    const colour = detectiveColours.includes(settings.colour as DetectiveColour)
      ? (settings.colour as DetectiveColour)
      : "red";
    return initDetectives({
      gameId: "detectives",
      catalog,
      seed,
      playerId: seat.id,
      mode,
      skillIds: skills,
      levels,
      learner: seat.learner,
      colour,
      arena: true,
      locale: settings.locale === "hu" ? "hu" : "en",
    });
  },
  act: (state, _seat, action, elapsedMs) =>
    actDetectives(state as DetectiveState, action as DetectiveAction, elapsedMs),
  view(state) {
    const s = state as DetectiveState;
    const step = nextDetectives(s);
    return {
      mission: s.mission,
      attempts: s.attempts,
      completed: s.completed,
      letters: s.letters,
      phase: s.phase,
      step:
        step.kind === "question"
          ? "questions" in step
            ? {
                kind: "question",
                colour: step.colour,
                mission: step.mission,
                questions: step.questions.map(hideQuestion),
              }
            : {
                kind: "question",
                colour: step.colour,
                mission: step.mission,
                card: {
                  id: step.card.id,
                  title: step.card.title,
                  story: step.card.story,
                  sums: step.card.sums,
                  sumsHu: step.card.sumsHu,
                },
              }
          : step,
    };
  },
  result(state) {
    const s = state as DetectiveState;
    return {
      score: s.completed,
      unit: "missions",
      tiebreak: null,
      right: s.completed,
      wrong: 0,
      finished: s.phase === "done",
      learner: s.learner,
    };
  },
  finished: (state) => (state as DetectiveState).phase === "done",
};
