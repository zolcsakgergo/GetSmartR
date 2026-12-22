import { generateQuestion } from "@getsmartr/core";
import * as z from "zod/mini";
import { ZOO_COURSE as COURSE, type GameDriver, type HostedInit } from "./driver.ts";

/** The pause between a child's cards, which is left out of the child's answer time. */
const GAP_MS = 3000;
/** How long a shortcut is on offer after the pause; then the usual card opens by itself. */
const OFFER_MS = 5000;
const CRATE_EVERY = 3;
/** The paces at which a shortcut is offered: 30% and 63% of the course. */
const FORKS = [0.3 * COURSE, 0.63 * COURSE];
/** `safe` marks a miss the leaf shield took: it still returns, but the buggy does not count it. */
type Fact = { text: string; solution: number; limitMs: number; again?: true; safe?: boolean };
/** `fresh` counts new cards only, so same-questions children meet the same ones however many return. */
function deal(input: HostedInit, fresh: number, rung?: [string, number]): Fact {
  const { catalog, skills, levels, mode, seats, seed } = input;
  const skill = rung?.[0] ?? skills[fresh % skills.length];
  const seat = seats[0];
  if (!skill || !seat) throw new RangeError("Zoo Escape needs a seat and arithmetic skills");
  const same = mode === "same-questions";
  const q = generateQuestion(
    catalog,
    same ? seed : `${seed}|${seat.id}`,
    skill,
    rung?.[1] ?? levelOf(input, skill),
    fresh,
  );
  if (
    !(q.op === "add" || q.op === "sub" || q.op === "mul" || q.op === "div") ||
    q.answer.kind !== "number"
  )
    throw new RangeError("Expected an arithmetic fact");
  return {
    text: `${q.a} ${{ add: "+", sub: "−", mul: "×", div: "÷" }[q.op]} ${q.b}`,
    solution: q.answer.value,
    limitMs: q.timeLimitMs,
  };
}
function levelOf({ mode, levels, seats }: HostedInit, skill: string): number {
  return (mode === "same-questions" ? levels : seats[0]?.levels)?.[skill] ?? levels[skill] ?? 0;
}
/**
 * One rung above the next new card: its skill's next level for this child, or at that skill's top the next skill of
 * the same operation, which the catalog lists from easy to hard. That skill need not be one the round chose: a child
 * new to the tab has sums to 10 only, at their top, and would otherwise never be offered a shortcut.
 */
function harder(input: HostedInit, fresh: number): [string, number] | undefined {
  const { skills, catalog } = input;
  const skill = skills[fresh % skills.length] as string;
  const at = catalog.skills.findIndex((k) => k.id === skill);
  const spec = catalog.skills[at];
  const level = levelOf(input, skill) + 1;
  if (spec?.levels[level]) return [skill, level];
  const next = catalog.skills.slice(at + 1).find((k) => k.gen === spec?.gen);
  return next && [next.id, levelOf(input, next.id)];
}
function start(input: HostedInit) {
  return {
    input,
    legacy: !!input.legacy,
    pos: 0,
    index: 0,
    fresh: 0,
    fact: deal(input, 0),
    /** Missed sums waiting to return, each with the card number it is due at, soonest first. */
    back: [] as { at: number; fact: Fact }[],
    last: null as Fact | null,
    right: 0,
    wrong: 0,
    ok: false,
    /** The last answer's speed, 3 to 1 paces; 0 after a miss or a rescue. */
    boost: 0,
    /** That answer's paces with the shortcut and the acorn, before the finish line cut them short. */
    gain: 0,
    /** Right answers in a row. */
    streak: 0,
    item: "" as "" | "leaf" | "acorn" | "vine",
    /** Whether the last answer earned the item. */
    got: false,
    /** A leaf shield or golden acorn that has been used and still waits for its miss or right answer. */
    shield: false,
    double: false,
    /** Shortcuts offered so far. */
    forks: 0,
    offer: false,
    /** The card is a shortcut's. */
    hard: false,
    /**
     * Time already gone on this card when something other than an answer last moved the race on: the host
     * restarts its clock at every move, so this is added back to what it reports.
     */
    spent: 0,
  };
}
type State = ReturnType<typeof start>;
const counts = (f: Fact) => !!f.again && !f.safe;
/** Missed sums not yet solved, the one on the card included. Three of them and the buggy holds the child. */
const unsolved = (s: State) => s.back.filter((b) => counts(b.fact)).length + Number(counts(s.fact));
/*
 * A round saved by the earlier game (ten boosts to escape, caught at the third miss) keeps its rules and its view,
 * so a host that reloads across a deploy replays the same cards to the same score.
 */
const over = (s: State) => (s.legacy ? s.pos === 10 || s.back.length === 3 : s.pos === COURSE);
function legacyAct(s: State, value: number): State {
  const index = s.index + 1;
  const ok = value === s.fact.solution;
  return {
    ...s,
    pos: s.pos + Number(ok),
    index,
    fact: deal(s.input, index),
    back: ok ? s.back : [...s.back, { at: index, fact: s.fact }],
    last: s.fact,
    right: s.right + Number(ok),
    wrong: s.wrong + Number(!ok),
    ok,
  };
}
/**
 * What a crate holds goes by place in the class: the leader a leaf shield, the last two a vine swing when three
 * or more paces behind the leader, everyone else a golden acorn.
 */
function crate(pos: number, rivals: number[]) {
  const lead = Math.max(pos, ...rivals);
  if (pos === lead) return "leaf";
  return lead - pos >= 3 && rivals.filter((p) => p < pos).length < 2 ? "vine" : "acorn";
}
function useItem(s: State, rivals: number[], waited: number): State {
  const { item } = s;
  if (!item || unsolved(s) >= 3 || (item === "leaf" && s.shield) || (item === "acorn" && s.double))
    return s;
  const used = { ...s, item: "" as const, got: false, spent: waited };
  if (item === "leaf") return { ...used, shield: true };
  if (item === "acorn") return { ...used, double: true };
  // Level with the next racer ahead at the furthest, and no further than the waterfall.
  return { ...used, pos: Math.min(s.pos + 5, COURSE, ...rivals.filter((p) => p > s.pos)) };
}
export const driver: GameDriver = {
  id: "zoo",
  kind: "solo",
  version: 2,
  timed: true,
  seats: { min: 1, max: 1 },
  actionSchema: z.object({
    index: z.int(),
    value: z.optional(z.int()),
    use: z.optional(z.boolean()),
    fork: z.optional(z.boolean()),
  }),
  init: start,
  /*
   * The others' paces go into the logged action, only where they decide something, because a reload replays each
   * child's log on its own. An action without `field` was logged before there were crates and shortcuts, and
   * replays without them.
   */
  stamp(raw, a, tables) {
    const s = raw as State;
    const needed = a.use ? s.item === "vine" : (s.streak + 1) % CRATE_EVERY === 0;
    return {
      ...a,
      field: needed ? tables.filter((t) => t.state !== raw).map((t) => (t.state as State).pos) : [],
    };
  },
  act(raw, _seat, a, elapsedMs) {
    const s = raw as State;
    if (a.index !== s.index || over(s)) return s;
    if (s.legacy) return a.value === undefined ? s : legacyAct(s, a.value as number);
    const field = a.field as number[] | undefined;
    const waited = elapsedMs + s.spent;
    // Every card but the first appears after the pause, which is not the child's thinking time.
    const gap = s.index ? GAP_MS : 0;
    if (a.use) return useItem(s, field ?? [], waited);
    if (a.fork !== undefined) {
      if (!s.offer || waited < gap || waited >= gap + OFFER_MS) return s;
      // The card opens now, so all the time gone is the pause's.
      const fact = a.fork ? deal(s.input, s.fresh, harder(s.input, s.fresh)) : s.fact;
      return { ...s, offer: false, hard: a.fork as boolean, fact, spent: gap };
    }
    const open = gap + (s.offer ? OFFER_MS : 0);
    // The next card is not open until the pause, and any offer, has passed.
    if (a.value === undefined || waited < open) return s;
    const f = s.fact;
    const ok = a.value === f.solution;
    const index = s.index + 1;
    const held = unsolved(s) >= 3;
    const boost =
      !ok || held ? 0 : Math.max(1, Math.min(3, 3 - Math.floor((3 * (waited - open)) / f.limitMs)));
    const gain = boost && (boost + (s.hard ? 2 : 0)) * (s.double ? 2 : 1);
    const pos = Math.min(COURSE, s.pos + gain);
    // A miss returns after two other cards. The right answer that ends a hold clears every miss.
    let back = s.back;
    if (!ok) {
      const safe = s.shield && (!f.again || !!f.safe);
      back = [...back, { at: index + 2, fact: { ...f, again: true as const, safe } }];
    } else if (held) back = [];
    const due = back[0] && back[0].at <= index ? back[0].fact : null;
    const fresh = due ? s.fresh : s.fresh + 1;
    const streak = ok ? s.streak + 1 : 0;
    const got = !!field && ok && !s.item && pos < COURSE && streak % CRATE_EVERY === 0;
    const next: State = {
      ...s,
      pos,
      index,
      fresh,
      fact: due ?? deal(s.input, fresh),
      back: due ? back.slice(1) : back,
      last: f,
      right: s.right + Number(ok),
      wrong: s.wrong + Number(!ok),
      ok,
      boost,
      gain,
      streak,
      item: got ? crate(pos, field) : s.item,
      got,
      shield: s.shield && ok,
      // A freeing answer earns nothing, so the acorn waits for the next one.
      double: s.double && !boost,
      hard: false,
      spent: 0,
    };
    const offer =
      !!field &&
      !due &&
      pos < COURSE &&
      pos >= (FORKS[s.forks] ?? COURSE) &&
      unsolved(next) < 3 &&
      !!harder(s.input, fresh);
    return { ...next, offer, forks: s.forks + Number(offer) };
  },
  view(raw) {
    const s = raw as State;
    const prompt = over(s) ? "" : s.fact.text;
    if (s.legacy)
      return {
        score: s.pos,
        index: s.index,
        prompt,
        missed: s.back.map((b) => b.fact),
        last: s.last,
        right: s.ok,
      };
    return {
      version: 2,
      // A page from before the deploy reads these two: an empty list and no boosts keep it answering cards.
      score: 0,
      missed: [],
      paces: s.pos,
      course: COURSE,
      // Counted from the host's last move of this child, which an item or a choice can put inside the card's time.
      gapMs: (s.index ? GAP_MS : 0) - s.spent,
      index: s.index,
      prompt,
      limitMs: s.fact.limitMs,
      unsolved: unsolved(s),
      last: s.last && { text: s.last.text, solution: s.last.solution, again: counts(s.last) },
      right: s.ok,
      boost: s.boost,
      gain: s.gain,
      item: s.item,
      got: s.got,
      crateIn: CRATE_EVERY - (s.streak % CRATE_EVERY),
      shield: s.shield,
      double: s.double,
      offerMs: s.offer ? OFFER_MS : 0,
      hard: s.hard,
    };
  },
  finished(raw) {
    return over(raw as State);
  },
  result(raw, _id, obs) {
    const s = raw as State;
    const home = s.pos === (s.legacy ? 10 : COURSE);
    return {
      score: s.pos,
      unit: "boosts",
      right: s.right,
      wrong: s.wrong,
      learner: null,
      finished: over(s),
      tiebreak: home && obs?.finishMs != null ? { value: obs.finishMs, order: "lower" } : null,
    };
  },
};
