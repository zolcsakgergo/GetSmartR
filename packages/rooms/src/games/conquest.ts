import {
  type ConquestAction,
  type ConquestState,
  conquest,
  conquestScores,
  type Difficulty,
  generateQuestion,
  getSkill,
  type Question,
} from "@getsmartr/core";
import * as z from "zod/mini";
import { answerValue, tileIndex, wrongAnswer } from "./common.ts";
import type { GameDriver, HostedInit } from "./driver.ts";

const move = z.object({ tile: tileIndex });
const schema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("choose"), difficulty: z.enum(["easy", "medium", "hard"]) }),
  z.object({ type: z.literal("answer"), value: answerValue }),
  z.object({ type: z.literal("claim"), ...move.shape }),
  z.object({ type: z.literal("castle"), ...move.shape }),
  z.object({ type: z.literal("combo"), ...move.shape }),
  z.object({ type: z.literal("attack"), ...move.shape }),
  z.object({ type: z.literal("double"), first: tileIndex, second: tileIndex }),
  z.object({ type: z.literal("pass") }),
]);

const CARDS_PER_DIFFICULTY = 15;
const ROUNDS = 15;
/** Easy, medium and hard questions sit a level below, at and a level above the kid's own. */
const OFFSET: Record<Difficulty, number> = { easy: -1, medium: 0, hard: 1 };

/** Builds the 15 cards of each difficulty a seat can draw, at that kid's own levels (or the room's in same-questions mode). */
function packFor(input: HostedInit, seat: HostedInit["seats"][number]) {
  const pack = {} as Record<Difficulty, Question[]>;
  for (const difficulty of ["easy", "medium", "hard"] as const) {
    pack[difficulty] = Array.from({ length: CARDS_PER_DIFFICULTY }, (_, i) => {
      const skillId = input.skills[i % input.skills.length] as string;
      const top = getSkill(input.catalog, skillId).levels.length - 1;
      const base =
        input.mode === "same-questions"
          ? (input.levels[skillId] ?? 0)
          : (seat.levels[skillId] ?? input.levels[skillId] ?? 0);
      const level = Math.max(0, Math.min(top, base + OFFSET[difficulty]));
      return generateQuestion(
        input.catalog,
        `${input.seed}|conquest|${seat.id}|${difficulty}`,
        skillId,
        level,
        i,
      );
    });
  }
  return pack;
}

export const driver: GameDriver = {
  id: "conquest",
  kind: "table",
  seats: { min: 2, max: 5 },
  actionSchema: schema,
  init: (input) =>
    conquest.init({
      seats: input.seats.map((s) => s.id),
      seed: input.seed,
      settings: {},
      packs: Object.fromEntries(input.seats.map((s) => [s.id, packFor(input, s)])),
    }),
  act: (state, seat, action) =>
    conquest.act(state as ConquestState, seat, action as ConquestAction),
  view: (state, seat) => ({ ...conquest.view(state as ConquestState, seat) }),
  waiting(state) {
    const s = state as ConquestState;
    if (s.phase === "choose") return s.config.seats.filter((id) => !s.players[id]?.difficulty);
    if (s.phase === "answer") return s.config.seats.filter((id) => !s.players[id]?.answered);
    if (s.phase === "move") return [s.order[s.turn] as string];
    return [];
  },
  pass(state, seat) {
    const s = state as ConquestState;
    const p = s.players[seat];
    if (s.phase === "choose") return { type: "choose", difficulty: "easy" };
    if (s.phase === "answer" && p?.card)
      return { type: "answer", value: wrongAnswer(p.card.answer) };
    return { type: "pass" };
  },
  result(state, seat) {
    const s = state as ConquestState;
    const p = s.players[seat];
    const score = conquestScores(s.tiles, s.config.seats)[seat] ?? 0;
    const correct = p?.correct ?? 0;
    const answered = s.phase === "finished" ? ROUNDS : s.round - 1 + (p?.answered ? 1 : 0);
    return {
      score,
      unit: "points",
      tiebreak: { value: correct, order: "higher" },
      right: correct,
      wrong: Math.max(0, answered - correct),
      finished: s.phase === "finished",
      learner: null,
    };
  },
  finished: (state) => (state as ConquestState).phase === "finished",
};
