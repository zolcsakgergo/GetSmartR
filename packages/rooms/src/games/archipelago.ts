import {
  type ArchipelagoAction,
  type ArchipelagoCard,
  type ArchipelagoState,
  actArchipelago,
  type FixedRiskCard,
  initArchipelago,
  nextArchipelago,
  printedSpec,
  rngFromString,
} from "@getsmartr/core";
import * as z from "zod/mini";
import { answerValue, choosePack, hideQuestion, wantsPrinted } from "./common.ts";
import type { GameDriver } from "./driver.ts";

const schema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("roll") }),
  z.object({ kind: z.literal("answer"), value: answerValue }),
]);

export const FINISH_SQUARE = 60;

/**
 * Every printed ordinary and challenge card of the chosen pack (`letter`), in an order the seed fixes: each kid's own in their own level mode, one
 * shared order when everyone plays the same questions. The risk cards keep their printed order.
 */
function printedDeck(deck: unknown, seat: string, seed: string, mode: string, letter: string) {
  const all =
    (deck as { cards: (ArchipelagoCard & { id: string })[]; riskCards: FixedRiskCard[] }) ?? {};
  if (!Array.isArray(all.cards) || !Array.isArray(all.riskCards))
    throw new RangeError("The printed deck is missing");
  const rng = rngFromString(`${seed}|printed|${mode === "same-questions" ? "" : seat}`);
  const challenge = (c: { id: string }) => /^[A-Z]C\d+$/.test(c.id);
  return {
    ordinary: rng.shuffle(all.cards.filter((c) => !challenge(c) && c.id.startsWith(letter))),
    challenge: rng.shuffle(all.cards.filter((c) => challenge(c) && c.id.startsWith(letter))),
    riskCards: all.riskCards,
  };
}

export const PACKS = ["BLUE", "GREEN", "PURPLE"] as const;

export const driver: GameDriver = {
  id: "archipelago",
  packs: PACKS,
  kind: "solo",
  seats: { min: 1, max: 1 },
  actionSchema: schema,
  init: ({ seats, seed, catalog, skills, mode, levels, settings, deck }) => {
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
      ...(wantsPrinted(settings)
        ? {
            fixedDeck: printedDeck(
              deck,
              seat.id,
              seed,
              mode,
              choosePack("archipelago", { mode, settings, skills, levels }, seat).slice(0, 1),
            ),
          }
        : {}),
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
                card: {
                  id: step.card.id,
                  question: step.card.question,
                  answerKind: printedSpec(step.card.printedAnswer)?.kind,
                },
              }
          : step,
    };
  },
  result(state, _seat, observed) {
    const s = state as ArchipelagoState;
    const done = s.square >= FINISH_SQUARE;
    // The host's own clock decides who arrived first; the sum of each move's time cannot, as every move rounds up to 300 ms.
    return {
      score: s.square,
      unit: "squares",
      tiebreak:
        done && observed?.finishMs != null
          ? { value: Math.round(observed.finishMs), order: "lower" }
          : null,
      right: s.right,
      wrong: s.wrong,
      finished: done,
      learner: s.learner,
    };
  },
  finished: (state) => (state as ArchipelagoState).square >= FINISH_SQUARE,
};
