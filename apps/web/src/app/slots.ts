import type { BoardRow } from "@getsmartr/rooms";
import { withTeams } from "./teams.ts";

/**
 * Places the layout keeps for game-specific parts that other game work supplies later: an action row under the
 * answer area, a shared table beside the live board, and team standings. Nothing is drawn until a game registers
 * a renderer, and the board and teams slots only ever receive public standings, so a private hand cannot reach a
 * shared screen through them.
 */
export type SlotName = "actions" | "table" | "teams";

export interface SlotContext {
  gameId: string;
  /** Public standings only. */
  rows: readonly BoardRow[];
  /** The public part of each table a game the host runs has: who sits there and what everyone at it may see. */
  tables?: readonly { id: string; seats: readonly string[]; pub: unknown }[];
  /** Team play: each team's id and members, whose id is the seat the table holds. */
  teams?: readonly { id: string; seats: readonly string[] }[];
}

type Renderer = (ctx: SlotContext) => string;
const renderers = new Map<string, Renderer>();

export function registerSlot(gameId: string, slot: SlotName, render: Renderer): void {
  renderers.set(`${gameId}:${slot}`, render);
}

/** A slot's markup; empty slots collapse so the layout shows no gap. */
export function slotHtml(slot: SlotName, ctx: SlotContext): string {
  const inner = renderers.get(`${ctx.gameId}:${slot}`)?.(ctx) ?? "";
  return `<div class="slot" data-slot="${slot}">${inner}</div>`;
}

/** The unit a game's score is counted in; the engine's games count points. */
export const SCORE_UNITS: Record<string, string> = {
  sprint: "unit.points",
  race: "unit.points",
  survival: "unit.points",
  fortune: "unit.tokens",
  archipelago: "unit.squares",
  detectives: "unit.missions",
  conquest: "unit.points",
  tricks: "unit.cards",
  target: "unit.stars",
};
export const scoreUnitKey = (gameId: string): string => SCORE_UNITS[gameId] ?? "unit.points";

/** A slot renderer for the games with shared tables: one card per table, drawn from its public part. */
export function tableCards(
  board: (
    pub: unknown,
    seats: readonly string[],
    people: Readonly<Record<string, { nickname: string; avatar: string }>>,
  ) => string,
  title: (n: string) => string,
): Renderer {
  return (ctx) => {
    const people = withTeams(
      Object.fromEntries(ctx.rows.map((r) => [r.id, { nickname: r.nickname, avatar: r.avatar }])),
      ctx.teams,
    );
    return (ctx.tables ?? [])
      .map(
        (t) =>
          `<section class="tcard"><h3>${title(t.id.slice(1))}</h3>${board(t.pub, t.seats, people)}</section>`,
      )
      .join("");
  };
}
