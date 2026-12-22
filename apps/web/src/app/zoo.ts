import "./zoo.css";
import { t } from "@getsmartr/core";
import type { HostedSeat, PlayerRound, PlayerState } from "@getsmartr/rooms";
import { gameName, lang, ui } from "./i18n.ts";
import { formatClock } from "./view.ts";
import { ANIMALS, type Racer, zooAnimal, zooMap } from "./zoo-map.ts";

type Card = { text: string; kind?: "double" | "half" | undefined };
type Fact = Card & { solution: number; again?: boolean };
export type ZooView = {
  paces: number;
  course: number;
  gapMs: number;
  index: number;
  prompt: string;
  kind?: Card["kind"];
  limitMs: number;
  unsolved: number;
  last: Fact | null;
  right: boolean;
  boost: number;
  /** The host's time it last moved this child on, or of Go: `gapMs` later the card, or the offer, opens. */
  shownAt?: number;
  /* A host from before crates and shortcuts sends none of the rest. */
  gain?: number;
  item?: "" | keyof typeof ITEMS;
  got?: boolean;
  crateIn?: number;
  shield?: boolean;
  double?: boolean;
  /** How long a shortcut is on offer before the usual card opens; 0 when none is. */
  offerMs?: number;
  hard?: boolean;
};
type Race = Pick<PlayerState, "id" | "nickname"> & {
  offsetMs?: PlayerState["offsetMs"];
  hostAway?: boolean;
  lobby?: PlayerState["lobby"];
  results?: PlayerState["results"];
  round: null | {
    start: Pick<PlayerRound["start"], "durationMs" | "tables">;
    started: boolean;
    startsAtLocal: number;
    board?: PlayerRound["board"];
    hosted: Pick<HostedSeat, "view" | "ack" | "seq" | "resync"> | null;
  };
};
const word = (en: string, hu: string) => (lang() === "en" ? en : hu);
const BOOSTS = [
  ["Trot", "Ügetés"],
  ["Dash", "Vágta"],
  ["Zoom", "Száguldás"],
] as const;
const ITEMS = {
  leaf: ["Leaf shield", "Levélpajzs"],
  acorn: ["Golden acorn", "Aranymakk"],
  vine: ["Vine swing", "Indahinta"],
} as const;
const itemName = (item: keyof typeof ITEMS) => word(ITEMS[item][0], ITEMS[item][1]);
/** The card as the child reads it, with `answer` in its place once given. */
function written(text: string, kind: Card["kind"], answer?: number) {
  const parts = text.split(" ");
  const sum = kind
    ? t(lang(), `expr.${kind}`).replace("{x}", parts[kind === "half" ? 0 : 2] as string)
    : text;
  // A missing-number card carries its own equals sign.
  if (sum.includes("?")) return sum.replace("?", `${answer ?? "?"}`);
  return answer === undefined ? `${sum} =` : `${sum} = ${answer}`;
}
/**
 * A host still on the ten-boost game sends no version; it is drawn as a ten-pace race. A card time of one
 * millisecond has always run out, so the meter rests on +1, which is what every right answer earns there.
 */
function read(raw: Record<string, unknown>): ZooView {
  if (raw.version) return raw as ZooView;
  const old = raw as unknown as ZooView & { score: number; missed: unknown[] };
  return {
    ...old,
    paces: old.score,
    course: 10,
    gapMs: 3000,
    limitMs: 1,
    unsolved: old.missed.length,
    boost: Number(old.right),
  };
}
function boostName(tier: number, paces = tier) {
  const [en, hu] = BOOSTS[tier - 1] ?? BOOSTS[0];
  return `${word(en, hu)} +${paces}`;
}

/**
 * The four rivals drawn by name: the nearest two ahead and two behind, filled up from either side. One already on
 * screen keeps its place over an equally near one, so runners do not swap on every board.
 */
function rivals(rows: readonly Racer[], me: Racer, course: number, shown: readonly string[]) {
  const { id, score } = me;
  let pool = rows.filter((r) => r.id !== id);
  const running = pool.filter((r) => r.score < course);
  if (score < course && running.length) pool = running;
  const near = (a: Racer, b: Racer) =>
    Math.abs(a.score - score) - Math.abs(b.score - score) ||
    Number(shown.includes(b.id)) - Number(shown.includes(a.id)) ||
    a.id.localeCompare(b.id, "en", { numeric: true });
  pool.sort(near);
  const ahead = pool.filter((r) => r.score > score).slice(0, 2);
  const behind = pool.filter((r) => r.score <= score).slice(0, 2);
  return [...new Set([...ahead, ...behind, ...pool])].slice(0, 4).sort(near);
}

export function zooBoard(root: HTMLElement, send: (a: Record<string, unknown>) => void, solo = "") {
  const keys = [..."1234567890"].map((k) => `<button type="button" data-key="${k}">${k}</button>`);
  keys.splice(5, 0, `<button type="button" data-key="">⌫</button>`);
  root.innerHTML = `<section class="panel zoo">
    <div class="zoo-hud"><b></b><strong></strong><time></time></div><div data-map></div>
    <div class="zoo-stage" aria-hidden="true"><u></u><u></u><u></u><u></u>${"<i><s></s><em></em></i>".repeat(5)}<s></s>${"<q><s></s><em></em></q>".repeat(4)}<b></b></div>
    <div class="zoo-dock"><div class="zoo-say"><b role="status"></b><small></small></div><form hidden><label><strong data-fact></strong> <input inputmode="none" autocomplete="off" maxlength="4"></label><button type="button" class="zoo-item" hidden><s></s><span></span></button><div class="zoo-meter"><span></span><span></span><span></span></div><div class="zoo-fork" hidden><button type="button"></button><button type="button"></button><i></i></div><div class="zoo-pad">${keys.join("")}<button type="submit"></button></div></form>${solo}</div></section>`;
  const all = <T extends HTMLElement = HTMLElement>(q: string) => [...root.querySelectorAll<T>(q)];
  const get = <T extends HTMLElement = HTMLElement>(q: string) => all<T>(q)[0] as T;
  const form = get<HTMLFormElement>("form"),
    input = get<HTMLInputElement>("input"),
    stage = get(".zoo-stage"),
    say = get(".zoo-say b"),
    hint = get(".zoo-say small"),
    runners = all(".zoo-stage i"),
    pins = all("q"),
    meter = all(".zoo-meter span"),
    cart = get(".zoo-stage > s"),
    item = get<HTMLButtonElement>(".zoo-item"),
    fork = get(".zoo-fork"),
    forks = all<HTMLButtonElement>(".zoo-fork button");
  let v: ZooView | undefined,
    race: Race,
    waiting = true,
    start = 0,
    ends = 0,
    duration = 0,
    started = false,
    gap = 0,
    moved = 0,
    finished = false,
    // The card and the offer last focused; on this screen's clock, when the pause ends and when the card opens.
    card = -1,
    asked = -1,
    from = 0,
    opens = 0,
    // A vine swing is no answer, so it has its own moment and its own cry.
    swung = 0,
    swing = 0,
    blocked = false,
    slots: string[] = ["", "", "", ""];
  const showing = () => started && !finished && Date.now() >= opens && !!v?.prompt;
  const choosing = () =>
    started && !finished && !!v?.offerMs && Date.now() >= from && Date.now() < opens;
  const text = (el: Element, value: string) => {
    if (el.textContent !== value) el.textContent = value;
  };
  function controls() {
    const show = showing();
    const choice = choosing();
    form.hidden = !started || finished || !v;
    form.classList.toggle("off", !show && !choice);
    input.readOnly = !show || waiting;
    for (const b of all<HTMLButtonElement>(".zoo-pad button")) b.disabled = input.readOnly;
    text(get("[data-fact]"), show && v ? written(v.prompt, v.kind) : "…");
    get("label").hidden = get(".zoo-meter").hidden = choice;
    fork.hidden = !choice;
    for (const b of forks) b.disabled = waiting;
    const held = v?.item;
    item.disabled =
      !held ||
      waiting ||
      !started ||
      finished ||
      (v?.unsolved ?? 0) >= 3 ||
      (held === "leaf" && !!v?.shield) ||
      (held === "acorn" && !!v?.double);
    if (choice && v && asked !== v.index && !waiting) {
      asked = v.index;
      // The usual card, so an Enter typed out of habit changes nothing.
      forks[1]?.focus({ preventScroll: true });
    }
    if (!show || !v || card === v.index) return;
    card = v.index;
    // The box stays focused through the pause, and only a new focus makes a screen reader read the next sum.
    input.blur();
    input.focus({ preventScroll: true });
  }
  const pad = get(".zoo-pad");
  // Tapping a key must not take the focus, or a keyboard attached to a tablet stops typing.
  pad.onpointerdown = item.onpointerdown = (e) => e.preventDefault();
  /** Sends a move about the card on screen; the host's next view says what came of it. */
  function move(m: Record<string, unknown>) {
    if (!v || waiting || Date.now() >= ends) return;
    waiting = true;
    send({ index: v.index, ...m });
    controls();
  }
  item.onclick = () => {
    move({ use: true });
    if (showing()) input.focus({ preventScroll: true });
  };
  // The shortcut's button comes first.
  for (const [i, b] of forks.entries()) b.onclick = () => move({ fork: !i });
  pad.onclick = (e) => {
    const key = (e.target as HTMLElement).dataset.key;
    if (key === undefined || input.readOnly) return;
    input.value = key ? (input.value + key).slice(0, 4) : input.value.slice(0, -1);
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!input.readOnly && /^\d+$/.test(input.value)) move({ value: Number(input.value) });
  };
  function tick() {
    const now = Date.now();
    const between = now < from && !!v?.index;
    fork.style.setProperty("--left", String(Math.max(0, (opens - now) / (v?.offerMs || 1))));
    stage.classList.toggle("swing", now < swung);
    text(get("time"), formatClock(Math.min(duration, ends - now)));
    stage.classList.toggle("dash", now < moved && v?.boost === 3);
    stage.classList.toggle("boost", now < moved && !!v?.boost);
    stage.classList.toggle("trip", now < moved && v?.right === false);
    if (!finished && now >= ends) sync(race);
    const share = (now - opens) / (v?.limitMs ?? 1);
    let best = 0;
    meter.forEach((el, i) => {
      const fill = !showing() ? 0 : i ? Math.max(0, Math.min(1, 3 - i - 3 * share)) : 1;
      el.style.setProperty("--fill", String(fill));
      if (fill > 0) best = i;
    });
    for (const [i, el] of meter.entries()) el.classList.toggle("on", showing() && i === best);
    const count = Math.ceil((start - now) / 1000);
    let cry = "";
    if (v && v.paces === v.course) cry = word("Escaped!", "Megszöktél!");
    else if (finished) cry = "";
    else if (count > 0 && Number.isFinite(count)) cry = String(count);
    else if (now < swung) cry = `${itemName("vine")} +${swing}`;
    else if (between && v)
      cry = !v.right
        ? word("Oops!", "Hoppá!")
        : v.boost
          ? boostName(v.boost, v.gain)
          : word("Free!", "Szabad!");
    else if (now < start + 850) cry = word("Go!", "Rajt!");
    text(get(".zoo-stage b"), cry);
  }
  function draw(me: Racer, near: readonly Racer[]) {
    const narrow = stage.clientWidth < 560;
    const step = narrow ? 13 : 9;
    slots = slots.map((id) => (near.some((r) => r.id === id) ? id : ""));
    for (const r of near) if (!slots.includes(r.id)) slots[slots.indexOf("")] = r.id;
    const out = { behind: 0, ahead: 0 };
    let pin = 0;
    [me.id, ...slots].forEach((id, i) => {
      const el = runners[i] as HTMLElement;
      const r = i ? near.find((x) => x.id === id) : me;
      const d = r ? r.score - me.score : 0;
      const x = 37 + d * step;
      const away = !!r && i > 0 && (x < 8 || x > 92);
      el.hidden = !r || away;
      if (!r) return;
      const kind = ANIMALS[zooAnimal(r)];
      if (away) {
        const q = pins[pin++] as HTMLElement;
        const side = d > 0 ? "ahead" : "behind";
        q.hidden = false;
        q.className = `${side} ${kind}`;
        q.style.setProperty("--n", String(out[side]++));
        text(q.lastElementChild as Element, `${d > 0 ? "+" : "−"}${Math.abs(d)}`);
        return;
      }
      el.className = `${kind}${i ? "" : " me"}${r.score === v?.course ? " home" : ""}`;
      el.style.left = `${x}%`;
      text(el.lastElementChild as Element, i ? r.nickname : word("You", "Te"));
    });
    for (const q of pins.slice(pin)) q.hidden = true;
    stage.style.setProperty("--run", String(me.score * step));
  }
  function sync(s: Race, previous?: ZooView) {
    race = s;
    const r = s.round,
      h = r?.hosted;
    const old = v;
    const seen = h?.view as Record<string, unknown> | null | undefined;
    // `previous` is the view as the host sent it, from before the results took the round away.
    const sent = seen ?? (previous as Record<string, unknown> | undefined);
    const next = sent ? read(sent) : v;
    // With no host time (an older host) the pause counts from when the view arrived.
    const arrived = next && next.index !== v?.index ? Date.now() : undefined;
    if (old && next && next.index === old.index && next.paces > old.paces) {
      swing = next.paces - old.paces;
      swung = Date.now() + 1200;
    }
    if (old && next && next.index > old.index) blocked = !!old.shield && !next.right;
    v = next;
    started = !!r?.started;
    start = r?.startsAtLocal ?? 0;
    duration = r?.start.durationMs ?? 0;
    ends = start + duration;
    waiting = !h || h.ack < h.seq || !!h.resync || !!s.hostAway;
    const score = v?.paces ?? 0;
    // Before the first view nobody has moved, so any course draws the start.
    const course = v?.course ?? 1;
    const free = score === course;
    const held = (v?.unsolved ?? 0) >= 3;
    // The host deals no further card once a race is over.
    finished = free || !r || Date.now() >= ends || v?.prompt === "";
    const id = s.id ?? "p1";
    const board = r?.board?.length ? r.board : (s.results?.results ?? []);
    // Before the first board only the seats are public; the lobby has their generated names.
    const rows: Racer[] = board.length
      ? [...board]
      : (r?.start.tables ?? [])
          .flatMap((t) => t.seats)
          .map((seat) => ({
            id: seat,
            score: 0,
            nickname: s.lobby?.find((p) => p.id === seat)?.nickname ?? "",
          }));
    const me = { id, nickname: s.nickname, score };
    const at = rows.findIndex((x) => x.id === id);
    if (at < 0) rows.push(me);
    else rows[at] = me;
    const near = rivals(rows, me, course, slots);
    const own = board.find((x) => x.id === id);
    const tied = board.some((x) => x.id !== id && x.rank === own?.rank);
    text(get(".zoo-hud b"), gameName("zoo"));
    text(
      get(".zoo-hud strong"),
      solo
        ? word("Solo", "Egyedül")
        : own
          ? ui(tied ? "placeTied" : "place", { rank: own.rank, total: board.length })
          : `${rows.length} ${word("racers", "versenyző")}`,
    );
    get("[data-map]").innerHTML = zooMap(
      rows,
      course,
      word(
        `${rows.length} on the trail. You are ${score} of ${course} paces along.`,
        `${rows.length} futó az ösvényen. Te ${score} lépésnél jársz a ${course} lépésből.`,
      ),
      id,
      new Set(near.map((x) => x.id)),
    );
    text(get("[type=submit]"), word("Go", "Kész"));
    get("[data-key='']").setAttribute("aria-label", word("Delete", "Törlés"));
    for (const [i, el] of meter.entries()) text(el, boostName(i + 1));
    const shortcut = word("Shortcut +2", "Rövidút +2");
    text(forks[0] as Element, shortcut);
    text(forks[1] as Element, word("My card", "Sima út"));
    const holding = v?.item;
    item.hidden = !v?.crateIn;
    item.dataset.item = holding || "crate";
    const label = holding
      ? itemName(holding)
      : word(`Crate in ${v?.crateIn}`, `Láda: még ${v?.crateIn}`);
    text(item.lastElementChild as Element, label);
    // A board broadcast, repeat acknowledgement or reconnect is not another accepted answer.
    if (v && old && v.index > old.index) {
      input.value = "";
      moved = Date.now() + 1200;
    }
    if (v) {
      // The first card has no pause, though a host from before crates and shortcuts still names one.
      const pause = v.index ? v.gapMs : 0;
      if (v.shownAt !== undefined) from = v.shownAt - (s.offsetMs ?? 0) + pause;
      else if (arrived !== undefined) from = arrived + pause;
      opens = from + (v.offerMs ?? 0);
    }
    clearTimeout(gap);
    const now = Date.now();
    const between = !finished && now < from && !!v?.index;
    if (!finished && now < opens && opens !== Number.POSITIVE_INFINITY)
      gap = window.setTimeout(() => sync(race), (now < from ? from : opens) - now);
    if (finished) moved = 0;
    stage.className = `zoo-stage ${free ? "escaped" : finished ? "over" : started ? "running" : "ready"}`;
    stage.dataset.armed = `${v?.shield ? "leaf " : ""}${v?.double ? "acorn" : ""}`;
    stage.dataset.zone = free
      ? "falls"
      : (["zoo", "forest", "jungle"][Math.floor(score / 8)] ?? "");
    cart.dataset.at = free ? "0" : String(Math.min(3, v?.unsolved ?? 0));
    draw(me, near);
    const trapped = word(
      "The buggy holds you. One right answer sets you free.",
      "A kisautó fogva tart. Egy jó válasz, és szabad vagy.",
    );
    const closest = near[0];
    let big: string;
    let small = "";
    if (free) big = word("You reached the waterfall!", "Elérted a vízesést!");
    else if (finished) big = word("Round over.", "Vége a fordulónak.");
    else if (start === Infinity) {
      big = word("Ready for the waterfall?", "Irány a vízesés?");
      small = word("Quick answers go further.", "A gyors válasz messzebbre visz.");
    } else if (!started) big = ui("getReady");
    else if (between && v?.last) {
      const fact = written(v.last.text, v.last.kind, v.last.solution);
      if (!v.right) {
        big = fact;
        small = held
          ? trapped
          : blocked
            ? word("Leaf shield: no buggy.", "Levélpajzs: nincs kisautó.")
            : word("It will come back.", "Később visszatér.");
      } else {
        big = v.boost ? boostName(v.boost, v.gain) : word("You are free!", "Kiszabadultál!");
        small = v.last.again
          ? word("Solved. The buggy drops back.", "Megoldottad. A kisautó lemarad.")
          : v.got && v.item
            ? word(`Crate! ${itemName(v.item)}`, `Láda! ${itemName(v.item)}`)
            : fact;
      }
    } else if (choosing()) {
      big = word("A shortcut!", "Rövidút!");
      small = word("A harder card for 2 extra paces?", "Nehezebb kártya 2 plusz lépésért?");
    } else {
      const d = closest ? closest.score - score : 0;
      const n = Math.abs(d);
      const name = closest?.nickname;
      big = !closest
        ? word(`${course - score} to the waterfall`, `Még ${course - score} lépés a vízesésig`)
        : !d
          ? word(`Level with ${name}`, `Fej fej mellett: ${name}`)
          : d > 0
            ? word(`${n} behind ${name}`, `${name} ${n} lépéssel előtted`)
            : word(`${n} ahead of ${name}`, `${name} ${n} lépéssel mögötted`);
      small = held
        ? trapped
        : v?.hard
          ? shortcut
          : v?.double
            ? word("Next right answer: double.", "A következő jó válasz duplán ér.")
            : v?.shield
              ? itemName("leaf")
              : word("Quick answers go further.", "A gyors válasz messzebbre visz.");
    }
    text(say, big);
    text(hint, small);
    controls();
    tick();
  }
  return {
    root,
    stop() {
      clearTimeout(gap);
    },
    tick,
    sync,
  };
}
