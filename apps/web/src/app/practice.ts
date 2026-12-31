import {
  type AnswerValue,
  defaultCatalog,
  type GameState,
  type Learner,
  type LegacyGameId,
  minigames,
  newLearner,
  unlockedSkills,
  WARMUP_QUESTIONS,
  warmupPool,
} from "@getsmartr/core";
import { randomToken } from "@getsmartr/rooms";
import { esc, loadProduct4, render } from "./dom.ts";
import { homeScreen } from "./home.ts";
import { gameName, ui } from "./i18n.ts";
import { avatarSeat } from "./identity.ts";
import { chosen, finished, type PickerGame } from "./picker.ts";
import { type PlaySnap, PlayView } from "./play.ts";
import type { Solo } from "./practice-table.ts";
import { againHtml, resultsHtml } from "./results.ts";
import type { Ctx, Screen, ScreenFactory } from "./screen.ts";
import { isMaterial, type MaterialGame, TableView, tableHead } from "./table.ts";

const COLOURS = ["red", "orange", "gold", "green", "blue", "silver"];
/** Longest a solo Race or Survival may run, as in a room. */
const SOLO_CAP_MS: Record<LegacyGameId, number> = {
  sprint: 60_000,
  race: 180_000,
  survival: 300_000,
};
/** The warm-up has no clock of its own: it ends after the engine's warm-up questions, so its game clock is set far out. */
const WARMUP_CLOCK_MS = 3_600_000;
/** A kid's answer time is never counted as faster than this, as in a room. */
const MIN_ELAPSED_MS = 300;

type Stage = "intro" | "warmup" | "open" | "setup" | "play" | "table" | "done";

/** One game played alone: the engine's warm-up first when it is still due, then the chosen game at the kid's own level. */
export function practiceScreen(ctx: Ctx, card: PickerGame): Screen {
  let learner = (ctx.memory.get("learner") as Learner | undefined) ?? newLearner();
  let stage: Stage = learner.warmupLeft > 0 ? "intro" : "open";
  chosen.set(ctx, card);
  let gameId: LegacyGameId = "sprint";
  let state: GameState | null = null;
  let shownAt = 0;
  let pausedUntil = 0;
  let startedAt = 0;
  let view: PlayView | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let solo: Solo | null = null;
  let tableGame: MaterialGame = "fortune";
  let tview: TableView | null = null;
  let colour = "red";
  let mission = 1;
  let loading = false;
  let failed = false;
  let active = true;
  let shown: Stage | undefined;

  async function whileLoading(load: () => Promise<(() => void) | undefined>): Promise<void> {
    if (loading) return;
    loading = true;
    failed = false;
    draw();
    try {
      const finish = await load();
      if (active) finish?.();
    } catch {
      failed = true;
    } finally {
      loading = false;
      if (active) draw();
    }
  }

  function launch(load: () => Promise<ScreenFactory>): void {
    void whileLoading(async () => {
      const screen = await load();
      return () => ctx.go(screen);
    });
  }

  const save = () => ctx.memory.set("learner", learner);
  const stop = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };

  function snapshot(): PlaySnap {
    const st = state as GameState;
    const step = minigames[gameId].next(st);
    const last = st.answers.at(-1);
    const warm = stage === "warmup";
    const me = ctx.me();
    return {
      gameId,
      name: me.nickname,
      avatar: me.avatar,
      seat: avatarSeat(me.avatar),
      stage: step.done ? "wait" : "play",
      startsAt: 0,
      endsAt: startedAt + SOLO_CAP_MS[gameId],
      durationMs: SOLO_CAP_MS[gameId],
      question: step.done ? null : step.question,
      answered: st.answers.length,
      lastRight: last?.right ?? null,
      lastPoints: last?.points ?? 0,
      score: st.score,
      unit: "points",
      pending: false,
      streak: st.streak,
      right: st.right,
      target: st.config.target ?? 10,
      lives: gameId === "survival" ? st.lives : null,
      livesMax: st.config.lives ?? 3,
      pausedUntil,
      rank: null,
      waitKey: "roundOver",
      warmup: warm
        ? {
            // Counted from what is still due, not from this run, which starts over after a child leaves part way.
            n: Math.min(WARMUP_QUESTIONS, WARMUP_QUESTIONS - st.learner.warmupLeft + 1),
            total: WARMUP_QUESTIONS,
          }
        : null,
    };
  }

  /** Starts a game the host would run, here with this tab as the host: the same rules and drawing as a Brain Arena. */
  function beginTable(id: MaterialGame): void {
    void whileLoading(async () => {
      const { startSolo } = await import("./practice-table.ts");
      if (!active) return;
      const me = ctx.me();
      const loaded = await startSolo({
        game: id,
        catalog: defaultCatalog,
        skills: unlockedSkills(learner, defaultCatalog).map((sk) => sk.id),
        learner,
        seed: randomToken(8),
        locale: ctx.lang(),
        name: me.nickname,
        avatar: me.avatar,
        computerName: ui(id === "tug" ? "tug.pacer" : "computer"),
        ...(id === "detectives" ? { colour, mission } : {}),
      });
      return () => {
        solo = loaded;
        tableGame = id;
        stage = "table";
        stop();
        timer = setInterval(() => {
          if (solo?.tick(Date.now())) syncTable();
          else tview?.tick();
          const label = ctx.root.querySelector<HTMLElement>("[data-act=stopTable]");
          if (label && solo?.over()) label.textContent = ui("seeResults");
        }, 250);
      };
    });
  }

  /** Missions of the chosen colour this tab has unlocked: the first, then each one after a mission is cracked. */
  function unlockedMissions(): number {
    const saved = (ctx.memory.get("detectiveProgress") ?? {}) as Record<string, number>;
    return Math.max(1, Math.min(10, saved[colour] ?? 1));
  }

  function saveProgress(): void {
    if (!solo || tableGame !== "detectives") return;
    const saved = { ...(ctx.memory.get("detectiveProgress") ?? {}) } as Record<string, number>;
    for (const [c, n] of Object.entries(solo.progress()))
      saved[c] = Math.max(saved[c] ?? 1, n ?? 1);
    ctx.memory.set("detectiveProgress", saved);
  }

  function syncTable(): void {
    if (!solo || !tview) return;
    const me = ctx.me();
    const stats = solo.stats();
    tview.sync({
      view: solo.view(),
      me: "p1",
      people: solo.people,
      head: tableHead({
        name: me.nickname,
        avatar: me.avatar,
        seat: avatarSeat(me.avatar),
        score: stats.score,
        unit: stats.unit,
        endsAt: solo.endsAt,
      }),
      endsAt: solo.endsAt ?? 0,
      wait: solo.over(),
      idle: "tableSeat",
      alone: true,
    });
  }

  function finishTable(): void {
    if (!solo) return;
    stop();
    const r = solo.stats();
    if (r.learner) {
      learner = r.learner;
      save();
    }
    stage = "done";
    draw();
  }

  function begin(id: LegacyGameId, warm: boolean): void {
    gameId = warm ? "sprint" : id;
    const pool = warm
      ? warmupPool(defaultCatalog)
      : unlockedSkills(learner, defaultCatalog).map((s) => s.id);
    state = minigames[gameId].init({
      gameId,
      catalog: defaultCatalog,
      seed: randomToken(8),
      playerId: "solo",
      mode: "own-level",
      skillIds: pool,
      learner,
      durationMs: warm ? WARMUP_CLOCK_MS : SOLO_CAP_MS[gameId],
      target: 10,
      lives: 3,
    });
    stage = warm ? "warmup" : "play";
    startedAt = Date.now();
    shownAt = startedAt;
    pausedUntil = 0;
    view = null;
    draw();
    stop();
    timer = setInterval(tick, 250);
  }

  function answer(value: AnswerValue): void {
    if (!state) return;
    const now = Date.now();
    const step = minigames[gameId].next(state);
    if (step.done || now < pausedUntil) return;
    const out = minigames[gameId].answer(
      state,
      step.question,
      value,
      Math.max(MIN_ELAPSED_MS, now - shownAt),
    );
    if (!out.outcome) return;
    state = out.state;
    learner = state.learner;
    save();
    pausedUntil = now + out.outcome.points.pauseMs;
    shownAt = pausedUntil;
    check(now);
  }

  /** Ends the run when the game's own rule says so, when the warm-up is used up, or when the clock runs out. */
  function check(now: number): void {
    if (!state) return;
    const over = minigames[gameId].next(state).done;
    const warmDone = stage === "warmup" && state.learner.warmupLeft === 0;
    const late = stage === "play" && now >= startedAt + SOLO_CAP_MS[gameId];
    if (over || warmDone || late) finish();
    else view?.sync(snapshot());
  }

  function finish(): void {
    stop();
    const warm = stage === "warmup";
    learner = (state as GameState).learner;
    save();
    if (!warm) {
      stage = "done";
      draw();
    } else open();
  }

  function tick(): void {
    check(Date.now());
    view?.tick();
  }

  function draw(): void {
    const me = ctx.me();
    const disabled = loading ? " disabled" : "";
    const error = failed ? `<p class="alert" role="alert">${esc(ui("loadFailed"))}</p>` : "";
    if (stage !== "play" && stage !== "warmup") view = null;
    if (stage !== "table") tview = null;
    if (stage !== shown) scrollTo(0, 0);
    shown = stage;
    if (stage === "intro") {
      render(
        ctx.root,
        `<div class="narrow stack"><h1>${esc(ui("warmup"))}</h1><p class="lead">${esc(ui("warmupIntro"))}</p><button class="btn primary big" type="button" data-act="warmup" data-fid="go">${esc(ui("play"))}</button><button class="btn" type="button" data-act="home">${esc(ui("back"))}</button></div>`,
      );
    } else if (stage === "open") {
      // Only seen while the game's own code loads, or when it failed to.
      render(
        ctx.root,
        `<div class="narrow stack"><h1>${esc(gameName(card))}</h1>${error}<button class="btn" type="button" data-act="home">${esc(ui("back"))}</button></div>`,
      );
    } else if (stage === "setup") {
      render(
        ctx.root,
        `<div class="narrow stack"><h1>${esc(gameName("detectives"))}</h1>${error}<div class="field"><label class="lbl" for="colour">${esc(ui("detectives.colour"))}</label><select id="colour" data-colour data-fid="colour"${disabled}>${COLOURS.map((c) => `<option value="${c}"${c === colour ? " selected" : ""}>${esc(ui(`colour.${c}`))}</option>`).join("")}</select></div><div class="field"><label class="lbl" for="mission">${esc(ui("detectives.missionPick"))}</label><select id="mission" data-mission data-fid="mission"${disabled}>${Array.from({ length: unlockedMissions() }, (_, i) => `<option value="${i + 1}"${i + 1 === mission ? " selected" : ""}>${i + 1}</option>`).join("")}</select></div><button class="btn primary big" type="button" data-act="startTable" data-fid="go"${disabled}>${esc(ui("play"))}</button><button class="btn" type="button" data-act="home"${disabled}>${esc(ui("back"))}</button></div>`,
      );
    } else if (stage === "table" && solo) {
      const kept = tview && ctx.root.querySelector<HTMLElement>("[data-play]");
      // Tug of War covers the page, so its own panel holds the way to finish.
      const stopper =
        tableGame === "tug"
          ? ""
          : `<div class="narrow stack"><button class="btn" type="button" data-act="stopTable" data-fid="stop">${esc(ui(solo.over() ? "seeResults" : "finishGame"))}</button></div>`;
      render(ctx.root, `<div data-play></div>${stopper}`);
      const at = ctx.root.querySelector("[data-play]") as HTMLElement;
      // A language change redraws the words around the game; its own node keeps what the child has typed.
      if (kept) at.replaceWith(kept);
      else
        tview = new TableView(at, tableGame, {
          send: (a) => {
            solo?.act(a);
            saveProgress();
            syncTable();
            const stopLabel = ctx.root.querySelector<HTMLElement>("[data-act=stopTable]");
            if (stopLabel && solo?.over()) stopLabel.textContent = ui("seeResults");
          },
          announce: ctx.announce,
        });
      syncTable();
    } else if (stage === "done" && solo && isMaterial(tableGame)) {
      const r = solo.stats();
      render(
        ctx.root,
        `<div class="narrow stack"><h1>${esc(ui("results"))}</h1>${resultsHtml({
          name: me.nickname,
          avatar: me.avatar,
          seat: avatarSeat(me.avatar),
          score: r.score,
          unit: r.unit,
          right: r.right,
          wrong: r.wrong,
        })}${r.finished ? finished(ctx, card) : ""}${againHtml()}</div>`,
      );
    } else if (stage === "done" && state) {
      const r = minigames[gameId].result(state);
      render(
        ctx.root,
        `<div class="narrow stack"><h1>${esc(ui("results"))}</h1>${resultsHtml({
          name: me.nickname,
          avatar: me.avatar,
          seat: avatarSeat(me.avatar),
          score: r.score,
          right: r.right,
          wrong: r.wrong,
          bestStreak: r.bestStreak,
          fastestRightMs: r.fastestRightMs,
        })}${finished(ctx, card)}${againHtml()}</div>`,
      );
    } else if (state) {
      const kept = view && ctx.root.querySelector<HTMLElement>("[data-play]");
      render(ctx.root, `<div data-play></div>`);
      const at = ctx.root.querySelector("[data-play]") as HTMLElement;
      if (kept) at.replaceWith(kept);
      else view = new PlayView(at, { answer, announce: ctx.announce });
      view?.sync(snapshot());
    }
  }

  /** Opens the chosen game. */
  function open(): void {
    stage = "open";
    switch (card) {
      case "bingo":
        launch(() => import("./bingo.ts").then((m) => m.bingoScreen));
        break;
      case "pinit":
        launch(() => import("./pinit.ts").then((m) => m.pinSoloScreen));
        break;
      case "pyramid":
        launch(() => import("./pyramid.ts").then((m) => m.pyramidScreen));
        break;
      case "product4":
        launch(() => loadProduct4().then((m) => m.product4Solo));
        break;
      case "balance":
        launch(() => import("./balance.ts").then((m) => m.balanceScreen));
        break;
      case "target":
        launch(() => import("./target.ts").then((m) => m.targetSoloScreen));
        break;
      case "reef":
        launch(() => import("./reef.ts").then((m) => m.reefSoloScreen));
        break;
      case "gulp":
        launch(() => import("./gulp.ts").then((m) => m.gulpSoloScreen));
        break;
      case "juggle":
        launch(() => import("./juggle.ts").then((m) => m.juggleSoloScreen));
        break;
      case "nap":
        launch(() => import("./nap.ts").then((m) => m.napSoloScreen));
        break;
      case "zoo":
        launch(() => import("./zoo-solo.ts").then((m) => m.zooSoloScreen));
        break;
      case "detectives":
        tableGame = card;
        stage = "setup";
        draw();
        break;
      default:
        if (isMaterial(card)) beginTable(card);
        else {
          solo = null;
          begin(card, false);
        }
    }
  }

  return {
    // The warm-up keeps its answers as it goes, so only a game in progress is lost by leaving.
    busy: () => stage === "play" || (stage === "table" && !solo?.over()),
    render() {
      if (stage === "open" && !loading && !failed) open();
      else draw();
    },
    act(name, el) {
      if (loading && name !== "home") return;
      if (view?.act(name, el) || tview?.act(name, el)) return;
      if (name === "warmup") begin("sprint", true);
      else if (name === "again") open();
      else if (name === "startTable") beginTable("detectives");
      else if (name === "stopTable") finishTable();
      else if (name === "home") ctx.go(homeScreen);
    },
    input(ev) {
      if (loading) return;
      const el = ev.target as HTMLSelectElement;
      if (el.matches("[data-colour]")) {
        colour = el.value;
        mission = Math.min(mission, unlockedMissions());
        draw();
      } else if (el.matches("[data-mission]")) mission = Number(el.value);
    },
    keydown(ev) {
      if (loading) return;
      if (stage === "play" || stage === "warmup") view?.key(ev);
      else if (stage === "table") tview?.keydown(ev);
    },
    solo: true,
    destroy() {
      active = false;
      stop();
    },
  };
}
