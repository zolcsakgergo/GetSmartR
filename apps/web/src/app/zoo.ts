import "./zoo.css";
import { t } from "@getsmartr/core";
import { type HostedSeat, type PlayerRound, type PlayerState, zooStarGoal } from "@getsmartr/rooms";
import { gameName, lang, ui, word } from "./i18n.ts";
import { formatClock } from "./view.ts";
import type { Ghost } from "./zoo-ghost.ts";
import { ANIMALS, type Racer, starMeter, zooAnimal } from "./zoo-map.ts";
import { owlSteps } from "./zoo-owl.ts";
import { type Pose, type Runner, zooStage } from "./zoo-stage.ts";
import { along, BOARD_H, BOARD_W, trail } from "./zoo-trail.ts";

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
  stars?: number;
  fireflies?: number;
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
  fireflies: [
    ["Fireflies", "Szentjánosbogarak"],
    ["3 right answers light stars", "3 jó válasz csillagot gyújt"],
  ],
  vine: [
    ["Vine swing", "Indahinta"],
    ["Swing free and run 5", "Kiszabadít, és 5 lépés"],
  ],
} satisfies Record<string, [[string, string], [string, string]]>;
type Boost = keyof typeof ITEMS;
const itemName = (item: Boost) => word(...(ITEMS[item][0] as [string, string]));
const swingFree = () =>
  word("Solve a harder sum to swing free.", "Oldj meg egy nehezebbet, és kiszabadulsz.");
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

/** How long a run of `paces` takes; the animal, its camera and its dot on the corner map share it. */
const paceMs = (paces: number) => Math.min(1500, 450 + 230 * paces);

export function zooBoard(root: HTMLElement, send: (a: Record<string, unknown>) => void, solo = "") {
  // Three to a row: 1 to 9, then delete, 0 and Go.
  const keys = [..."123456789 0"].map((k) =>
    k === " "
      ? `<button type="button" data-key="">⌫</button>`
      : `<button type="button" data-key="${k}">${k}</button>`,
  );
  // The template's lines end in a backslash and start at the margin: indentation would be sent to every child.
  root.innerHTML = `<section class="panel zoo">\
<div class="zoo-view"><div class="zoo-hud"><b></b><strong></strong><time></time><button type="button" class="zoo-full">⛶</button><button type="button" class="zoo-shrink"></button></div>\
<div class="zoo-stage"><canvas aria-hidden="true"></canvas><div class="zoo-stars" hidden><span></span><progress></progress></div><button type="button" class="zoo-mini" aria-pressed="false"></button><b aria-hidden="true"></b></div></div>\
<div class="zoo-dock"><div class="zoo-say"><b role="status"></b><small></small></div><div class="zoo-cracked" hidden><small></small><ul></ul></div><form hidden><div class="zoo-ask"><button type="button" class="zoo-item" hidden><s></s><span></span></button><label><strong data-fact></strong> <input inputmode="none" autocomplete="off" maxlength="4"></label><div class="zoo-work" hidden><s></s><span></span></div><div class="zoo-meter"><span></span><span></span><span></span></div></div><div class="zoo-keys"><div class="zoo-pad">${keys.join("")}<button type="submit"></button></div><div class="zoo-fork" role="group" tabindex="-1" hidden>${"<button type=button><b></b><small></small></button>".repeat(3)}<i></i></div></div></form>${solo}</div></section>`;
  const all = <T extends HTMLElement = HTMLElement>(q: string) => [...root.querySelectorAll<T>(q)];
  const get = <T extends HTMLElement = HTMLElement>(q: string) => all<T>(q)[0] as T;
  const form = get<HTMLFormElement>("form"),
    input = get<HTMLInputElement>("input"),
    stage = get(".zoo-stage"),
    say = get(".zoo-say b"),
    hint = get(".zoo-say small"),
    meter = all(".zoo-meter span"),
    mini = get<HTMLButtonElement>(".zoo-mini"),
    work = get(".zoo-work"),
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
    filled = false,
    /** The Go time of the race that has already filled the page, so a child who left it is not pulled back. */
    filledFor = 0,
    starSeats = 1,
    stars = 0,
    starGoal = 1;
  const toy = zooStage(stage);
  let drawn:
    | { me: Racer; rows: readonly Racer[]; course: number; ghost: Race["ghost"] }
    | undefined;
  /** The knockout round being raced: its places and who is still in. Kept for the word on how it ended. */
  let knockout: { places: number; ids: string[] } | undefined;
  const page = document.documentElement;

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
  const look = () => mini.setAttribute("aria-pressed", String(toy.zoom()));
  mini.onclick = look;
  const pad = get(".zoo-pad");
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
    pad.classList.toggle("away", choice);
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
    if (e.key === "Escape") {
      // The whole map closes first.
      if (mini.ariaPressed === "true") return look();
      if (filled) return fill(false);
    }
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
    text(get("time"), formatClock(Math.min(duration, ends - now)));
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
  /** Sends the race to the board, and puts everyone on the corner map. */
  function draw(ms: number) {
    if (!drawn) return;
    const { me: own, rows, course, ghost } = drawn;
    const runner = (r: Racer): Runner => ({
      id: r.id,
      name: r.nickname,
      kind: zooAnimal(r),
      paces: r.score,
    });
    const child = runner(own);
    const rivals = rows.filter((r) => r.id !== own.id).map(runner);
    const past = ghost && { ...child, id: "ghost", name: ghost.name, paces: ghost.paces };
    const run = v?.run ?? 0;
    const held = Math.min(3, v?.unsolved ?? 0);
    stage.dataset.cart = String(own.score === course ? 0 : held);
    toy.set({
      course,
      me: child,
      rivals,
      ghost: past,
      ms,
      running: started && (!finished || own.score === course),
      held: finished ? 0 : held,
      shield: v?.shield,
      double: v?.double,
      slow: !!v?.slow,
      owl: !!v?.owl,
      fireflies: v?.stars !== undefined && stars >= starGoal,
      crate: !finished && !!v?.pair?.length,
      goal: (v?.hop ?? 0) < run ? own.score + (STONES[run - 1] as number) : 0,
    });
    const dot = (r: Runner, mark = "") => {
      const [x, y] = trail(along(r.paces, course));
      return `<i class="${ANIMALS[r.kind]}${mark}" style="left:${((100 * x) / BOARD_W).toFixed(1)}%;top:${((100 * y) / BOARD_H).toFixed(1)}%"></i>`;
    };
    mini.dataset.course = course > 24 ? "56" : "24";
    mini.innerHTML =
      rivals.map((r) => dot(r)).join("") + (past ? dot(past, " ghost") : "") + dot(child, " you");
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
      const pose: Pose = next.right ? (ran ? "dash" : "") : calm ? "" : blocked ? "guard" : "trip";
      // A run takes as long as it is long; a trip or a rescue has a moment of its own.
      toy.pose(pose, pose === "dash" ? paceMs(ran) : 1200);
    }
    if (ran && swung > Date.now()) toy.pose("swing", 1200);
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
    starSeats = Math.max(
      starSeats,
      Number(r?.start.settings?.starSeats ?? 0),
      r?.start.tables?.length ?? 0,
      r?.board?.[1]?.streak ?? 0,
      s.results?.results[0]?.fastestRightMs ?? 0,
    );
    stars =
      r?.board?.[0]?.streak ??
      s.results?.results[0]?.bestStreak ??
      Number(r?.start.settings?.starBase ?? v?.stars ?? 0);
    starGoal = zooStarGoal(course, starSeats);
    starMeter(
      get(".zoo-stars"),
      stars,
      v?.stars === undefined ? 0 : starGoal,
      word("Class stars", "Osztálycsillagok"),
    );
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
    mini.setAttribute(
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
    const pair = v?.pair ?? [],
      vine = pair[0] === "vine";
    fork.dataset.kind = pair.length ? "crate" : v?.stones ? "stones" : "";
    fork.setAttribute(
      "aria-label",
      vine ? itemName("vine") : pair.length ? word("Crate", "Láda") : word("Choose", "Válassz"),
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
    // The boosts still at work, on the right of the sum.
    const atWork = (
      [
        [v?.shield, "leaf"],
        [v?.double, "acorn"],
        [v?.slow, "slow"],
        [v?.owl, "owl"],
        [v?.fireflies, "fireflies"],
      ] as const
    ).flatMap(([on, name]) => (on ? [name] : []));
    const newest = atWork.at(-1);
    work.hidden = item.hidden;
    work.dataset.item = newest ?? "";
    text(
      work.lastElementChild as Element,
      newest ? `${itemName(newest)}${atWork.length > 1 ? ` +${atWork.length - 1}` : ""}` : "",
    );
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
    cracked.hidden = !solved[0];
    text(cracked.firstElementChild as Element, word("Harder sums cracked", "Feltört nehezebbek"));
    (cracked.lastElementChild as Element).replaceChildren(
      ...solved.map((sum) => Object.assign(document.createElement("li"), { textContent: sum })),
    );
    // A board broadcast, repeat acknowledgement or reconnect is not another accepted answer.
    if (v && old && v.index > old.index) {
      input.value = "";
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
    // The nearest rival still out on the trail.
    const closest = rows
      .filter((r) => r.id !== id && (free || r.score < course))
      .sort(
        (a, b) =>
          Math.abs(a.score - score) - Math.abs(b.score - score) ||
          a.id.localeCompare(b.id, "en", { numeric: true }),
      )[0];
    let big: string;
    let small = "";
    const ownPlace = word("Race for your place.", "Fuss a helyedért.");
    if (knockout && !r) {
      const winner = final ? still[0] : undefined;
      const through = !!at && at <= places;
      const drawn = still[places - 1]?.score === 0 && still[places]?.score === 0;
      big = final
        ? winner
          ? winner.id === id
            ? word("You win the cup!", "Megnyerted a kupát!")
            : word(`${winner.nickname} wins the cup`, `${winner.nickname} nyerte a kupát`)
          : word("The cup ended with no winner", "A kupa győztes nélkül ért véget")
        : through
          ? word("You are through!", "Továbbjutottál!")
          : word("Out of the cup", "Kiestél a kupából");
      small = !final
        ? through
          ? places <= 5
            ? word("Next: The final. Wait for it to start.", "Következik a döntő. Várj a rajtra.")
            : word(
                "Next: The next round. Wait for it to start.",
                "Következik a következő forduló. Várj a rajtra.",
              )
          : ownPlace
        : "";
      if (drawn)
        small += ` ${word("A draw decided the tied places at the start.", "A rajtnál holtversenyben állók helyéről sorsolás döntött.")}`;
    } else if (finished) {
      big = free
        ? word("You reached the waterfall!", "Elérted a vízesést!")
        : word("Round over.", "Vége a körnek.");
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
              "First finalist home wins. If time runs out, the finalist furthest along wins.",
              "Az a döntős nyer, aki elsőként célba ér. Ha lejár az idő, az nyer, aki a legmesszebb jutott.",
            );
    } else if (between && v?.last && (!choosing() || vine)) {
      const fact = written(v.last.text, v.last.kind, v.last.solution);
      if (!v.right) {
        big = fact;
        // The vine comes on the miss that brings the buggy, whose right answer the child must still see.
        small =
          vine && choosing()
            ? swingFree()
            : held
              ? trapped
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
      big = vine
        ? word("A vine!", "Egy inda!")
        : pair.length
          ? word("Crack the crate!", "Törd fel a ládát!")
          : v?.stones
            ? word("Stepping stones!", "Lépőkövek!")
            : word("A shortcut!", "Rövidút!");
      small = vine
        ? swingFree()
        : pair.length
          ? word("Pick a boost, then solve a harder sum.", "Válassz, és jön egy nehezebb feladat.")
          : v?.stones
            ? word("More sums, more paces.", "Több feladat, több lépés.")
            : word("A harder card for +2?", "Nehezebb kártya +2?");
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
    if (finished && v?.stars !== undefined && stars >= starGoal)
      small = word("Together you lit the waterfall!", "Együtt ragyog a vízesés!");
    if (s.hostAway && !finished) small = ui("hostAway");
    text(say, big);
    text(hint, small);
    controls();
    tick();
  }
  return {
    root,
    stop() {
      clearTimeout(gap);
      document.removeEventListener("keydown", onKey);
      toy.stop();
      fill(false, false);
    },
    tick,
    sync,
  };
}
