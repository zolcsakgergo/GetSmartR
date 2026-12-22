import { generateQuestion, getSkill } from "@getsmartr/core";
import * as z from "zod/mini";
import {
  ZOO_COURSE as COURSE,
  type GameDriver,
  type HostedInit,
  type SumSource,
} from "./driver.ts";

/** The pause between a child's cards, which is left out of the child's answer time. */
const GAP_MS = 3000;
/** How long a shortcut is on offer after the pause; then the usual card opens by itself. */
const OFFER_MS = 5000;
const CRATE_EVERY = 3;
/** The paces at which a shortcut is offered: 30% and 63% of the course. */
const FORKS = [0.3 * COURSE, 0.63 * COURSE];
/** `kind` words the card as a double or a half; `text` stays a sum that answers the same. */
type Fact = {
  text: string;
  solution: number;
  limitMs: number;
  kind?: "double" | "half" | undefined;
  again?: true;
  safe?: boolean;
};
/** A new card, the sum it asks and where it came from. */
type Dealt = { fact: Fact; sum: string; source: SumSource };
const SIGN = { add: "+", sub: "−", mul: "×", div: "÷" } as const;
const clamp = (n: number, top: number) => Math.max(0, Math.min(top, n));
/**
 * `fresh` counts new cards only, so same-questions children meet the same ones however many return.
 * A sum already in `used` is passed over while another can be found; after that the longest unseen comes back.
 */
function deal(
  input: HostedInit,
  from: readonly SumSource[],
  fresh: number,
  used: readonly string[],
  /** A shortcut's card is a plain sum: a double or a gap would not be a harder one. */
  plain = false,
): Dealt {
  const { catalog, mode, seats, seed, legacy } = input;
  const seat = seats[0];
  if (!from.length || !seat) throw new RangeError("Zoo Escape needs arithmetic");
  const deck = mode === "same-questions" ? seed : `${seed}|${seat.id}`;
  // The shift every fourth card keeps a kind from always falling to the same skill.
  const turn = legacy || plain ? 0 : (fresh + (fresh >> 2)) % 4;
  let best: Dealt | undefined;
  let seen = Infinity;
  // Enough draws to reach the rarest sum of a small level.
  for (let n = 0; n < (legacy ? 1 : 500 * from.length) && seen >= 0; n++) {
    const source = from[(fresh + n) % from.length] as SumSource;
    const q = generateQuestion(
      catalog,
      deck,
      source.skill,
      source.level,
      fresh + n * 10_000,
      source.params,
    );
    if (
      !(q.op === "add" || q.op === "sub" || q.op === "mul" || q.op === "div") ||
      q.answer.kind !== "number"
    )
      throw new RangeError("Zoo Escape needs arithmetic");
    let { a, b, op } = q;
    let solution = q.answer.value;
    let kind: Fact["kind"];
    // A small level runs out of doubles long before sums, so the wish for one is given up after a while.
    if (!legacy && (source.twice ?? (turn === 3 && n < 20 * from.length))) {
      // Drawn from the sum just generated, so the number stays within the level's own range.
      const x =
        op === "add"
          ? (a + b) >> 1
          : op === "sub"
            ? a >> 1
            : op === "mul"
              ? Math.max(a, b)
              : solution;
      kind = op === "add" || op === "mul" ? "double" : "half";
      [a, b] =
        op === "add" ? [x, x] : op === "mul" ? [2, x] : op === "sub" ? [2 * x, x] : [2 * x, 2];
      solution = kind === "double" ? 2 * x : x;
    }
    const sum = `${a} ${SIGN[op]} ${b}`;
    const age = used.lastIndexOf(sum);
    if (age >= seen) continue;
    seen = age;
    const hole = turn === 1 && !kind;
    best = {
      sum,
      source,
      fact: {
        text: hole ? `${a} ${SIGN[op]} ? = ${solution}` : sum,
        solution: hole ? b : solution,
        limitMs: q.timeLimitMs,
        kind,
      },
    };
  }
  return best as Dealt;
}
function levelOf({ mode, levels, seats }: HostedInit, skill: string): number {
  return (mode === "same-questions" ? levels : seats[0]?.levels)?.[skill] ?? levels[skill] ?? 0;
}
/**
 * Where a shortcut's card comes from: one rung above the card it replaces. In solo that is the next level of the list.
 * In a room it is that card's skill a level up from where the child has got to, or at that skill's top the next skill
 * of the same operation, which the catalog lists from easy to hard and which need not be one the round chose: a child
 * new to the tab has sums to 10 only, and would otherwise run out of harder ones.
 */
function harder({
  input,
  rung,
  source,
}: {
  input: HostedInit;
  rung: number;
  source: SumSource;
}): readonly SumSource[] | undefined {
  const { ladder, catalog } = input;
  if (ladder) return ladder[rung + 1];
  const at = catalog.skills.findIndex((k) => k.id === source.skill);
  const spec = catalog.skills[at];
  if (spec?.levels[source.level + 1]) return [{ ...source, level: source.level + 1 }];
  const next = catalog.skills.slice(at + 1).find((k) => k.gen === spec?.gen);
  return next && [{ skill: next.id, level: levelOf(input, next.id) }];
}
function start(input: HostedInit) {
  const { ladder, settings, skills } = input;
  const rung = ladder ? clamp(Number(settings.startLevel ?? 0), ladder.length - 1) : 0;
  const from: readonly SumSource[] =
    ladder?.[rung] ?? skills.map((skill) => ({ skill, level: levelOf(input, skill) }));
  const first = deal(input, from, 0, []);
  return {
    input,
    pos: 0,
    index: 0,
    fresh: 0,
    fact: first.fact,
    /** The sums new cards have asked, oldest first. */
    used: [first.sum],
    /** Where the child's new cards come from now, and the solo level that names it. */
    from,
    rung,
    /** Where the latest new card came from. */
    source: first.source,
    /** Zooms in a row. */
    fast: 0,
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
/** Moves the child's level `by` steps; a skill, or the solo list, already at its end stays there. */
function moved({ input: { ladder, catalog }, from, rung }: State, by: number) {
  if (ladder) {
    const next = clamp(rung + by, ladder.length - 1);
    return { rung: next, from: ladder[next] as readonly SumSource[] };
  }
  return {
    rung,
    from: from.map((s) => ({
      ...s,
      level: clamp(s.level + by, getSkill(catalog, s.skill).levels.length - 1),
    })),
  };
}
const counts = (f: Fact) => !!f.again && !f.safe;
/** Missed sums not yet solved, the one on the card included. Three of them and the buggy holds the child. */
const unsolved = (s: State) => s.back.filter((b) => counts(b.fact)).length + Number(counts(s.fact));
/*
 * A host that reloads across a deploy must replay the same cards to the same score. A round saved by version 1 (ten
 * boosts to escape, caught at the third miss) keeps its rules and its view; one saved by any earlier version keeps
 * plain sums at a level that never moves.
 */
const tenBoost = (s: State) => s.input.legacy === 1;
const over = (s: State) => (tenBoost(s) ? s.pos === 10 || s.back.length === 3 : s.pos === COURSE);
function legacyAct(s: State, value: number): State {
  const index = s.index + 1;
  const ok = value === s.fact.solution;
  return {
    ...s,
    pos: s.pos + Number(ok),
    index,
    fact: deal(s.input, s.from, index, s.used).fact,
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
  version: 3,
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
    if (tenBoost(s)) return a.value === undefined ? s : legacyAct(s, a.value as number);
    const field = a.field as number[] | undefined;
    const waited = elapsedMs + s.spent;
    // Every card but the first appears after the pause, which is not the child's thinking time.
    const gap = s.index ? GAP_MS : 0;
    if (a.use) return useItem(s, field ?? [], waited);
    if (a.fork !== undefined) {
      if (!s.offer || waited < gap || waited >= gap + OFFER_MS) return s;
      // The card opens now, so all the time gone is the pause's.
      const rungs = a.fork ? harder(s) : undefined;
      const card = rungs && deal(s.input, rungs, s.fresh, s.used, true);
      // It takes the usual card's place among the sums asked. Same-questions children keep the usual one there, so
      // that the cards after it stay the same for all of them.
      const swapped = !!card && s.input.mode !== "same-questions";
      return {
        ...s,
        offer: false,
        hard: !!card,
        fact: card?.fact ?? s.fact,
        used: swapped ? [...s.used.slice(0, -1), card.sum] : s.used,
        spent: gap,
      };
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
    const fast = boost === 3 ? s.fast + 1 : 0;
    const by =
      s.input.legacy || s.input.mode === "same-questions" ? 0 : !ok ? -1 : fast === 2 ? 1 : 0;
    const level = moved(s, by);
    const fresh = due ? s.fresh : s.fresh + 1;
    const dealt = due ? null : deal(s.input, level.from, fresh, s.used);
    const streak = ok ? s.streak + 1 : 0;
    const got = !!field && ok && !s.item && pos < COURSE && streak % CRATE_EVERY === 0;
    const after: State = {
      ...s,
      pos,
      index,
      fresh,
      fact: due ?? (dealt as Dealt).fact,
      used: dealt ? [...s.used, dealt.sum] : s.used,
      ...level,
      source: dealt?.source ?? s.source,
      fast: fast % 2,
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
      unsolved(after) < 3 &&
      !!harder(after);
    return { ...after, offer, forks: s.forks + Number(offer) };
  },
  view(raw) {
    const s = raw as State;
    const prompt = over(s) ? "" : s.fact.text;
    if (tenBoost(s))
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
      kind: s.fact.kind,
      unsolved: unsolved(s),
      last: s.last && {
        text: s.last.text,
        solution: s.last.solution,
        kind: s.last.kind,
        again: counts(s.last),
      },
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
    const home = s.pos === (tenBoost(s) ? 10 : COURSE);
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
