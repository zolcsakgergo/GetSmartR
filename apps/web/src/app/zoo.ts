import "./zoo.css";
import type { HostedSeat, PlayerRound, PlayerState } from "@getsmartr/rooms";
import { gameName, lang, ui } from "./i18n.ts";
import { formatClock } from "./view.ts";
import { ANIMALS, type Racer, zooAnimal, zooMap } from "./zoo-map.ts";

type Fact = { text: string; solution: number; again?: boolean };
export type ZooView = {
  paces: number;
  course: number;
  gapMs: number;
  index: number;
  prompt: string;
  limitMs: number;
  unsolved: number;
  last: Fact | null;
  right: boolean;
  boost: number;
  /** The host's time of this child's last accepted answer, or of Go: the card's clock starts here. */
  shownAt?: number;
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
function boostName(n: number) {
  const [en, hu] = BOOSTS[n - 1] ?? BOOSTS[0];
  return `${word(en, hu)} +${n}`;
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
    <div class="zoo-dock"><div class="zoo-say"><b role="status"></b><small></small></div><form hidden><label><strong data-fact></strong> <input inputmode="none" autocomplete="off" maxlength="4"></label><div class="zoo-meter"><span></span><span></span><span></span></div><div class="zoo-pad">${keys.join("")}<button type="submit"></button></div></form>${solo}</div></section>`;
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
    cart = get(".zoo-stage > s");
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
    // The card last focused, and when the current card opens on this screen's clock.
    card = -1,
    opens = 0,
    slots: string[] = ["", "", "", ""];
  const showing = () => started && !finished && Date.now() >= opens && !!v?.prompt;
  const text = (el: Element, value: string) => {
    if (el.textContent !== value) el.textContent = value;
  };
  function controls() {
    const show = showing();
    form.hidden = !started || finished || !v;
    form.classList.toggle("off", !show);
    input.readOnly = !show || waiting;
    for (const b of all<HTMLButtonElement>(".zoo-pad button")) b.disabled = input.readOnly;
    text(get("[data-fact]"), show ? `${v?.prompt} =` : "…");
    if (!show || !v || card === v.index) return;
    card = v.index;
    // The box stays focused through the pause, and only a new focus makes a screen reader read the next sum.
    input.blur();
    input.focus({ preventScroll: true });
  }
  const pad = get(".zoo-pad");
  // Tapping a key must not take the focus, or a keyboard attached to a tablet stops typing.
  pad.onpointerdown = (e) => e.preventDefault();
  pad.onclick = (e) => {
    const key = (e.target as HTMLElement).dataset.key;
    if (key === undefined || input.readOnly) return;
    input.value = key ? (input.value + key).slice(0, 4) : input.value.slice(0, -1);
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!v || input.readOnly || !/^\d+$/.test(input.value) || Date.now() >= ends) return;
    waiting = true;
    send({ index: v.index, value: Number(input.value) });
    controls();
  };
  function tick() {
    const now = Date.now();
    const between = now < opens && !!v?.index;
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
    else if (between && v)
      cry = !v.right
        ? word("Oops!", "Hoppá!")
        : v.boost
          ? boostName(v.boost)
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
    const old = v?.index;
    const seen = h?.view as Record<string, unknown> | null | undefined;
    // `previous` is the view as the host sent it, from before the results took the round away.
    const sent = seen ?? (previous as Record<string, unknown> | undefined);
    const next = sent ? read(sent) : v;
    // With no host time (an older host) the pause counts from when the view arrived.
    const arrived = next && next.index !== v?.index ? Date.now() : undefined;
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
    // A board broadcast, repeat acknowledgement or reconnect is not another accepted answer.
    if (v && old !== undefined && v.index > old) {
      input.value = "";
      moved = Date.now() + 1200;
    }
    if (v) {
      const pause = v.index ? v.gapMs : 0;
      if (v.shownAt !== undefined) opens = v.shownAt - (s.offsetMs ?? 0) + pause;
      else if (arrived !== undefined) opens = arrived + pause;
    }
    clearTimeout(gap);
    const between = !finished && Date.now() < opens && !!v?.index;
    if (!finished && Date.now() < opens && opens !== Number.POSITIVE_INFINITY)
      gap = window.setTimeout(() => sync(race), opens - Date.now());
    if (finished) moved = 0;
    stage.className = `zoo-stage ${free ? "escaped" : finished ? "over" : started ? "running" : "ready"}`;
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
      const fact = `${v.last.text} = ${v.last.solution}`;
      if (!v.right) {
        big = fact;
        small = held ? trapped : word("It will come back.", "Később visszatér.");
      } else {
        big = v.boost ? boostName(v.boost) : word("You are free!", "Kiszabadultál!");
        small = v.last.again
          ? word("Solved. The buggy drops back.", "Megoldottad. A kisautó lemarad.")
          : fact;
      }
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
      small = held ? trapped : word("Quick answers go further.", "A gyors válasz messzebbre visz.");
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
