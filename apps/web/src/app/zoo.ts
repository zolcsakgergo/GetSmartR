import { defaultCatalog, type Learner, newLearner, unlockedSkills } from "@getsmartr/core";
import {
  type GameDriver,
  levelsFromLearner,
  loadGame,
  type PlayerState,
  randomToken,
} from "@getsmartr/rooms";
import { esc, render } from "./dom.ts";
import { homeScreen } from "./home.ts";
import { lang, ui } from "./i18n.ts";
import type { Ctx, Screen } from "./screen.ts";
import { formatClock } from "./view.ts";
import { course, type Runner } from "./zoo-scene.ts";

type Fact = { text: string; solution: number };
export type ZooView = {
  score: number;
  index: number;
  prompt: string;
  missed: Fact[];
  last: Fact | null;
  right: boolean;
};
const word = (en: string, hu: string) => (lang() === "en" ? en : hu);
export function zooBoard(
  root: HTMLElement,
  send: (a: Record<string, unknown>) => void,
  alone = false,
) {
  root.innerHTML = `<section class="panel stack zoo"><div class="row between"><strong data-name></strong><time></time></div><div class="zoo-stage"><img alt="" src="/zoo/gate.webp"><canvas hidden aria-hidden="true"></canvas></div><progress max="10" value="0" aria-label="${word("Trail sections", "Ösvényszakaszok")}"></progress><p data-stats></p><p role="status" aria-live="polite"></p><button class="btn" data-retry hidden>${word("Practise missed facts", "Elrontott feladatok gyakorlása")}</button><form><label><strong data-fact></strong><input inputmode="numeric" autocomplete="off" required pattern="-?[0-9]+"></label> <button class="btn primary">${esc(ui("submit"))}</button></form></section>`;
  const get = <T extends Element>(q: string) => root.querySelector<T>(q) as T;
  const form = get<HTMLFormElement>("form"),
    input = get<HTMLInputElement>("input"),
    submit = get<HTMLButtonElement>("form button"),
    retry = get<HTMLButtonElement>("[data-retry]"),
    feedback = get("p[role=status]"),
    image = get<HTMLImageElement>("img"),
    canvas = get<HTMLCanvasElement>("canvas");
  let v: ZooView | null = null,
    waiting = true,
    rehearsing = -1,
    ended = false,
    ends = 0,
    boost = 0,
    racers: Runner[] = [],
    old = -1;
  const stop = course(canvas, () => ({
    score: v?.score ?? 0,
    boost,
    racers,
    caught: v?.missed.length === 3,
    ended: ended || v?.score === 10,
  }));
  function controls() {
    if (!v) return;
    const caught = v.missed.length === 3;
    const practising = caught && rehearsing >= 0 && rehearsing < v.missed.length;
    form.hidden = !practising && (ended || v.score === 10 || caught);
    retry.hidden = !caught || rehearsing >= 0;
    get("[data-fact]").textContent = (practising ? v.missed[rehearsing]?.text : v.prompt) + " = ";
    submit.disabled = waiting && !practising;
  }
  retry.onclick = () => {
    rehearsing = 0;
    controls();
    input.focus();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!v || form.hidden || !input.validity.valid) return;
    const value = Number(input.value);
    if (!Number.isSafeInteger(value)) return;
    if (rehearsing >= 0) {
      const f = v.missed[rehearsing];
      if (!f) return;
      const ok = f.solution === value;
      if (ok) rehearsing++;
      feedback.textContent =
        `${f.text} = ${f.solution}. ` +
        (ok ? word("Correct.", "Helyes.") : word("Try again.", "Próbáld újra.")) +
        " " +
        word("Your score stays the same.", "A pontszámod nem változik.");
    } else {
      if (waiting) return;
      waiting = true;
      send({ index: v.index, value });
    }
    input.value = "";
    controls();
  };
  function tick() {
    get("time").textContent = formatClock(Math.max(0, ends - Date.now()));
  }
  return {
    stop,
    tick,
    sync(s: PlayerState, previous?: ZooView) {
      const r = s.round,
        h = r?.hosted;
      v = (h?.view as ZooView | undefined) ?? previous ?? v;
      ended = s.phase === "results";
      if (!v) {
        form.hidden = true;
        return;
      }
      ends = r ? r.startsAtLocal + r.start.durationMs : Date.now();
      tick();
      waiting = !h || h.ack < h.seq;
      const rows = r?.board ?? s.results?.results ?? [];
      const own = rows.find((x) => x.id === s.id);
      const score = v.score;
      const other = rows
        .filter((x) => x.id !== s.id)
        .sort((a, b) => Math.abs(a.score - score) - Math.abs(b.score - score))
        .slice(0, 2);
      const animal = (id: string) => Math.max(0, (Number(id.slice(1)) || 1) - 1) % 3;
      racers = [
        { animal: animal(s.id ?? "p1"), gap: 0 },
        ...other.map((x) => ({ animal: animal(x.id), gap: score - x.score })),
      ];
      const tied = rows.some((x) => x.id !== s.id && x.rank === own?.rank);
      get("[data-name]").textContent =
        `${s.nickname} (${ui("you")})${alone ? "" : ` · ${own ? ui(tied ? "placeTied" : "place", { rank: own.rank, total: rows.length }) : "—"}`}`;
      get<HTMLProgressElement>("progress").value = v.score;
      get("[data-stats]").textContent =
        `${v.score} / 10 ${ui("unit.boosts")} · ${v.missed.length} / 3 ${word("misses", "hiba")}`;
      const caught = v.missed.length === 3,
        free = v.score === 10;
      const file = caught ? "buggy" : free ? "waterfall" : "gate";
      if (!image.src.endsWith(`/${file}.webp`)) image.src = `/zoo/${file}.webp`;
      if (v.index !== old || (ended && rehearsing < 0)) {
        if (old >= 0 && v.right && old !== v.index) boost = performance.now() + 1000;
        old = v.index;
        const fact = v.last ? `${v.last.text} = ${v.last.solution}. ` : "";
        feedback.textContent =
          fact +
          (caught
            ? word("Caught. Ride back and practise.", "Elkaptak. A visszaúton gyakorolhatsz.")
            : free
              ? word("You reached the waterfall!", "Elérted a vízesést!")
              : ended
                ? word("Round over.", "Vége a fordulónak.")
                : v.last
                  ? v.right
                    ? word("Speed boost!", "Gyorsítás!")
                    : word("Try the next one.", "Próbáld a következőt.")
                  : word("Solve a fact to run.", "Oldj meg egy feladatot az induláshoz."));
      }
      controls();
    },
  };
}

const ROUND_MS = 180_000;
/**
 * Zoo Escape alone: the room's own driver run in this tab, with no host, relay or classmates. The round is the
 * three minutes of a room's; nothing is saved, so a reload or a new tab starts clean.
 */
export function zooSoloScreen(ctx: Ctx): Screen {
  let board: ReturnType<typeof zooBoard> | null = null;
  let driver: GameDriver | null = null;
  let state: unknown;
  let startedAt = 0;
  let timer: ReturnType<typeof setInterval> | undefined;
  const timedOut = () => Date.now() >= startedAt + ROUND_MS;

  async function begin(): Promise<void> {
    const learner = (ctx.memory.get("learner") as Learner | undefined) ?? newLearner();
    const skills = unlockedSkills(learner, defaultCatalog)
      .filter((k) => /^(add|sub|mul|div)$/.test(k.gen))
      .map((k) => k.id);
    const levels = levelsFromLearner(defaultCatalog, learner, skills, {});
    driver ??= await loadGame("zoo");
    state = driver.init({
      seats: [{ id: "p1", levels, learner }],
      seed: randomToken(8),
      catalog: defaultCatalog,
      skills,
      mode: "own-level",
      levels,
      settings: {},
    });
    startedAt = Date.now();
    clearInterval(timer);
    timer = setInterval(() => (timedOut() ? show() : board?.tick()), 250);
    draw();
  }

  function show(): void {
    if (!board || !driver) return;
    const ended = timedOut();
    const view = driver.view(state, "p1") as ZooView;
    if (ended) clearInterval(timer);
    board.sync({
      id: "p1",
      nickname: ctx.me().nickname,
      phase: ended ? "results" : "playing",
      round: {
        hosted: { view, ack: 0, seq: 0 },
        startsAtLocal: startedAt,
        start: { durationMs: ROUND_MS },
      },
    } as unknown as PlayerState);
  }

  function draw(): void {
    board?.stop();
    render(
      ctx.root,
      `<div class="narrow stack"><div data-zoo></div><button class="btn primary big" data-act="again" data-fid="again">${esc(ui("playAgain"))}</button><button class="btn" data-act="home">${esc(ui("back"))}</button></div>`,
    );
    board = zooBoard(
      ctx.root.querySelector("[data-zoo]") as HTMLElement,
      (a) => {
        if (!driver || timedOut()) return;
        state = driver.act(state, "p1", a, Date.now() - startedAt);
        show();
      },
      true,
    );
    show();
  }

  void begin().catch(() => ctx.go(homeScreen));
  return {
    render: () => driver && draw(),
    act(name) {
      if (name === "again") void begin();
      else if (name === "home") ctx.go(homeScreen);
    },
    destroy() {
      clearInterval(timer);
      board?.stop();
    },
  };
}
