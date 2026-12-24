import type { PlayerRound, PlayerState } from "@getsmartr/rooms";
import { lang, word } from "../i18n.ts";

/** What a sea game's board reads of a room round, or of a game played alone. */
export type SeaRound<View> = {
  id: string;
  /** The view and how many moves are sent and answered; a move waits for the one before. */
  view: View | null;
  waiting?: boolean;
  started: boolean;
  startsAt: number;
  durationMs: number;
  board?: PlayerRound["board"];
};

export type SeaGame = { root: HTMLElement; sync(s: PlayerState): void; stop(): void };

/**
 * A game's way onto a room child's page. It lives with the games and not on the first load, which has no bytes to
 * spare for it.
 */
export const seatOn =
  <R>(
    board: (
      root: HTMLElement,
      send: (a: Record<string, unknown>) => void,
    ) => { sync(r: R): void; stop(): void },
    round: (s: PlayerState) => R | null,
  ) =>
  (
    at: HTMLElement,
    send: (a: Record<string, unknown>) => void,
    state: () => PlayerState | null,
    keep: (game: SeaGame) => void,
  ): void => {
    const first = state();
    // The page may have moved on while the game was on its way.
    if (!at.isConnected || !first) return;
    const shown = board(at, send);
    const game: SeaGame = {
      root: at,
      sync(s) {
        const r = round(s);
        if (r) shown.sync(r);
      },
      stop: shown.stop,
    };
    keep(game);
    game.sync(first);
  };

/** A room round's part of the player state. */
export function seaRound<View>(s: PlayerState): SeaRound<View> | null {
  const r = s.round;
  if (!r) return null;
  const h = r.hosted;
  return {
    id: s.id ?? "",
    view: (h?.view as View | undefined) ?? null,
    waiting: !!s.hostAway || (!!h && h.seq > h.ack && !h.resync),
    started: r.started,
    startsAt: r.startsAtLocal,
    durationMs: r.start.durationMs,
    board: r.board,
  };
}

/** How a child's place reads on a chip. */
const place = (n: number) =>
  lang() === "hu"
    ? `${n}.`
    : `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10] ?? "th"}`;

/** The chips over the water: the leader, who is just ahead, you, and who is just behind. */
export function seaChips(at: HTMLElement, round: SeaRound<unknown> | undefined): void {
  const rows = [...(round?.board ?? [])].sort((a, b) => a.rank - b.rank);
  const me = rows.findIndex((r) => r.id === round?.id);
  const show =
    rows.length > 1 && me >= 0 ? [...new Set([0, me - 1, me, me + 1])].filter((i) => rows[i]) : [];
  at.replaceChildren(
    ...show.map((i) => {
      const r = rows[i] as NonNullable<SeaRound<unknown>["board"]>[number];
      const el = document.createElement("span");
      el.classList.toggle("me", i === me);
      const who = document.createElement("em");
      who.textContent = `${place(r.rank)} ${i === me ? word("You", "Te") : r.nickname}`;
      const score = document.createElement("b");
      score.textContent = String(r.score);
      el.append(who, score);
      return el;
    }),
  );
}
