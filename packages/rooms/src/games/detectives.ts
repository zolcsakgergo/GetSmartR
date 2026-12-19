import {
  actDetectives,
  type DetectiveAction,
  type DetectiveColour,
  type DetectiveState,
  detectiveColours,
  type FixedMission,
  initDetectives,
  nextDetectives,
} from "@getsmartr/core";
import * as z from "zod/mini";
import { cardsWith, choosePack, hideQuestion, wantsPrinted } from "./common.ts";
import type { GameDriver } from "./driver.ts";

/** A kid only hands in codes; the HQ check that lets them on is the host's. */
const schema = z.object({ kind: z.literal("answer"), code: z.string().check(z.regex(/^\d{6}$/)) });

export const PACKS = ["BLUE", "GOLD", "GREEN", "ORANGE", "RED", "SILVER"] as const;

export const driver: GameDriver = {
  id: "detectives",
  packs: PACKS,
  rated: ["expr.target"],
  hostAction: { kind: "approve" },
  kind: "solo",
  seats: { min: 1, max: 1 },
  actionSchema: schema,
  init: ({ seats, seed, catalog, skills, mode, levels, settings, deck }) => {
    const seat = seats[0];
    if (!seat) throw new RangeError("Detectives needs one seat");
    const printed = wantsPrinted(settings);
    const named = String(
      printed
        ? choosePack("detectives", { mode, settings, skills, levels }, seat)
        : settings.colour,
    ).toLowerCase();
    const colour = detectiveColours.includes(named as DetectiveColour)
      ? (named as DetectiveColour)
      : "red";
    const mission = typeof settings.mission === "number" ? settings.mission : undefined;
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
      ...(mission === undefined ? {} : { mission }),
      ...(settings.hostCheck === true ? { hostCheck: true } : {}),
      ...(printed
        ? {
            fixedMissions: cardsWith<FixedMission>(deck, "MISSION ").filter((m) =>
              m.id.endsWith(` • ${colour.toUpperCase()}`),
            ),
          }
        : {}),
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
  team: {
    maxTeams: 5,
    need: (state) => ((state as DetectiveState).phase === "question" ? "answer" : null),
    compose: (_staged, action) => (action.kind === "answer" ? action : null),
    right: (before, after) =>
      (after as DetectiveState).completed > (before as DetectiveState).completed,
  },
  result(state) {
    const s = state as DetectiveState;
    return {
      score: s.completed,
      unit: "missions",
      tiebreak: null,
      right: s.completed,
      wrong: s.wrong ?? 0,
      finished: s.phase === "done",
      learner: s.learner,
    };
  },
  finished: (state) => (state as DetectiveState).phase === "done",
};
