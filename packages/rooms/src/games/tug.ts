import type { TugAction, TugState } from "@getsmartr/core";
import {
  actTug,
  initTug,
  tugOver,
  tugPublic,
  tugPull,
  tugQuestion,
  tugResult,
} from "@getsmartr/core";
import * as z from "zod/mini";
import { answerValue, hideQuestion } from "./common.ts";
import type { GameDriver } from "./driver.ts";

const schema = z.object({ kind: z.literal("answer"), value: answerValue });

/**
 * Two seats pull one rope. A team's seat holds every member, and each member answers a stream of questions at their
 * own level, so the team's pull is its right answers per member. Without teams a seat is one kid.
 */
export const driver: GameDriver = {
  id: "tug",
  kind: "table",
  seats: { min: 2, max: 2 },
  actionSchema: schema,
  team: {
    maxTeams: 2,
    each: true,
    need: () => null,
    compose: (_staged, action) => action,
    right: (before, after, member) =>
      ((after as TugState).right[member] ?? 0) > ((before as TugState).right[member] ?? 0),
  },
  init: ({ seats, teams, seed, catalog, skills, mode, levels }) =>
    initTug({
      catalog,
      seed,
      skills,
      mode,
      levels,
      sides: (teams ?? seats.map((s) => ({ id: s.id, members: [s] }))).map((t) => ({
        id: t.id,
        members: t.members.map((m) => ({ id: m.id, levels: m.levels })),
      })),
    }),
  act: (state, member, action) => actTug(state as TugState, member, action as TugAction),
  view(state, seat, member = seat) {
    const s = state as TugState;
    const q = tugQuestion(s, member);
    return {
      ...tugPublic(s),
      you: { right: s.right[member] ?? 0, wrong: s.wrong[member] ?? 0 },
      question: q ? hideQuestion(q) : null,
      asked: s.asked[member] ?? 0,
    };
  },
  result(state, seat) {
    const s = state as TugState;
    const r = tugResult(s, seat);
    const side = s.config.sides.findIndex((x) => x.id === seat);
    return {
      score: r.notches,
      unit: "points",
      tiebreak: { value: Math.round(tugPull(s, Math.max(0, side)) * 100), order: "higher" },
      right: r.right,
      wrong: r.wrong,
      finished: tugOver(s),
      learner: null,
    };
  },
  finished: (state) => tugOver(state as TugState),
};
