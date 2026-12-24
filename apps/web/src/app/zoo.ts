import "./zoo.css";
import { t } from "@getsmartr/core";
import type { HostedSeat, PlayerRound, PlayerState } from "@getsmartr/rooms";
import { gameName, lang, ui, word } from "./i18n.ts";
import { formatClock } from "./view.ts";
import type { Ghost } from "./zoo-ghost.ts";
import { ANIMALS, type Racer, zooAnimal } from "./zoo-map.ts";
import { owlSteps } from "./zoo-owl.ts";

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
  /**
   * The host's time it last moved this child on, or of Go: `gapMs` later the card, or the offer, opens. Missing
   * only before Go, when no card shows.
   */
  shownAt?: number;
  /* A host from before version 7, or one finishing a round begun then, sends none of these: crates there are free. */
  /** The boosts a lit crate offers now. */
  pair?: Boost[];
  /** The boost the card on screen wins, and the one the last answered card was for. */
  pick?: Boost | undefined;
  tried?: Boost | undefined;
  /** Right answers a tortoise still speeds, and cards the owl still helps with. */
  slow?: number;
  owl?: number;
  /** The harder sums solved for a boost. */
  cracked?: string[];
  /* A host from before crates and shortcuts sends none of the rest. */
  gain?: number;
  item?: "" | "leaf" | "acorn" | "vine";
  got?: boolean;
  crateIn?: number;
  shield?: boolean;
  double?: boolean;
  /** How long a choice is on offer before the usual card opens; 0 when none is. */
  offerMs?: number;
  hard?: boolean;
  /** The offer is stepping stones; `run` of them were picked and `hop` are landed. */
  stones?: boolean;
  run?: number;
  hop?: number;
};
type Race = Pick<PlayerState, "id" | "nickname"> & {
  offsetMs?: PlayerState["offsetMs"];
  hostAway?: boolean;
  lobby?: PlayerState["lobby"];
  results?: PlayerState["results"];
  /** A child alone runs against their last race, which no board, count or place knows about. */
  ghost?: Ghost | undefined;
  round: null | {
    start: Pick<PlayerRound["start"], "durationMs" | "tables" | "settings"> & { roundId?: number };
    started: boolean;
    startsAtLocal: number;
    board?: PlayerRound["board"];
    hosted: Pick<HostedSeat, "view" | "ack" | "seq" | "resync"> | null;
  };
};
const BOOSTS = [
  ["Trot", "Ügetés"],
  ["Dash", "Vágta"],
  ["Zoom", "Száguldás"],
] satisfies [string, string][];
/** The paces of one, two and three stones, as the host pays them. */
const STONES = [2, 5, 9];
/** Each boost's name and what it does, in English and Hungarian. */
const ITEMS = {
  leaf: [
    ["Leaf shield", "Levélpajzs"],
    ["One miss does no harm", "Egy hiba nem árt"],
  ],
  slow: [
    ["Tortoise time", "Teknősidő"],
    ["3 answers, no hurry", "3 válasz sietség nélkül"],
  ],
  owl: [
    ["Wise owl", "Bölcs bagoly"],
    ["Hints for 3 sums", "Segítség 3 feladathoz"],
  ],
  acorn: [
    ["Golden acorn", "Aranymakk"],
    ["Next one is double", "A következő duplán ér"],
  ],
  vine: [
    ["Vine swing", "Indahinta"],
    ["Swing free and run 5", "Kiszabadít, és 5 lépés"],
  ],
} satisfies Record<string, [[string, string], [string, string]]>;
type Boost = keyof typeof ITEMS;
const itemName = (item: Boost) => word(...(ITEMS[item][0] as [string, string]));
const itemDoes = (item: Boost) => word(...(ITEMS[item][1] as [string, string]));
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
const stone = (n: number, run: number) => word(`Stone ${n} of ${run}`, `Kő: ${n} / ${run}`);
/** What a landed stone is called; the last one names the whole jump. */
function landed({ run = 0, hop = 0 }: ZooView) {
  return hop < run
    ? stone(hop, run)
    : word(`Across! +${STONES[run - 1]}`, `Átértél! +${STONES[run - 1]}`);
}
function boostName(tier: number, paces = tier) {
  return `${word(...((BOOSTS[tier - 1] ?? BOOSTS[0]) as [string, string]))} +${paces}`;
}

/*
 * The stage is measured in units of its own: 518 of them make the scenery's height, and it is never narrower than
 * 700 of them, so a tall phone shows as many runners as a wide screen instead of a giant one.
 */
const UNITS_HIGH = 518,
  UNITS_WIDE = 700,
  PACE = 110,
  /** A lane is a step up and a body to the right of the one before, so level racers hide no face. */
  LANE = 98,
  RISE = 28,
  FOOT = 80;
/** How long a run of `paces` takes; the runner, the ground and the map all share it. */
const paceMs = (paces: number) => Math.min(1500, 450 + 230 * paces);

/**
 * Up to four rivals drawn by name, at most two of them behind: the nearest, one already on screen kept over an equally
 * near one so runners do not swap on every board. In race order, so a racer further on stands further right.
 */
function rivals(
  rows: readonly Racer[],
  me: Racer,
  course: number,
  shown: ReadonlyMap<string, unknown>,
) {
  const { id, score } = me;
  const pool = rows
    .filter((r) => r.id !== id && (score === course || r.score < course))
    .sort(
      (a, b) =>
        Math.abs(a.score - score) - Math.abs(b.score - score) ||
        Number(shown.has(b.id)) - Number(shown.has(a.id)) ||
        a.id.localeCompare(b.id, "en", { numeric: true }),
    );
  const chase = pool.filter((r) => r.score < score).slice(0, 2);
  return pool
    .filter((r) => r.score >= score || chase.includes(r))
    .slice(0, 4)
    .sort((a, b) => a.score - b.score || a.id.localeCompare(b.id, "en", { numeric: true }));
}

export function zooBoard(root: HTMLElement, send: (a: Record<string, unknown>) => void, solo = "") {
  // Four to a row: 1 2 3 delete, 4 5 6 0, 7 8 9 Go.
  const keys = [..."123 4560789"].map((k) =>
    k === " "
      ? `<button type="button" data-key="">⌫</button>`
      : `<button type="button" data-key="${k}">${k}</button>`,
  );
  // The template's lines end in a backslash and start at the margin: indentation would be sent to every child.
  root.innerHTML = `<section class="panel zoo">\
<div class="zoo-view"><div class="zoo-hud"><b></b><strong></strong><time></time><button type="button" class="zoo-full">⛶</button><button type="button" class="zoo-shrink"></button></div>\
<div class="zoo-map" role="img"><div><span></span><i></i><b></b></div></div>\
<div class="zoo-stage" aria-hidden="true">${"<u></u>".repeat(8)}<s class="zoo-post"></s><s class="zoo-post"></s><s class="zoo-gate"></s><s class="zoo-cart"></s><i class="me"><s></s><span></span><span></span><em></em></i>${"<q><s></s><s></s><s></s><em></em></q>".repeat(3)}<b></b></div></div>\
<div class="zoo-dock"><div class="zoo-say"><b role="status"></b><small></small></div><div class="zoo-cracked" hidden><small></small><ul></ul></div><form hidden><div class="zoo-ask"><label><strong data-fact></strong> <input inputmode="none" autocomplete="off" maxlength="4"></label><button type="button" class="zoo-item" hidden><s></s><span></span></button><div class="zoo-meter"><span></span><span></span><span></span></div><div class="zoo-fork" role="group" tabindex="-1" hidden>${"<button type=button><b></b><small></small></button>".repeat(3)}<i></i></div></div><div class="zoo-pad">${keys.join("")}<button type="submit"></button></div></form>${solo}</div></section>`;
  const all = <T extends HTMLElement = HTMLElement>(q: string) => [...root.querySelectorAll<T>(q)];
  const get = <T extends HTMLElement = HTMLElement>(q: string) => all<T>(q)[0] as T;
  const form = get<HTMLFormElement>("form"),
    input = get<HTMLInputElement>("input"),
    stage = get(".zoo-stage"),
    say = get(".zoo-say b"),
    hint = get(".zoo-say small"),
    me = get(".zoo-stage .me"),
    packs = all("q"),
    meter = all(".zoo-meter span"),
    cart = get(".zoo-cart"),
    mark = get(".zoo-map i"),
    piles = get(".zoo-map span"),
    posts = all(".zoo-post"),
    full = get<HTMLButtonElement>(".zoo-full"),
    shrink = get<HTMLButtonElement>(".zoo-shrink"),
    item = get<HTMLButtonElement>(".zoo-item"),
    fork = get(".zoo-fork"),
    forks = all<HTMLButtonElement>(".zoo-fork button"),
    cracked = get(".zoo-cracked");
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
    // A missed harder sum costs nothing, so the runner neither trips nor slows.
    calm = false,
    // The ground's playback rate, 1 at a cruise.
    speed = 1,
    filled = false,
    /** The Go time of the race that has already filled the page, so a child who left it is not pulled back. */
    filledFor = 0;
  /** The rivals on the stage, by racer. */
  const runners = new Map<string, HTMLElement>();
  let drawn:
    | { me: Racer; rows: readonly Racer[]; course: number; ghost: Race["ghost"] }
    | undefined;
  /** The knockout round being raced: its places and who is still in. Kept for the word on how it ended. */
  let knockout: { places: number; ids: string[] } | undefined;
  const page = document.documentElement;
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  /** The race over the whole page, with what it covers out of reach; true full screen takes a press of its own. */
  function fill(on: boolean, leave = !on) {
    if (!on && !filled) return;
    filled = on;
    root.classList.toggle("zoo-fill", on);
    page.classList.toggle("zoo-lock", on);
    for (let el: Element = root; el !== document.body && el.parentElement; el = el.parentElement)
      // The live region still has to speak.
      for (const other of el.parentElement.children)
        if (other !== el && other.id !== "status") (other as HTMLElement).inert = on;
    if (leave && document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    shrink.textContent = on ? "✕" : "⤢";
    shrink.setAttribute(
      "aria-label",
      on ? word("Back to the page", "Vissza az oldalra") : word("Fill the page", "Teljes oldal"),
    );
  }
  full.hidden = !document.fullscreenEnabled;
  // The whole page, not the race: a redraw that moves the race would end a full screen of its own.
  full.onclick = () =>
    void (
      document.fullscreenElement
        ? document.exitFullscreen()
        : page.requestFullscreen({ navigationUI: "hide" })
    ).catch(() => {});
  shrink.onclick = () => fill(!filled);
  const showing = () => started && !finished && Date.now() >= opens && !!v?.prompt;
  // A crate is offered from the answer that lit it, so its boosts can be read through the pause.
  const choosing = () =>
    started &&
    !finished &&
    !!v?.offerMs &&
    (!!v.pair?.length || Date.now() >= from) &&
    Date.now() < opens;
  const text = (el: Element, value: string) => {
    if (el.textContent !== value) el.textContent = value;
  };
  function controls() {
    const show = showing();
    const choice = choosing();
    // The keys are there from the countdown on, so nothing moves under a finger at Go.
    form.hidden = start === Number.POSITIVE_INFINITY || finished;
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
      // An Enter typed out of habit must change nothing: a crate opens straight after an answer, so no button of
      // its takes the focus, and a shortcut's takes it on the usual card. Stones have no such button.
      if (v.pair?.length) fork.focus({ preventScroll: true });
      else if (!v.stones) forks[1]?.focus({ preventScroll: true });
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
  // The shortcut's button comes first; stepping stones count up from one.
  for (const [i, b] of forks.entries())
    b.onclick = () =>
      move(
        v?.pair?.length
          ? { boost: Number(b.dataset.boost) }
          : v?.stones
            ? { stones: i + 1 }
            : { fork: !i },
      );
  /** A digit for the box, or "" to take the last one back. */
  function type(key: string) {
    if (!input.readOnly)
      input.value = key ? (input.value + key).slice(0, 4) : input.value.slice(0, -1);
  }
  pad.onclick = (e) => {
    const key = (e.target as HTMLElement).dataset.key;
    if (key !== undefined) type(key);
  };
  // A keyboard keeps working after a click elsewhere on the race has taken the box's focus.
  const onKey = (e: KeyboardEvent) => {
    if (!root.isConnected) return;
    if (e.key === "Escape" && filled) return fill(false);
    const at = e.target as HTMLElement;
    if (at === input || input.readOnly || at.closest("button, select, a")) return;
    if (!/^(\d|Backspace|Enter)$/.test(e.key)) return;
    e.preventDefault();
    input.focus({ preventScroll: true });
    if (e.key === "Enter") form.requestSubmit();
    else type(e.key === "Backspace" ? "" : e.key);
  };
  document.addEventListener("keydown", onKey);
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!input.readOnly && /^\d+$/.test(input.value)) move({ value: Number(input.value) });
  };
  function tick() {
    const now = Date.now();
    const between = now < from && !!v?.index;
    // A crate's time runs through the pause; a shortcut's and the stones' starts after it.
    const offered = (v?.offerMs ?? 0) + (v?.pair?.length ? v.gapMs : 0);
    fork.style.setProperty("--left", String(Math.max(0, (opens - now) / (offered || 1))));
    stage.classList.toggle("swing", now < swung);
    text(get("time"), formatClock(Math.min(duration, ends - now)));
    stage.classList.toggle("dash", now < moved && v?.boost === 3);
    stage.classList.toggle("boost", now < moved && !!v?.boost);
    const fell = now < moved && !v?.right;
    stage.classList.toggle("trip", fell && !blocked && !calm);
    stage.classList.toggle("guard", fell && blocked && !calm);
    const held = (v?.unsolved ?? 0) >= 3;
    const aim =
      now < moved && (v?.boost || v?.gain)
        ? 2 + (v.boost || 1)
        : held || (fell && !blocked && !calm)
          ? 0.3
          : 1;
    // A race over stops at once: alone, no further tick comes to ease it.
    speed = finished ? 0 : speed + (aim - speed) * (aim > speed ? 0.7 : 0.35);
    for (const a of stage.getAnimations({ subtree: true }))
      if (/trail|pass|gate/.test((a as CSSAnimation).animationName)) a.updatePlaybackRate(speed);
    if (!finished && now >= ends) sync(race);
    // Under a tortoise every answer is the fastest, so the meter stays full.
    const share = v?.slow ? 0 : (now - opens) / (v?.limitMs ?? 1);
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
    // The sign ends with the run it names.
    else if (between && v && now < moved)
      cry = !v.right
        ? calm
          ? word("Not this time", "Most nem")
          : blocked
            ? itemName("leaf")
            : word("Oops!", "Hoppá!")
        : v.run
          ? landed(v)
          : v.boost
            ? boostName(v.boost, v.gain)
            : word("Free!", "Szabad!");
    else if (now >= start && now < start + 850) cry = word("Go!", "Rajt!");
    text(get(".zoo-stage b"), cry);
  }
  let looked = { shape: "", score: -1, eye: 0 };
  /** Places the runners by their paces from the child, so gaps agree with the map; the ground runs by itself. */
  function draw(pace: number) {
    if (!drawn) return;
    const { me: own, rows, course, ghost } = drawn;
    const width = stage.clientWidth,
      height = stage.clientHeight;
    if (!width || !height) return;
    const unit = Math.min(height / UNITS_HIGH, width / UNITS_WIDE),
      wide = width / unit;
    const near = rivals(rows, own, course, runners);
    // Drawn as a rival, so the camera, the lanes and the names make room for it.
    if (ghost) near.push({ id: "ghost", nickname: ghost.name, score: ghost.paces });
    const low = near.filter((r) => r.score < own.score).length;
    // The camera looks where the company is: ahead while rivals are level or in front, back when they chase.
    // It only turns when the child's paces or the stage's shape change, or a rival's answer would shift the child.
    const shape = `${width}x${height}/${course}`;
    const stood = shape === looked.shape && own.score === looked.score;
    const eye = stood
      ? looked.eye
      : wide * (own.score === course || (low && low < near.length) ? 0.4 : low ? 0.55 : 0.23);
    // A new shape is redrawn at once; only a run or a rival eases.
    if (shape !== looked.shape) pace = 0;
    looked = { shape, score: own.score, eye };
    const cam = eye - own.score * PACE;
    stage.style.setProperty("--pace", `${pace}ms`);
    stage.style.setProperty("--eye", String(eye));

    for (const [i, el] of posts.entries())
      text(el, i ? word("Jungle", "Dzsungel") : word("Forest", "Erdő"));

    const size = (lane: number) => 192 - 7 * Math.abs(lane);
    const put = (
      el: HTMLElement,
      r: Racer,
      lane: number,
      at = cam + r.score * PACE + lane * LANE,
    ) => {
      el.style.setProperty("--at", String(at));
      el.style.setProperty("--lane", String(lane));
      el.style.setProperty("--size", String(lane ? size(lane) : 232));
      el.style.zIndex = String(10 - lane);
    };
    const kind = (r: Racer) => ANIMALS[zooAnimal(r)] as string;
    me.className = `me ${kind(own)}${own.score === course ? " home" : ""}`;
    put(me, own, 0);
    text(me.lastElementChild as Element, word("You", "Te"));

    const seen = new Set([own.id]);
    const animals = new Set([kind(own)]);
    const placed: { el: HTMLElement; x: number; top: number; half: number; base: number }[] = [];
    let behind = -low,
      ahead = 0;
    for (const r of near) {
      const lane = r.score < own.score ? behind++ : ahead + 1;
      const x = cam + r.score * PACE + lane * LANE;
      if (x < 30 || x > wide - 30) continue;
      if (lane > 0) ahead++;
      seen.add(r.id);
      let el = runners.get(r.id);
      if (!el) {
        el = document.createElement("i");
        el.innerHTML = "<s></s><em></em>";
        stage.insertBefore(el, packs[0] as Element);
        runners.set(r.id, el);
        // A newcomer runs in from the edge it belongs to.
        if (pace) {
          put(el, r, lane, r.score < own.score ? -200 : wide + 200);
          void el.offsetWidth;
        }
      }
      // The last race wears the child's own coat, pale; two of one animal otherwise wear different ones.
      const copy = r.id === "ghost";
      const coat = copy ? kind(own) : kind(r);
      const mine = copy ? " ghost" : animals.has(coat) ? " twin" : "";
      el.className = `${coat}${mine}${r.score === course ? " home" : ""}`;
      animals.add(coat);
      put(el, r, lane);
      // Never over the child, although a lane behind is otherwise drawn in front.
      if (copy) el.style.zIndex = "9";
      const s = size(lane),
        foot = FOOT + RISE * lane;
      text(el.lastElementChild as Element, r.nickname);
      placed.push({
        el,
        x: x * unit,
        top: (foot + 0.72 * s) * unit,
        half: 0.2 * s * unit,
        base: (foot - 0.15 * s) * unit,
      });
    }
    for (const [id, el] of runners) {
      if (seen.has(id)) continue;
      runners.delete(id);
      const r = near.find((x) => x.id === id) ?? rows.find((x) => x.id === id);
      if (!r || !pace || still()) el.remove();
      else {
        put(el, r, 0, r.score < own.score ? -200 : wide + 200);
        setTimeout(() => el.remove(), pace);
      }
    }
    // Names climb until they cover no other face and no other name.
    const taken: [number, number, number, number][] = placed.map((p) => [
      p.x - p.half,
      p.x + p.half,
      p.top - 2.2 * p.half,
      p.top,
    ]);
    taken.push([eye * unit - 45 * unit, eye * unit + 45 * unit, 110 * unit, 230 * unit]);
    for (const p of placed.sort((a, b) => a.base - b.base)) {
      const tag = p.el.lastElementChild as HTMLElement;
      const half = tag.offsetWidth / 2 + 1,
        tall = tag.offsetHeight + 1;
      const x = Math.max(half, Math.min(width - half, p.x));
      let y = p.top;
      while (
        y < height - tall &&
        taken.some(([l, r, b, t]) => x - half < r && x + half > l && y < t && y + tall > b)
      )
        y += 3;
      taken.push([x - half, x + half, y, y + tall]);
      tag.style.translate = `calc(-50% + ${x - p.x}px) 0`;
      tag.style.bottom = `${y - p.base}px`;
    }

    const rest = rows.filter((r) => !seen.has(r.id));
    const crowd = [
      [rest.filter((r) => r.score < own.score), word("behind", "mögötted")],
      [rest.filter((r) => r.score === own.score), word("more level", "még melletted")],
      [rest.filter((r) => r.score > own.score), word("ahead", "előtted")],
    ] as const;
    for (const [i, [pack, where]] of crowd.entries()) {
      const q = packs[i] as HTMLElement;
      q.hidden = !pack.length;
      for (const [n, el] of [...q.querySelectorAll("s")].entries()) {
        const r = pack[n];
        el.hidden = !r;
        if (r) el.className = kind(r);
      }
      text(q.lastElementChild as Element, `${pack.length} ${where}`);
    }

    // The map keeps the child's own face and counts the others at each pace.
    mark.className = `me ${kind(own)}`;
    mark.style.setProperty("--x", String(own.score / course));
    if (ghost) {
      const pale =
        root.querySelector<HTMLElement>(".zoo-map .ghost") ?? document.createElement("i");
      pale.className = `ghost ${kind(own)}`;
      pale.style.setProperty("--x", String(ghost.paces / course));
      if (!pale.isConnected) mark.after(pale);
    }
    const counts = new Map<number, number>();
    for (const r of rows) if (r.id !== own.id) counts.set(r.score, (counts.get(r.score) ?? 0) + 1);
    piles.innerHTML = [...counts]
      .map(
        ([score, n]) =>
          `<u style="--x:${score / course};--n:${Math.min(20, 4 + 3 * Math.sqrt(n)).toFixed(1)}"></u>`,
      )
      .join("");
    get(".zoo-map").style.setProperty("--pace", `${pace}ms`);
  }
  function sync(s: Race, previous?: ZooView) {
    race = s;
    const r = s.round,
      h = r?.hosted;
    const old = v;
    // `previous` is the view from before the results took the round away.
    const next = (h?.view as ZooView | null | undefined) ?? previous ?? v;
    // How far this view moved the child, which sets how long everything takes to get there.
    const ran = old && next ? Math.max(0, next.paces - old.paces) : 0;
    if (ran && next && old && next.index === old.index) {
      swing = ran;
      swung = Date.now() + paceMs(ran);
    }
    if (old && next && next.index > old.index) {
      calm = !!next.tried && !next.right;
      blocked = !calm && !!old.shield && !next.right;
      if (next.tried === "vine" && next.right) {
        swing = ran;
        swung = Date.now() + paceMs(ran);
      }
    }
    v = next;
    started = !!r?.started;
    start = r?.startsAtLocal ?? 0;
    duration = r?.start.durationMs ?? 0;
    ends = start + duration;
    waiting = !h || h.ack < h.seq || !!h.resync || !!s.hostAway;
    const score = v?.paces ?? 0;
    // Before the first view nobody has moved, so any course draws the start.
    const course = v?.course ?? Number(r?.start.settings?.course ?? 24);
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
    const mine = rows.findIndex((x) => x.id === id);
    if (mine < 0) rows.push(me);
    else rows[mine] = { ...rows[mine], ...me };
    const own = board.find((x) => x.id === id);
    const tied = board.some((x) => x.id !== id && x.rank === own?.rank);
    const settings = r?.start.settings;
    if (r)
      knockout = settings?.places
        ? {
            places: Number(settings.places),
            ids: (r.start.tables ?? [])
              .filter((_, i) => Math.floor(Number(settings.cup) / 2 ** i) % 2)
              .flatMap((t) => t.seats),
          }
        : undefined;
    const places = knockout?.places ?? 0;
    // Boards and results arrive best first.
    // One ranked board gives the place and the line: my own newer paces against its order would contradict it.
    const still = board.filter((x) => knockout?.ids.includes(x.id));
    const inCup = !!knockout?.ids.includes(id);
    // 0 until a board ranks this child, and for one who is out.
    const at = still.findIndex((x) => x.id === id) + 1;
    const final = places === 1;
    // What the last place has run: 0 until someone holds it.
    const line = !final && r ? (still[places - 1]?.score ?? 0) : 0;
    const cup = get(".zoo-hud b");
    // A phone leaves out the game's name, marked "off", and keeps the knockout's words.
    // Once the round is over, the words under the race say how it went.
    const cupped = r && knockout;
    cup.dataset.cup = !cupped
      ? "off"
      : final || !inCup || !(still[at - 1]?.score || line)
        ? ""
        : at > places
          ? "pass"
          : "in";
    text(
      cup,
      !cupped
        ? gameName("zoo")
        : !inCup
          ? word("Own place", "Saját helyezés")
          : final
            ? word("Final", "Döntő")
            : !(still[at - 1]?.score || line)
              ? word(`${places} places`, `${places} hely`)
              : at > places
                ? word(`${at - places} to pass`, `Még ${at - places} előzés`)
                : word("In", "Bent vagy"),
    );
    text(
      get(".zoo-hud strong"),
      solo
        ? word("Solo", "Egyedül")
        : own
          ? ui(tied ? "placeTied" : "place", { rank: own.rank, total: board.length })
          : `${rows.length} ${word("racers", "versenyző")}`,
    );
    get(".zoo-map").setAttribute(
      "aria-label",
      word(
        `${rows.length} on the trail. You are ${score} of ${course} paces along.`,
        `${rows.length} futó az ösvényen. Te ${score} lépésnél jársz a ${course} lépésből.`,
      ),
    );
    text(get("[type=submit]"), word("Go", "Kész"));
    get("[data-key='']").setAttribute("aria-label", word("Delete", "Törlés"));
    for (const [i, el] of meter.entries()) text(el, boostName(i + 1));
    const shortcut = word("Shortcut +2", "Rövidút +2");
    const pair = v?.pair ?? [];
    fork.dataset.kind = pair.length ? "crate" : v?.stones ? "stones" : "";
    fork.setAttribute(
      "aria-label",
      pair[0] === "vine"
        ? itemName("vine")
        : pair.length
          ? word("Crate", "Láda")
          : word("Choose", "Válassz"),
    );
    for (const [i, b] of forks.entries()) {
      // The last button of a crate passes it up; before it, one for each boost.
      const boost = i < 2 ? pair[i] : undefined;
      b.hidden = pair.length ? i < 2 && !boost : i === 2 && !v?.stones;
      b.dataset.boost = String(boost ? i + 1 : 0);
      b.dataset.item = boost ?? "";
      text(
        b.firstElementChild as Element,
        boost
          ? itemName(boost)
          : pair.length
            ? word("My usual sum", "Sima feladat")
            : v?.stones
              ? word(`${i + 1} stone${i ? "s" : ""} +${STONES[i]}`, `${i + 1} kő +${STONES[i]}`)
              : i
                ? word("My card", "Sima út")
                : shortcut,
      );
      text(b.lastElementChild as Element, boost ? itemDoes(boost) : "");
    }
    const holding = v?.item;
    const cracking = v?.pair !== undefined;
    item.hidden = v?.crateIn === undefined;
    item.dataset.item = holding || "crate";
    // Three lights, one for each right answer in a row towards the next crate.
    const lit = 3 - (v?.crateIn ?? 3);
    if (cracking)
      item.setAttribute("aria-label", word(`Lights: ${lit} of 3`, `Fények: ${lit} / 3`));
    else item.removeAttribute("aria-label");
    text(
      item.lastElementChild as Element,
      cracking
        ? "●●●".slice(0, lit) + "○○○".slice(lit)
        : holding
          ? itemName(holding)
          : word(`Crate in ${v?.crateIn}`, `Láda: még ${v?.crateIn}`),
    );
    const solved = (finished && v?.cracked) || [];
    cracked.hidden = !solved.length;
    text(
      cracked.firstElementChild as Element,
      word("Harder sums you cracked", "Feltört nehezebb feladatok"),
    );
    (cracked.lastElementChild as Element).replaceChildren(
      ...solved.map((sum) => Object.assign(document.createElement("li"), { textContent: sum })),
    );
    // A board broadcast, repeat acknowledgement or reconnect is not another accepted answer.
    if (v && old && v.index > old.index) {
      input.value = "";
      // A run takes as long as it is long; a trip or a rescue has a moment of its own.
      moved = Date.now() + (ran ? paceMs(ran) : 1200);
    }
    if (v) {
      // The first card has no pause, though a host from before crates and shortcuts still names one.
      const pause = v.index ? v.gapMs : 0;
      from = (v.shownAt ?? 0) - (s.offsetMs ?? 0) + pause;
      opens = from + (v.offerMs ?? 0);
    }
    clearTimeout(gap);
    const now = Date.now();
    const between = !finished && now < from && !!v?.index;
    if (!finished && now < opens && opens !== Number.POSITIVE_INFINITY)
      gap = window.setTimeout(() => sync(race), (now < from ? from : opens) - now);
    if (finished) moved = 0;
    // Only the race's state is swapped: rewriting the whole list would restart a trip, or a leaf, on every board.
    stage.classList.remove("escaped", "over", "running", "ready");
    stage.classList.add(free ? "escaped" : finished ? "over" : started ? "running" : "ready");
    stage.dataset.armed = `${v?.shield ? "leaf " : ""}${v?.double ? "acorn " : ""}${v?.slow ? "slow " : ""}${v?.owl ? "owl" : ""}`;
    stage.dataset.zone = free
      ? "falls"
      : (["zoo", "forest", "jungle"][Math.floor((3 * score) / course)] ?? "");
    cart.dataset.at = free ? "0" : String(Math.min(3, v?.unsolved ?? 0));
    // From the countdown the race takes the page, once; in a room it gives it back to the results.
    // By round where there is one: its start shifts each time the host's clock is measured again.
    const round = r?.start.roundId ?? start;
    if (r && !finished && Number.isFinite(start) && filledFor !== round) {
      filledFor = round;
      fill(true);
    } else fill(filled && (!!r || !!solo));
    shrink.hidden = !filled && finished;
    if (start === Number.POSITIVE_INFINITY) shrink.hidden = true;
    // The legs and the sign stop when the ground does, not at the next tick.
    if (moved > Date.now()) window.setTimeout(tick, moved - Date.now());
    const pace = !drawn ? 0 : ran ? paceMs(ran) : 700;
    drawn = { me: { ...me, score }, rows, course, ghost: s.ghost };
    draw(pace);
    const trapped = word(
      "The buggy holds you. One right answer sets you free.",
      "A kisautó fogva tart. Egy jó válasz, és szabad vagy.",
    );
    const closest = rivals(rows, me, course, runners).sort(
      (a, b) => Math.abs(a.score - score) - Math.abs(b.score - score),
    )[0];
    let big: string;
    let small = "";
    const ownPlace = word("Race for your place.", "Fuss a helyedért.");
    if (knockout && !r && still.length && (final || at)) {
      const winner = final ? (still[0] as Racer) : undefined;
      const through = !!at && at <= places;
      big = winner
        ? winner.id === id
          ? word("You win the cup!", "Megnyerted a kupát!")
          : word(`${winner.nickname} wins the cup`, `${winner.nickname} nyerte a kupát`)
        : through
          ? word("You are through!", "Továbbjutottál!")
          : word("Out of the cup", "Kiestél a kupából");
      if (!winner)
        small = through
          ? word(`${places} of you race on.`, `${places} versenyző fut tovább.`)
          : ownPlace;
    } else if (finished) {
      big = free
        ? word("You reached the waterfall!", "Elérted a vízesést!")
        : word("Round over.", "Vége a fordulónak.");
      small = s.ghost?.line ?? "";
    } else if (start === Infinity) {
      big = word("Ready for the waterfall?", "Irány a vízesés?");
      small = word("Quick answers go further.", "A gyors válasz messzebbre visz.");
    } else if (!started) {
      big = ui("getReady");
      if (knockout && (!inCup || final))
        small = !inCup
          ? ownPlace
          : word(
              "First finalist home, or furthest at 5:00, wins.",
              "A döntősök közül az első a célban vagy 5:00-kor elöl nyer.",
            );
    } else if (between && v?.last && (!choosing() || pair[0] === "vine")) {
      const fact = written(v.last.text, v.last.kind, v.last.solution);
      if (!v.right) {
        big = fact;
        // The vine comes on the miss that brings the buggy, whose right answer the child must still see.
        small =
          pair[0] === "vine" && choosing()
            ? word(
                "The buggy holds you. A harder sum swings you free.",
                "A kisautó tart. Egy nehezebb feladat kiszabadít.",
              )
            : held
              ? trapped
              : calm
                ? word(
                    "No boost, no harm. It will come back.",
                    "Most nincs erő, de baj sincs. Visszatér.",
                  )
                : blocked
                  ? word(
                      "The leaf took the fall: no buggy.",
                      "A levél felfogta az esést: nincs kisautó.",
                    )
                  : word("It will come back.", "Később visszatér.");
      } else if (v.tried) {
        big = `${itemName(v.tried)}!`;
        small = itemDoes(v.tried);
      } else {
        big = v.run
          ? landed(v)
          : v.boost
            ? boostName(v.boost, v.gain)
            : word("You are free!", "Kiszabadultál!");
        small = v.last.again
          ? word("Solved. The buggy drops back.", "Megoldottad. A kisautó lemarad.")
          : v.got && v.item
            ? word(`Crate! ${itemName(v.item)}`, `Láda! ${itemName(v.item)}`)
            : fact;
      }
    } else if (choosing()) {
      big =
        pair[0] === "vine"
          ? word("A vine!", "Egy inda!")
          : pair.length
            ? word("Crack the crate!", "Törd fel a ládát!")
            : v?.stones
              ? word("Stepping stones!", "Lépőkövek!")
              : word("A shortcut!", "Rövidút!");
      small =
        pair[0] === "vine"
          ? word("Solve a harder sum to swing free.", "Oldj meg egy nehezebbet, és kiszabadulsz.")
          : pair.length
            ? word(
                "Pick a boost, then solve a harder sum.",
                "Válassz, és jön egy nehezebb feladat.",
              )
            : v?.stones
              ? word("More sums, more paces.", "Több feladat, több lépés.")
              : word("A harder card for 2 extra paces?", "Nehezebb kártya 2 plusz lépésért?");
    } else {
      const d = closest ? closest.score - score : 0;
      const n = Math.abs(d);
      const name = closest?.nickname;
      const hop = v?.hop ?? 0;
      const run = v?.run ?? 0;
      big =
        hop < run
          ? stone(hop + 1, run)
          : s.ghost
            ? s.ghost.line
            : !closest
              ? word(
                  `${course - score} to the waterfall`,
                  `Még ${course - score} lépés a vízesésig`,
                )
              : !d
                ? word(`Level with ${name}`, `Fej fej mellett: ${name}`)
                : d > 0
                  ? word(`${n} behind ${name}`, `${name} ${n} lépéssel előtted`)
                  : word(`${n} ahead of ${name}`, `${name} ${n} lépéssel mögötted`);
      // The steps wait for their card, so they never show it early.
      const steps = v?.owl && showing() ? owlSteps(v.prompt, v.kind) : "";
      if (v?.pick) big = word("Harder sum!", "Nehezebb feladat!");
      // A vine's card is up while the buggy still holds, and says what it wins instead.
      small =
        held && !v?.pick
          ? trapped
          : steps
            ? `${word("Owl", "Bagoly")}: ${steps}`
            : v?.pick
              ? word(`Get it right for ${itemName(v.pick)}.`, `Ha jó, jár: ${itemName(v.pick)}.`)
              : v?.slow
                ? word(`Tortoise time: ${v.slow} to go.`, `Teknősidő: még ${v.slow}.`)
                : v?.hard
                  ? shortcut
                  : v?.double
                    ? word(
                        "Next right answer off the stones: double.",
                        "A következő nem köves jó válasz duplán ér.",
                      )
                    : v?.shield
                      ? word(
                          "Leaf on: your next miss will not trip you.",
                          "Levélpajzs: a következő hibánál nem botlasz el.",
                        )
                      : word("Quick answers go further.", "A gyors válasz messzebbre visz.");
    }
    if (s.hostAway && !finished) small = ui("hostAway");
    text(say, big);
    text(hint, small);
    controls();
    tick();
  }
  // A turned phone or a resized window places everything afresh, without a run across the screen.
  const sizes = new ResizeObserver(() => draw(Math.max(0, moved - Date.now())));
  sizes.observe(stage);
  return {
    root,
    stop() {
      clearTimeout(gap);
      document.removeEventListener("keydown", onKey);
      sizes.disconnect();
      fill(false, false);
    },
    tick,
    sync,
  };
}
