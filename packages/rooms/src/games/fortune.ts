import {
  actFortune,
  type FortuneAction,
  type FortuneCard,
  type FortuneState,
  initFortune,
  nextFortune,
} from "@getsmartr/core";
import * as z from "zod/mini";
import { answerValue, cardsWith, choosePack, hideQuestion, wantsPrinted } from "./common.ts";
import type { GameDriver } from "./driver.ts";

const schema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("choose"), risk: z.enum(["low", "medium", "high"]) }),
  z.object({ kind: z.literal("answer"), value: answerValue }),
]);

export const PACKS = [
  "BLUE",
  "CORAL",
  "CRIMSON",
  "GOLD",
  "INDIGO",
  "LIME",
  "MAGENTA",
  "MINT",
  "ORANGE",
  "PINK",
  "SKY",
  "SLATE",
  "TEAL",
  "TURQUOISE",
  "VIOLET",
] as const;

export const driver: GameDriver = {
  id: "fortune",
  packs: PACKS,
  kind: "solo",
  seats: { min: 1, max: 1 },
  actionSchema: schema,
  init: ({ seats, seed, catalog, skills, mode, levels, settings, deck }) => {
    const seat = seats[0];
    if (!seat) throw new RangeError("Fortune needs one seat");
    const pack = wantsPrinted(settings)
      ? choosePack("fortune", { mode, settings, skills, levels }, seat)
      : "";
    return initFortune({
      gameId: "fortune",
      catalog,
      seed,
      playerId: seat.id,
      mode,
      skillIds: skills,
      levels,
      learner: seat.learner,
      ...(wantsPrinted(settings)
        ? {
            fixedDeck: {
              low: cardsWith<FortuneCard>(deck, `${pack} • LOW •`),
              medium: cardsWith<FortuneCard>(deck, `${pack} • MEDIUM •`),
              high: cardsWith<FortuneCard>(deck, `${pack} • HIGH •`),
            },
          }
        : {}),
    });
  },
  act: (state, _seat, action, elapsedMs) =>
    actFortune(state as FortuneState, action as FortuneAction, elapsedMs),
  view(state) {
    const s = state as FortuneState;
    const step = nextFortune(s);
    return {
      tokens: s.tokens,
      round: s.round,
      risk: s.risk,
      step:
        step.kind === "question"
          ? "question" in step
            ? { kind: "question", risk: step.risk, question: hideQuestion(step.question) }
            : {
                kind: "question",
                risk: step.risk,
                card: {
                  id: step.card.id,
                  question: step.card.question,
                  questionHu: step.card.questionHu,
                },
              }
          : step,
    };
  },
  result(state) {
    const s = state as FortuneState;
    return {
      score: s.tokens,
      unit: "tokens",
      tiebreak: null,
      right: s.right,
      wrong: s.wrong,
      finished: s.round >= 10,
      learner: s.learner,
    };
  },
  finished: (state) => (state as FortuneState).round >= 10,
};
