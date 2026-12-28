import { BEYOND, generateQuestion, getSkill } from "@getsmartr/core";
import * as z from "zod/mini";
import {
  type GameDriver,
  type HostedInit,
  type SumSource,
  ZOO_COURSE,
  ZOO_LONG_COURSE,
  ZOO_OLD_LONG_COURSE,
} from "./driver.ts";

/** The pause between a child's cards, which is left out of the child's answer time. */
const GAP_MS = 3000;
/** How early a move may reach the host and still count: a child's page opens its card by an estimate of this clock. */
const EARLY_MS = 500;
/** How long the choice is on screen after the pause; then the usual card opens by itself. */
const OFFER_MS = 5000;
const CRATE_EVERY = 3;
/**
 * The order crates bring their boosts in, two at a time, the same for every child. The vine is no crate's: three
 * right answers in a row always shake off the buggy first, so it is offered as the buggy takes hold instead.
 */
const BOOSTS = ["leaf", "slow", "owl", "acorn", "fireflies"] as const;
export type Boost = (typeof BOOSTS)[number] | "vine";
/** What a harder sum pays on top of its speed, and what the vine swing adds. */
const HARDER = 3;
const SWING = 2;
/** The sums or right answers a tortoise or an owl lasts. */
const LASTS = 3;
/** The paces on the long course at which stepping stones open. */
const STONES_AT = [20, 40];
/** The paces at which a round saved before version 7 offers a shortcut, by course. */
const FORKS: Record<number, number[]> = {
  [ZOO_COURSE]: [0.3 * ZOO_COURSE, 0.63 * ZOO_COURSE],
  [ZOO_OLD_LONG_COURSE]: [10, 20, 30, 40, 50],
};
/** The extra-long jumps' paces, by the stones picked: 1 for each stone landed, the rest on the last. */
const STONES = [2, 5, 9];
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
  const { catalog, mode, seats, seed } = input;
  const legacy = fixedSums(input);
  const seat = seats[0];
  if (!from.length || !seat) throw new RangeError("Zoo Escape needs arithmetic");
  const deck = mode === "same-questions" ? seed : `${seed}|${seat.id}`;
  // A round saved before levels moved must be dealt the same plain sums after a host reloads across the deploy, and
  // its level stays put in `act`.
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
/** Version 3 changed how sums are dealt; only rounds saved before it keep the old way. */
const fixedSums = ({ legacy }: HostedInit) => legacy !== undefined && legacy < 3;
function levelOf({ mode, levels, seats }: HostedInit, skill: string): number {
  return (mode === "same-questions" ? levels : seats[0]?.levels)?.[skill] ?? levels[skill] ?? 0;
}
/**
 * Where a harder card comes from: one rung above `source`. In solo that is the next level of the list.
 * In a room it is the source's skill a level up from where the child has got to, or at that skill's top the next skill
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
/** The source above the top: the same operation, with bigger numbers than any level has. */
function beyond({ source: { skill, level } }: { source: SumSource }): SumSource[] {
  return [{ skill, level, params: BEYOND }];
}
function start(given: HostedInit) {
  const { ladder, settings, skills } = given;
  // A knockout carried over the update still names the old long course: its later heats keep the old rules.
  const input =
    given.legacy === undefined && settings.course === ZOO_OLD_LONG_COURSE
      ? { ...given, legacy: 6 }
      : given;
  const rung = ladder ? clamp(Number(settings.startLevel ?? 0), ladder.length - 1) : 0;
  const from: readonly SumSource[] =
    ladder?.[rung] ?? skills.map((skill) => ({ skill, level: levelOf(input, skill) }));
  const first = deal(input, from, 0, []);
  return {
    input,
    // A round saved on the old long course, and a knockout carried over an update, still name it.
    course:
      settings.course === ZOO_LONG_COURSE || settings.course === ZOO_OLD_LONG_COURSE
        ? Number(settings.course)
        : ZOO_COURSE,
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
    /** Right answers still to count as Zoom, and sums the owl still helps with. */
    slow: 0,
    owl: 0,
    fireflies: 0,
    stars: 0,
    /** Crates offered so far, the boosts on offer now and the one the card on screen wins. */
    crates: 0,
    pair: [] as Boost[],
    pick: undefined as Boost | undefined,
    /** The operation of the latest harder sum a boost brought, by the catalog's name for it. */
    asked: undefined as string | undefined,
    /** The boost the last answered card was for. */
    tried: undefined as Boost | undefined,
    /** The harder sums solved for a boost, written out. */
    cracked: [] as string[],
    /** Shortcuts, or from version 7 stepping stones, offered so far. */
    forks: 0,
    offer: false,
    /** The card is a shortcut's. */
    hard: false,
    /** The stepping stones picked, and how many of them are landed; both 0 away from the river. */
    run: 0,
    hop: 0,
    /** In a knockout, the host's time at which the child got as far as they are, which settles ties. */
    reached: undefined as number | undefined,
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
const over = (s: State) => s.pos === s.course;
/** Crates a child cracks, rather than free ones and shortcuts; an older saved round keeps its own rules. */
const cracks = ({ input }: State) => (input.legacy ?? 7) >= 7;
/** The 5-minute race has stepping stones at every other offer; a round saved before they came keeps its offers. */
const stonesOn = ({ course, input }: State) => course !== ZOO_COURSE && (input.legacy ?? 5) >= 5;
const stoneOffer = (s: State) => s.offer && stonesOn(s) && (cracks(s) || s.forks % 2 === 0);
/** A crate's boosts: those not already at work, starting two further round the list at every crate. */
function offered(s: State): Boost[] {
  const busy = {
    leaf: s.shield,
    slow: !!s.slow,
    owl: !!s.owl,
    acorn: s.double,
    fireflies: !!s.fireflies,
  };
  const boosts = (s.input.legacy ?? 8) < 8 ? BOOSTS.slice(0, 4) : BOOSTS;
  const turn = boosts.map(
    (_, i) => boosts[(2 * s.crates + i) % boosts.length] as (typeof BOOSTS)[number],
  );
  return turn.filter((b) => !busy[b]).slice(0, 2);
}
/** The harder sum's card takes the usual one's place, or the usual one stays when the child passes. */
function swapped(s: State, rungs: readonly SumSource[] | undefined) {
  const card = rungs && deal(s.input, rungs, s.fresh, s.used, true);
  if (!card) return { fact: s.fact, used: s.used, back: s.back };
  // A returned sum waits one card more, still counted, so passing it over never frees a child from the buggy.
  const returned = !!s.fact.again;
  const back = returned ? [{ at: s.index, fact: s.fact }, ...s.back] : s.back;
  // Same-questions children keep the usual sum among those asked, so the cards after it stay the same for all.
  if (s.input.mode === "same-questions") return { fact: card.fact, used: s.used, back };
  return { fact: card.fact, used: [...s.used.slice(0, returned ? undefined : -1), card.sum], back };
}
/**
 * A boost's harder sum: a rung above the usual cards, of the operation after the last one's. A child who is always
 * right lights a crate every fourth card, so with two or four operations the usual card's own would never change.
 */
function cracking(s: State) {
  // A round saved before version 9 drew it from the usual card's operation, and that card was lost.
  if ((s.input.legacy ?? 9) < 9) return swapped(s, harder(s) ?? beyond(s));
  const rungs = s.from.flatMap((source) => harder({ ...s, source }) ?? beyond({ source }));
  const op = ({ skill }: SumSource) => getSkill(s.input.catalog, skill).gen;
  const ops = [...new Set(rungs.map(op))];
  // Alone, the next level may hold none of this one's operations.
  const next = s.asked ? ops.indexOf(s.asked) + 1 : Math.max(0, ops.indexOf(op(s.source)));
  const asked = ops[next % ops.length];
  const card = swapped(
    s,
    rungs.filter((r) => op(r) === asked),
  );
  if (s.fact.again) return { ...card, asked };
  // The usual card is dealt again after this one: dropping it would leave its operation out of the race's mix.
  const used = s.input.mode === "same-questions" ? s.used.slice(0, -1) : card.used;
  return { ...card, asked, used, fresh: s.fresh - 1 };
}
/**
 * Before version 7 a crate was free and held what the place in the class earned: the leader a leaf shield, the last two a vine swing when three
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
  return { ...used, pos: Math.min(s.pos + 5, s.course, ...rivals.filter((p) => p > s.pos)) };
}
/** What a version 7 answer puts on offer: the vine to a child just caught, a lit crate, then stepping stones. */
function offering(s: State, due: boolean, caught: boolean): State {
  if (caught) return { ...s, pair: ["vine"] };
  // A returned sum is never replaced, and a run of stones is finished first.
  if (due || s.hop < s.run || over(s) || unsolved(s) >= 3) return s;
  if (s.ok && s.streak >= CRATE_EVERY) {
    const pair = offered(s);
    if (pair.length) return { ...s, pair, crates: s.crates + 1, streak: 0 };
  }
  if (!stonesOn(s) || s.pos < (STONES_AT[s.forks] ?? s.course)) return s;
  return { ...s, offer: true, forks: s.forks + 1 };
}
/** A child's move; the same state comes back when it is not allowed now. */
function step(s: State, a: Record<string, unknown>, elapsedMs: number): State {
  if (a.index !== s.index || over(s)) return s;
  const field = a.field as number[] | undefined;
  const waited = elapsedMs + s.spent;
  // Every card but the first appears after the pause, which is not the child's thinking time.
  const gap = s.index ? GAP_MS : 0;
  if (a.use) return useItem(s, field ?? [], waited);
  // A page from before crates shows one as a shortcut: "take" wins a boost, "my card" passes.
  const old = a.boost === undefined && a.fork !== undefined && !!s.pair.length;
  if (a.boost !== undefined || old) {
    // That page cannot draw the owl's hints, so it never wins the owl: a tortoise always works without it.
    const pick = old
      ? a.fork
        ? (s.pair.find((b) => b !== "owl") ?? "slow")
        : undefined
      : s.pair[Number(a.boost) - 1];
    // Offered from the answer that earned it, for the 3 s pause and 5 s more; the pause is always in it, as no
    // crate comes before the first card. A boost gets 2 s more, for a tap made while the choice showed and held up
    // on its way. A pass gets none: the usual sum is on screen by then, and accepting it would restart its clock.
    // A boost number that picks nothing is never in time. Written as numbers: the race has no byte to spare.
    if (!s.pair.length || waited >= (pick ? 10_000 : a.boost ? 0 : 8_000)) return s;
    const card = pick ? cracking(s) : undefined;
    // The card still waits for the end of the pause.
    return { ...s, ...card, pair: [], pick, spent: Math.min(waited, gap) };
  }
  if (a.fork !== undefined || a.stones !== undefined) {
    const run = a.stones as number | undefined;
    if (!s.offer || stoneOffer(s) !== (run !== undefined) || waited < gap - EARLY_MS) return s;
    // A pick can be delayed in transit; a pass must not restart the usual card's clock.
    if (waited >= gap + OFFER_MS + (run !== undefined || a.fork ? 2_000 : 0)) return s;
    // The card opens now, so all the time gone is the pause's.
    if (run !== undefined)
      return STONES[run - 1] ? { ...s, offer: false, run, hop: 0, spent: gap } : s;
    const rungs = a.fork ? harder(s) : undefined;
    return { ...s, ...swapped(s, rungs), offer: false, hard: !!rungs, spent: gap };
  }
  const open = gap + (s.offer || s.pair.length ? OFFER_MS : 0);
  // The next card opens once the pause, and any offer, has passed.
  if (a.value === undefined || waited < open - EARLY_MS) return s;
  const f = s.fact;
  const ok = a.value === f.solution;
  const index = s.index + 1;
  const held = unsolved(s) >= 3;
  const speed =
    !ok || held ? 0 : Math.max(1, Math.min(3, 3 - Math.floor((3 * (waited - open)) / f.limitMs)));
  // A miss, or a rescue, ends the run of stones; the paces already landed stay.
  const stone = !!speed && s.hop < s.run;
  // A tortoise makes any right answer off the stones a Zoom.
  const boost = speed && s.slow && !stone ? 3 : speed;
  const won = ok ? s.pick : undefined;
  const run = stone ? s.run : 0;
  const hop = stone ? s.hop + 1 : 0;
  // The vine is only ever offered to a held child, whose right answer has no speed paces of its own.
  const gain = stone
    ? hop < run
      ? 1
      : (STONES[run - 1] as number) - run + 1
    : won === "vine"
      ? HARDER * (s.double ? 2 : 1) + SWING
      : boost && (boost + (s.pick ? HARDER : s.hard ? 2 : 0)) * (s.double ? 2 : 1);
  const pos = Math.min(s.course, s.pos + gain);
  // A miss returns after two other cards. The right answer that ends a hold clears every miss.
  // A missed harder sum costs nothing, so it leaves the leaf for a later miss.
  const free = !ok && !!s.pick;
  let back = s.back;
  if (!ok) {
    // Before version 6 a sum that had already returned once used the leaf up and still counted.
    const safe = free || (s.shield && ((s.input.legacy ?? 7) >= 6 || !f.again || !!f.safe));
    back = [...back, { at: index + 2, fact: { ...f, again: true as const, safe } }];
  } else if (won === "vine") back = back.map((b) => ({ ...b, fact: { ...b.fact, safe: true } }));
  else if (held) back = [];
  const due = back[0] && back[0].at <= index ? back[0].fact : null;
  // The level climbs on real speed, not on a tortoise's.
  const fast = speed === 3 ? s.fast + 1 : 0;
  const by =
    fixedSums(s.input) || s.input.mode === "same-questions" || free
      ? 0
      : !ok
        ? -1
        : fast === 2
          ? 1
          : 0;
  const level = moved(s, by);
  const fresh = due ? s.fresh : s.fresh + 1;
  const dealt = due ? null : deal(s.input, level.from, fresh, s.used);
  const crated = cracks(s);
  // A harder sum starts the lights afresh, and a miss the leaf takes leaves them lit.
  const streak = s.pick ? 0 : ok ? s.streak + 1 : crated && s.shield ? s.streak : 0;
  const got = !crated && !!field && ok && !s.item && pos < s.course && streak % CRATE_EVERY === 0;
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
    shield: (s.shield && (ok || free)) || won === "leaf",
    slow: won === "slow" ? LASTS : s.slow - Number(!!s.slow && !!boost && !stone),
    owl: won === "owl" ? LASTS : Math.max(0, s.owl - 1),
    stars: s.stars + Number(!!won) + Number(ok && s.fireflies > 0),
    fireflies: won === "fireflies" ? LASTS : s.fireflies - Number(ok && s.fireflies > 0),
    // Neither a freeing answer nor a stone is doubled, so the acorn waits; a vine's harder sum takes it.
    double: (s.double && (stone || !(boost || won === "vine"))) || won === "acorn",
    pair: [],
    pick: undefined,
    tried: s.pick,
    cracked: won ? [...s.cracked, `${f.text} = ${f.solution}`] : s.cracked,
    offer: false,
    hard: false,
    run,
    hop,
    spent: 0,
  };
  if (crated) return offering(after, !!due, !held && unsolved(after) >= 3);
  const at = stonesOn(s) || s.course !== ZOO_OLD_LONG_COURSE ? FORKS[s.course] : [10, 30, 50];
  const stones = stonesOn(s);
  let next = s.forks;
  // A shortcut with no harder card to deal must not hold back the stones after it.
  if (stones && !(next % 2) && !harder(after) && pos >= (at?.[next + 1] ?? s.course)) next++;
  const offer =
    !!field &&
    !due &&
    hop >= run &&
    pos < s.course &&
    pos >= (at?.[next] ?? s.course) &&
    unsolved(after) < 3 &&
    ((stones && next % 2 === 1) || !!harder(after));
  return { ...after, offer, forks: offer ? next + 1 : s.forks };
}
export const driver: GameDriver = {
  id: "zoo",
  kind: "solo",
  version: 9,
  timed: true,
  seats: { min: 1, max: 1 },
  actionSchema: z.object({
    index: z.int(),
    value: z.optional(z.int()),
    use: z.optional(z.boolean()),
    fork: z.optional(z.boolean()),
    boost: z.optional(z.int()),
    stones: z.optional(z.int()),
  }),
  init: start,
  /*
   * The others' paces go into the logged action, only where they decide something, because a reload replays each
   * child's log on its own. An action without `field` was logged before there were crates and shortcuts, and
   * replays without them.
   */
  stamp(raw, a, tables, at) {
    const s = raw as State;
    const needed = !cracks(s) && (a.use ? s.item === "vine" : (s.streak + 1) % CRATE_EVERY === 0);
    return {
      ...a,
      // Later than every earlier advance, so two in one millisecond keep the order the host took them in.
      at: Math.max(at ?? 0, ...tables.map((t) => ((t.state as State).reached ?? 0) + 1)),
      field: needed ? tables.filter((t) => t.state !== raw).map((t) => (t.state as State).pos) : [],
    };
  },
  act(raw, _seat, a, elapsedMs) {
    const s = raw as State;
    const next = step(s, a, elapsedMs);
    return next.pos > s.pos ? { ...next, reached: a.at as number | undefined } : next;
  },
  // A knockout's finish closes once as many of those still in are home as there are places.
  closed(tables) {
    const { places, cup } = ((tables[0] as { state: unknown }).state as State).input.settings;
    // Without a knockout there are no places, and nothing reaches NaN.
    return (
      tables.filter((t, i) => Math.floor(Number(cup) / 2 ** i) % 2 && over(t.state as State))
        .length >= Number(places)
    );
  },
  view(raw) {
    const s = raw as State;
    const prompt = over(s) ? "" : s.fact.text;
    return {
      // A page loaded before the ten-boost rules went takes a view without this for a ten-boost one.
      version: 2,
      paces: s.pos,
      course: s.course,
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
      crateIn: cracks(s)
        ? Math.max(0, CRATE_EVERY - s.streak)
        : CRATE_EVERY - (s.streak % CRATE_EVERY),
      ...(cracks(s)
        ? {
            pair: s.pair,
            pick: s.pick,
            tried: s.tried,
            slow: s.slow,
            owl: s.owl,
            ...((s.input.legacy ?? 8) >= 8 ? { stars: s.stars, fireflies: s.fireflies } : {}),
            cracked: s.cracked,
          }
        : {}),
      shield: s.shield,
      double: s.double,
      offerMs: s.offer || s.pair.length ? OFFER_MS : 0,
      stones: stoneOffer(s),
      run: s.run,
      hop: s.hop,
      hard: s.hard,
    };
  },
  finished(raw) {
    return over(raw as State);
  },
  result(raw, _id, obs) {
    const s = raw as State;
    const home = over(s);
    // In a knockout every tie goes to whoever got there first, home or not.
    const at = s.input.settings.places ? s.reached : home ? obs?.finishMs : null;
    return {
      score: s.pos,
      unit: "boosts",
      right: s.right,
      wrong: s.wrong,
      learner: null,
      finished: home,
      tiebreak: at == null ? null : { value: at, order: "lower" },
    };
  },
};
