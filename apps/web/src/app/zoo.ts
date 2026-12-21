import "./zoo.css";
import type { HostedSeat, PlayerRound, PlayerState } from "@getsmartr/rooms";
import { gameName, lang, ui } from "./i18n.ts";
import { formatClock } from "./view.ts";
import { course } from "./zoo-scene.ts";

type Fact = { text: string; solution: number };
export type ZooView = {
  score: number;
  index: number;
  prompt: string;
  missed: Fact[];
  last: Fact | null;
  right: boolean;
};
type Race = Pick<PlayerState, "id" | "nickname"> & {
  hostAway?: boolean;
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
const solved = (f: Fact) => `${f.text} = ${f.solution}. `;

export function zooBoard(root: HTMLElement, send: (a: Record<string, unknown>) => void, solo = "") {
  root.innerHTML = `<section class="panel zoo">
    <div class="zoo-hud"><b></b><div><progress max="10"></progress><span></span></div><strong></strong><time></time></div>
    <div class="zoo-stage"><img alt="" src="/zoo/gate.webp"><canvas hidden aria-hidden="true"></canvas><i></i><i></i><i></i><b role="status"></b><strong data-name></strong></div>
    <div class="zoo-dock"><div><b role="status"></b><small data-stats></small></div>
    <button class="btn" data-retry hidden></button><form hidden><label><strong data-fact></strong> <input inputmode="numeric" autocomplete="off" required pattern="-?[0-9]+"></label> <button class="btn primary"></button></form>${solo}</div></section>`;
  const get = <T extends HTMLElement = HTMLElement>(q: string) => root.querySelector<T>(q) as T;
  const form = get<HTMLFormElement>("form"),
    input = get<HTMLInputElement>("input"),
    submit = get<HTMLButtonElement>("form button"),
    retry = get("[data-retry]"),
    feedback = get(".zoo-dock b"),
    stage = get(".zoo-stage"),
    image = get<HTMLImageElement>("img"),
    progress = get<HTMLProgressElement>("progress");
  let v: ZooView | undefined,
    waiting = true,
    rehearsing = -1,
    reviewed: Fact | undefined,
    correct = false,
    start = 0,
    ends = 0,
    duration = 0,
    started = false,
    gap = 0,
    boost = 0,
    finished = false;
  const stop = course(get<HTMLCanvasElement>("canvas"), () =>
    finished ? null : !started ? 0 : Date.now() < boost ? 4 : 1,
  );
  function practiceFeedback() {
    const result =
      rehearsing === 3
        ? word("All caught up.", "Minden feladat sikerült.")
        : reviewed
          ? solved(reviewed) + (correct ? ui("right") : ui("retry"))
          : word("Try the missed facts.", "Próbáld újra az elrontott feladatokat.");
    return `${result} ${word("Your score stays the same.", "A pontszámod nem változik.")}`;
  }
  function controls() {
    const practice = v?.missed[rehearsing];
    const show = !!practice || (started && !finished && !gap && !!v?.prompt);
    const focus = form.hidden && show;
    form.hidden = !show;
    retry.hidden = v?.missed.length !== 3 || rehearsing >= 0;
    if (!show) return;
    const prompt = `${practice?.text ?? v?.prompt} =`;
    const label = get("[data-fact]");
    if (label.textContent !== prompt) label.textContent = prompt;
    input.readOnly = submit.disabled = waiting && !practice;
    if (focus) input.focus({ preventScroll: true });
  }
  retry.onclick = () => {
    rehearsing = 0;
    feedback.textContent = practiceFeedback();
    controls();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!v || form.hidden || !input.validity.valid) return;
    const value = Number(input.value);
    if (!Number.isSafeInteger(value)) return;
    const f = v.missed[rehearsing];
    if (f) {
      reviewed = f;
      correct = f.solution === value;
      if (correct) rehearsing++;
      feedback.textContent = practiceFeedback();
      input.value = "";
      controls();
      input.focus();
    } else if (!waiting && Date.now() < ends) {
      waiting = true;
      controls();
      send({ index: v.index, value });
    }
  };
  function tick() {
    const now = Date.now();
    const clock = get("time");
    const remaining = formatClock(Math.min(duration, ends - now));
    if (clock.textContent !== remaining) clock.textContent = remaining;
    stage.classList.toggle("dash", now < boost && !finished);
    if (!finished && now >= ends) {
      finished = true;
      stage.className = "zoo-stage over";
      feedback.textContent = word("Round over.", "Vége a fordulónak.");
      controls();
    }
    const count = Math.ceil((start - now) / 1000);
    const title = get(".zoo-stage b");
    let text = "";
    if (v?.score === 10) text = word("Escaped!", "Megszöktél!");
    else if (!finished && Number.isFinite(count)) {
      if (count > 0) text = String(count);
      else if (now < boost) text = "+1";
      else if (now < start + 850) text = word("Go!", "Rajt!");
    }
    if (title.textContent !== text) title.textContent = text;
  }
  return {
    root,
    stop() {
      clearTimeout(gap);
      stop();
    },
    tick,
    sync(s: Race, previous?: ZooView) {
      const r = s.round,
        h = r?.hosted;
      const old = v?.index;
      v = (h?.view as ZooView | undefined) ?? previous ?? v;
      started = !!r?.started;
      start = r?.startsAtLocal ?? 0;
      duration = r?.start.durationMs ?? 0;
      ends = start + duration;
      waiting = !h || h.ack < h.seq || !!h.resync || !!s.hostAway;
      const score = v?.score ?? 0,
        misses = v?.missed.length ?? 0,
        caught = misses === 3,
        free = score === 10;
      finished = caught || free || Date.now() >= ends;
      const rows = r?.board ?? s.results?.results ?? [];
      // Player levels are private. The public table seats identify the starters before the first board.
      const nearby = rows.length
        ? rows
        : (r?.start.tables ?? []).flatMap((t) => t.seats.map((id) => ({ id, score: 0 })));
      const own = rows.find((x) => x.id === s.id);
      const tied = rows.some((x) => x.id !== s.id && x.rank === own?.rank);
      get(".zoo-hud b").textContent = gameName("zoo");
      get(".zoo-hud strong").textContent = solo
        ? word("Solo", "Egyedül")
        : own
          ? ui(tied ? "placeTied" : "place", { rank: own.rank, total: rows.length })
          : `${nearby.length} ${word("racers", "versenyző")}`;
      get("[data-name]").textContent = `${s.nickname} (${ui("you")})`;
      get(".zoo-hud span").textContent = `${score} / 10`;
      progress.value = score;
      progress.setAttribute("aria-label", ui("unit.boosts"));
      get("[data-stats]").textContent =
        start === Infinity
          ? word(
              "10 boosts to escape · 3 misses bring the buggy",
              "10 gyorsítás a szökéshez · 3 hiba után jön a kisautó",
            )
          : `${score} / 10 ${ui("unit.boosts")} · ${misses} / 3 ${word("misses", "hiba")}`;
      submit.textContent = ui("submit");
      retry.textContent = word("Practise missed facts", "Elrontott feladatok gyakorlása");
      const file = `/zoo/${caught ? "buggy" : free ? "waterfall" : "gate"}.webp`;
      if (image.getAttribute("src") !== file) image.src = file;
      stage.className = `zoo-stage ${caught ? "caught" : free ? "escaped" : finished ? "over" : started ? "running" : "ready"}`;
      const others = nearby
        .filter((x) => x.id !== s.id && (!free || x.score === 10))
        .sort((a, b) => Math.abs(a.score - score) - Math.abs(b.score - score));
      stage.querySelectorAll("i").forEach((el, i) => {
        const runner = i ? others[i - 1] : { id: s.id ?? "p1", score };
        el.hidden = !runner;
        if (!runner) return;
        el.className = ["fox", "panda", "rabbit"][(Number(runner.id.slice(1)) - 1) % 3] ?? "fox";
        el.style.setProperty("--gap", String(Math.max(-3, Math.min(3, runner.score - score))));
      });
      // A board broadcast, repeat acknowledgement or reconnect is not another accepted answer.
      if (v && old !== undefined && v.index > old) {
        input.value = "";
        if (v.right && !finished) boost = Date.now() + 1000;
        if (!finished) {
          gap = window.setTimeout(() => {
            gap = 0;
            if (!finished) feedback.textContent = ui("typeAnswer");
            tick();
            controls();
          }, 3000);
        }
      }
      const fact = v?.last && (gap || caught || free) ? solved(v.last) : "";
      let message = ui("typeAnswer");
      if (rehearsing >= 0) message = practiceFeedback();
      else if (caught)
        message =
          fact + word("Caught. Ride back and practise.", "Elkaptak. A visszaúton gyakorolhatsz.");
      else if (free) message = fact + word("You reached the waterfall!", "Elérted a vízesést!");
      else if (finished) message = word("Round over.", "Vége a fordulónak.");
      else if (start === Infinity) message = word("Ready for the waterfall?", "Irány a vízesés?");
      else if (!started) message = ui("getReady");
      else if (gap)
        message =
          fact +
          (v?.right
            ? word("Speed boost!", "Gyorsítás!")
            : word("Try the next one.", "Próbáld a következőt."));
      if (feedback.textContent !== message) feedback.textContent = message;
      tick();
      controls();
    },
  };
}
