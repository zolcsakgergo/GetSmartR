import { actArchipelago, initArchipelago, nextArchipelago } from "./archipelago.ts";
import { actDetectives, initDetectives, nextDetectives } from "./detectives.ts";
import { actFortune, initFortune, nextFortune } from "./fortune.ts";
import { type GameState, type Minigame, race, sprint, survival } from "./minigames.ts";
import { actTarget, initTarget, nextTarget } from "./target.ts";
import type { AnswerValue, Question } from "./types.ts";

function legacy(game: Minigame) {
  return {
    id: game.id,
    init: game.init,
    next(state: GameState) {
      const step = game.next(state);
      return step.done
        ? { kind: "done" as const }
        : { kind: "question" as const, question: step.question };
    },
    act(
      state: GameState,
      action: { kind: "answer"; question: Question; value: AnswerValue },
      elapsedMs: number,
    ) {
      return action.kind === "answer"
        ? game.answer(state, action.question, action.value, elapsedMs).state
        : state;
    },
    result(state: GameState) {
      return { ...game.result(state), unit: "points" as const, tiebreak: null };
    },
  };
}

export const gameRegistry = {
  sprint: legacy(sprint),
  race: legacy(race),
  survival: legacy(survival),
  fortune: {
    id: "fortune" as const,
    init: initFortune,
    next: nextFortune,
    act: actFortune,
    result(state: ReturnType<typeof initFortune>) {
      return {
        gameId: "fortune" as const,
        playerId: state.config.playerId,
        score: state.tokens,
        unit: "tokens" as const,
        tiebreak: null,
        finished: state.round === 10,
        learner: state.learner,
      };
    },
  },
  archipelago: {
    id: "archipelago" as const,
    init: initArchipelago,
    next: nextArchipelago,
    act: actArchipelago,
    result(state: ReturnType<typeof initArchipelago>) {
      return {
        gameId: "archipelago" as const,
        playerId: state.config.playerId,
        score: state.square,
        unit: "squares" as const,
        tiebreak: state.square >= 60 ? { value: state.elapsedMs, order: "lower" as const } : null,
        finished: state.square >= 60,
        learner: state.learner,
      };
    },
  },
  detectives: {
    id: "detectives" as const,
    init: initDetectives,
    next: nextDetectives,
    act: actDetectives,
    result(state: ReturnType<typeof initDetectives>) {
      return {
        gameId: "detectives" as const,
        playerId: state.config.playerId,
        score: state.completed,
        unit: "missions" as const,
        tiebreak: null,
        finished: state.phase === "done",
        learner: state.learner,
      };
    },
  },
  target: {
    id: "target" as const,
    init: initTarget,
    next: nextTarget,
    act: actTarget,
    result(state: ReturnType<typeof initTarget>) {
      return {
        gameId: "target" as const,
        playerId: state.config.playerId,
        score: state.stars,
        unit: "stars" as const,
        tiebreak: null,
        finished: state.round >= 5,
        learner: state.learner,
      };
    },
  },
};
