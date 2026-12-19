import {
  type ConquestAction,
  type ConquestState,
  conquest,
  conquestScores,
  type Difficulty,
  generateQuestion,
  getSkill,
  type PrintedCard,
  printedQuestion,
  type Question,
} from "@getsmartr/core";
import * as z from "zod/mini";
import { answerValue, cardsWith, choosePack, tileIndex, wantsPrinted } from "./common.ts";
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
export const PACKS = [
  "AMBER",
  "AZURE",
  "BLUE",
  "COPPER",
  "CORAL",
  "CRIMSON",
  "EMERALD",
  "GOLD",
  "INDIGO",
  "LIME",
  "MAGENTA",
  "MINT",
  "OLIVE",
  "ORANGE",
  "PINK",
  "PLUM",
  "SLATE",
  "TEAL",
  "TURQUOISE",
  "VIOLET",
] as const;
/** Easy, medium and hard questions sit a level below, at and a level above the kid's own. */
const OFFSET: Record<Difficulty, number> = { easy: -1, medium: 0, hard: 1 };

/** Builds the 15 cards of each difficulty a seat can draw, at that kid's own levels (or the room's in same-questions mode). */
function packFor(input: HostedInit, seat: HostedInit["seats"][number]) {
  const pack = {} as Record<Difficulty, Question[]>;
  const shared = input.mode === "same-questions";
  for (const difficulty of ["easy", "medium", "hard"] as const) {
    if (wantsPrinted(input.settings)) {
      pack[difficulty] = cardsWith<PrintedCard>(
        input.deck,
        `${choosePack("conquest", input, seat)} • ${difficulty.toUpperCase()} •`,
      ).map(printedQuestion);
      continue;
    }
    pack[difficulty] = Array.from({ length: CARDS_PER_DIFFICULTY }, (_, i) => {
      const skillId = input.skills[i % input.skills.length] as string;
      const top = getSkill(input.catalog, skillId).levels.length - 1;
      const base = shared
        ? (input.levels[skillId] ?? 0)
        : (seat.levels[skillId] ?? input.levels[skillId] ?? 0);
      const level = Math.max(0, Math.min(top, base + OFFSET[difficulty]));
      return generateQuestion(
        input.catalog,
        `${input.seed}|conquest|${shared ? "" : seat.id}|${difficulty}`,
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
  packs: PACKS,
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
    if (s.phase === "choose")
      return s.config.seats.filter((id) => !s.players[id]?.difficulty && !s.players[id]?.answered);
    if (s.phase === "answer") return s.config.seats.filter((id) => !s.players[id]?.answered);
    if (s.phase === "move") return [s.order[s.turn] as string];
    return [];
  },
  pass: () => ({ type: "pass" }),
  team: {
    maxTeams: 5,
    need(state, seat) {
      const s = state as ConquestState;
      const p = s.players[seat];
      if (!p) return null;
      if (s.phase === "choose") return !p.difficulty && !p.answered ? "direct" : null;
      if (s.phase === "answer") return p.card && !p.answered ? "answer" : null;
      return s.phase === "move" && s.order[s.turn] === seat ? "direct" : null;
    },
    compose: (_staged, action) => (action.type === "answer" ? action : null),
    right: (_before, after, seat) => (after as ConquestState).players[seat]?.right === true,
  },
  result(state, seat) {
    const s = state as ConquestState;
    const { correct, wrong } = conquest.publicView(s);
    const score = conquestScores(s.tiles, s.config.seats)[seat] ?? 0;
    const right = correct[seat] ?? 0;
    // While a round's answers are still coming in, other seats see the public count, never a mark not yet revealed.
    return {
      score,
      unit: "points",
      tiebreak: { value: right, order: "higher" },
      right,
      wrong: wrong[seat] ?? 0,
      finished: s.phase === "finished",
      learner: null,
    };
  },
  finished: (state) => (state as ConquestState).phase === "finished",
};
