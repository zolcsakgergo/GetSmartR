import {
  type ArchipelagoState,
  type BingoState,
  bingoCall,
  type ConquestState,
  conquest,
  type DetectiveState,
  type FortuneState,
  nextArchipelago,
  nextDetectives,
  nextFortune,
  nextPinIt,
  nextTarget,
  type PinItState,
  type Product4State,
  type PyramidState,
  pinPosition,
  product4Computer,
  pyramidOver,
  pyramidPuzzle,
  type TargetState,
  type TricksState,
  tricks,
} from "@getsmartr/core";
import type { Frame, HostSession, PlayerSession, RoomConnector } from "../src/index.ts";
import { correctAny, until } from "./helpers.ts";

/**
 * Stands in for a kid who knows every answer. The kid's own screen has none, so these bots read the answers from
 * the host's tables, which only a test can do; everything they send goes through the kid's real session.
 */
export function nextAction(
  game: string,
  state: unknown,
  seat: string,
  right = true,
): Record<string, unknown> | null {
  const wrong = (v: unknown) => (typeof v === "number" ? v + 1 : false);
  switch (game) {
    case "fortune": {
      const step = nextFortune(state as FortuneState);
      if (step.kind === "choose") return { kind: "choose", risk: "medium" };
      if (step.kind === "question" && "question" in step) {
        const v = correctAny(step.question.answer);
        return { kind: "answer", value: right ? v : wrong(v) };
      }
      return null;
    }
    case "archipelago": {
      const step = nextArchipelago(state as ArchipelagoState);
      if (step.kind === "roll") return { kind: "roll" };
      if (step.kind === "question" && "question" in step) {
        const v = correctAny(step.question.answer);
        return { kind: "answer", value: right ? v : wrong(v) };
      }
      return null;
    }
    case "detectives": {
      const step = nextDetectives(state as DetectiveState);
      if (step.kind === "question" && "questions" in step) {
        const code = step.questions
          .map((q) => (q.answer.kind === "number" ? q.answer.value : 0))
          .join("");
        return { kind: "answer", code: right ? code : "000000" === code ? "111111" : "000000" };
      }
      return null;
    }
    case "conquest": {
      const s = state as ConquestState;
      const legal = conquest.legal(s, seat);
      const first = legal[0];
      if (!first) return null;
      if (first.type === "choose") return { type: "choose", difficulty: "easy" };
      if (first.type === "answer") {
        const card = s.players[seat]?.card;
        if (!card) return null;
        const v = correctAny(card.answer);
        return { type: "answer", value: right ? v : wrong(v) };
      }
      return legal.find((m) => m.type === "claim") ?? legal.find((m) => m.type !== "pass") ?? first;
    }
    case "product4": {
      const s = state as Product4State;
      if (s.turn !== seat) return null;
      const move = product4Computer(s);
      return right || move.type !== "move" ? move : { ...move, square: (move.square + 1) % 36 };
    }
    case "bingo": {
      const s = state as BingoState;
      const call = bingoCall(s);
      if (!call) return null;
      const hit = s.card.findIndex((n, i) => !s.marked[i] && n === correctAny(call.answer));
      const miss = s.card.findIndex((n, i) => n !== correctAny(call.answer) || s.marked[i]);
      return { kind: "tap", cell: right ? hit : miss };
    }
    case "pinit": {
      const s = state as PinItState;
      const target = nextPinIt(s);
      if (!target) return null;
      const exact = pinPosition(s.config, target);
      return { kind: "pin", pin: right ? exact : (exact + 500) % 1000 };
    }
    case "target": {
      const step = nextTarget(state as TargetState);
      if (step.kind !== "round") return null;
      const { order, ops } = step.round.solution;
      return right
        ? { kind: "answer", order, ops }
        : { kind: "answer", order: order.slice().reverse(), ops: ops.map(() => "+") };
    }
    case "tricks": {
      const s = state as TricksState;
      if (s.turn !== seat) return null;
      const card = s.players[seat]?.hand[0];
      if (!card) return null;
      const v = correctAny(card.answer);
      return { type: "play", cards: [0], answers: [right ? v : wrong(v)] };
    }
    case "pyramid": {
      const s = state as PyramidState;
      if (pyramidOver(s)) return null;
      const row = s.known.findIndex((r) => r.includes(false));
      const col = s.known[row]?.indexOf(false) ?? -1;
      const v = pyramidPuzzle(s).values[row]?.[col] as number;
      return { kind: "fill", row, col, value: right ? v : v + 1 };
    }
    case "balance": {
      const s = state as { guess: number | null; attempts: number; scale: { solution: number } };
      if (s.guess === s.scale.solution) return { kind: "next" };
      return { kind: "try", value: s.scale.solution + (!right && s.attempts === 0 ? 1 : 0) };
    }
  }
  return null;
}

/** Drives each kid's real session until every one of them has results. */
export async function playHosted(
  host: HostSession,
  kids: PlayerSession[],
  game: string,
  opts: { right?: (kid: PlayerSession) => boolean; ms?: number } = {},
): Promise<void> {
  let stop = false;
  // The relay closes a socket past 20 frames a second, as it should for a real kid; a bot paces itself below that.
  const last = new Map<PlayerSession, number>();
  const loop = (async () => {
    while (!stop) {
      const hosted = host.current.round?.hosted;
      for (const kid of kids) {
        const seat = kid.current.id;
        const h = kid.current.round?.hosted;
        if (!seat || !h?.view || !hosted || h.ack < h.seq) continue;
        const table = hosted.tables.find((t) => t.id === h.tableId);
        if (!table || table.state === undefined) continue;
        const action = nextAction(game, table.state, seat, opts.right?.(kid) ?? true);
        if (action && Date.now() - (last.get(kid) ?? 0) >= 80) {
          last.set(kid, Date.now());
          kid.act(action);
        }
      }
      await new Promise((r) => setTimeout(r, 4));
    }
  })();
  try {
    await until(() => kids.every((k) => k.current.phase === "results"), opts.ms ?? 20_000);
  } finally {
    stop = true;
    await loop;
  }
}

/**
 * Drives kids who play in teams through their real sessions: the chooser makes the team's choice and every member
 * answers right, reading the table's answers from the host as the bots above do.
 */
export async function playTeams(
  host: HostSession,
  kids: PlayerSession[],
  game: string,
  opts: { ms?: number } = {},
): Promise<void> {
  let stop = false;
  const last = new Map<PlayerSession, number>();
  const loop = (async () => {
    while (!stop) {
      const hosted = host.current.round?.hosted;
      for (const kid of kids) {
        const me = kid.current.id;
        const h = kid.current.round?.hosted;
        const team = h?.view?.team as
          | { id: string; need: string | null; chooser: string; voted: string[] }
          | undefined;
        if (
          !me ||
          !h ||
          !team ||
          !hosted ||
          h.ack < h.seq ||
          Date.now() - (last.get(kid) ?? 0) < 80
        )
          continue;
        const table = hosted.tables.find((t) => t.id === h.tableId);
        if (!table || table.state === undefined) continue;
        let action: Record<string, unknown> | null = null;
        if (team.need === "answer" && !team.voted.includes(me))
          action = nextAction(game, table.state, team.id);
        else if (team.need === "stage" && team.chooser === me)
          action = { type: "pick", cards: [0] };
        else if (team.need === "direct" && team.chooser === me)
          action = nextAction(game, table.state, team.id);
        if (action) {
          last.set(kid, Date.now());
          kid.act(action);
        }
      }
      await new Promise((r) => setTimeout(r, 4));
    }
  })();
  try {
    await until(() => kids.every((k) => k.current.phase === "results"), opts.ms ?? 30_000);
  } finally {
    stop = true;
    await loop;
  }
}

export interface Tap {
  /** What each seat's own socket carried to the host. */
  sent: Frame[];
  /** What the relay delivered to each seat. */
  received: Map<number, Frame[]>;
}

export function tap(inner: RoomConnector): { connector: RoomConnector; tap: Tap } {
  const t: Tap = { sent: [], received: new Map() };
  const wrap = async (p: ReturnType<RoomConnector["join"]>) => {
    const link = await p;
    const send = link.send.bind(link);
    link.send = (f) => {
      t.sent.push({ ...f, from: link.slot });
      send(f);
    };
    const listen = link.listen.bind(link);
    link.listen = (l) =>
      listen({
        ...l,
        frame: (f) => {
          t.received.set(link.slot, [...(t.received.get(link.slot) ?? []), f]);
          l.frame(f);
        },
      });
    return link;
  };
  return {
    tap: t,
    connector: { claim: (...a) => wrap(inner.claim(...a)), join: (...a) => wrap(inner.join(...a)) },
  };
}
