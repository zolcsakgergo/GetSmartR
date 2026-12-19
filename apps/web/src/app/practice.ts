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
import { openHelp } from "./help-link.ts";
import { homeScreen } from "./home.ts";
import { gameName, ui } from "./i18n.ts";
import { avatarSeat } from "./identity.ts";
import { catalog, type PickerGame, picker, pickerKey, pickerStep, position } from "./picker.ts";
import { type PlaySnap, PlayView } from "./play.ts";
import type { Solo } from "./practice-table.ts";
import { resultsHtml } from "./results.ts";
import type { Ctx, Screen } from "./screen.ts";
import { isMaterial, type MaterialGame, TableView, tableHead } from "./table.ts";

const viewed = new WeakMap<Ctx, PickerGame>();
export function startPractice(ctx: Ctx): Screen {
  viewed.delete(ctx);
  return practiceScreen(ctx);
}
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

/** Pin It has its own screen, loaded the first time it is played so the first load does not carry it. */
function pinSolo(ctx: Ctx): Screen {
  let inner: Screen | null = null;
  let gone = false;
  void import("./pinit.ts").then((m) => {
    if (gone) return;
    inner = m.pinSoloScreen(ctx);
    inner.render();
  });
  return {
    render: () => inner?.render(),
    act: (name, el, ev) => inner?.act?.(name, el, ev),
    destroy() {
      gone = true;
      inner?.destroy();
    },
  };
}

type Stage = "intro" | "warmup" | "menu" | "setup" | "play" | "table" | "done";

/** Solo practice: the engine's warm-up first, then Sprint, Race to 10 or Survival at the kid's own level. */
export function practiceScreen(ctx: Ctx): Screen {
  let learner = (ctx.memory.get("learner") as Learner | undefined) ?? newLearner();
  let stage: Stage = learner.warmupLeft > 0 ? "intro" : "menu";
  let card = viewed.get(ctx) ?? "sprint";
  function select(id: PickerGame) {
    if (loadingTable) return;
    card = id;
    viewed.set(ctx, id);
    draw();
    ctx.announce(`${gameName(id)}, ${position("solo", id)}`);
  }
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
  let loadingTable = false;
  let failed = false;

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
        ? { n: Math.min(WARMUP_QUESTIONS, st.answers.length + 1), total: WARMUP_QUESTIONS }
        : null,
    };
  }

  /** Starts a game the host would run, here with this tab as the host: the same rules and drawing as a Brain Arena. */
  async function beginTable(id: MaterialGame): Promise<void> {
    if (loadingTable) return;
    loadingTable = true;
    failed = false;
    tableGame = id;
    draw();
    try {
      const { startSolo } = await import("./practice-table.ts");
      const me = ctx.me();
      solo = await startSolo({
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
      stage = "table";
      stop();
      timer = setInterval(() => {
        if (solo?.tick(Date.now())) syncTable();
        else tview?.tick();
        const label = ctx.root.querySelector<HTMLElement>("[data-act=stopTable]");
        if (label && solo?.over()) label.textContent = ui("seeResults");
      }, 250);
    } catch {
      failed = true;
      stage = "menu";
    }
    loadingTable = false;
    draw();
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
    stage = warm ? "menu" : "done";
    if (warm) ctx.announce(ui("warmupDone"));
    draw();
  }

  function tick(): void {
    check(Date.now());
    view?.tick();
  }

  function draw(): void {
    const me = ctx.me();
    if (stage !== "play" && stage !== "warmup") view = null;
    if (stage !== "table") tview = null;
    if (stage === "intro") {
      render(
        ctx.root,
        `<div class="narrow stack"><h1>${esc(ui("warmup"))}</h1><p class="lead">${esc(ui("warmupIntro"))}</p><button class="btn primary big" type="button" data-act="warmup" data-fid="go">${esc(ui("play"))}</button><button class="btn" type="button" data-act="home">${esc(ui("back"))}</button></div>`,
      );
    } else if (stage === "menu") {
      const note = learner.answered > 0 && learner.warmupLeft === 0 ? ui("warmupDone") : "";
      render(
        ctx.root,
        `<div class="narrow stack"><h1>${esc(ui("chooseGame"))}</h1>${note ? `<p class="lead">${esc(note)}</p>` : ""}${failed ? `<p class="alert" role="alert">${esc(ui("hostFailed"))}</p>` : ""}${picker("solo", card, loadingTable)}<button class="btn helpbtn" type="button" data-act="help" data-fid="help"><span class="q" aria-hidden="true">?</span>${esc(ui("help"))}</button><button class="btn" type="button" data-act="home">${esc(ui("back"))}</button></div>`,
      );
    } else if (stage === "setup") {
      render(
        ctx.root,
        `<div class="narrow stack"><h1>${esc(gameName("detectives"))}</h1><div class="field"><label class="lbl" for="colour">${esc(ui("detectives.colour"))}</label><select id="colour" data-colour data-fid="colour">${COLOURS.map((c) => `<option value="${c}"${c === colour ? " selected" : ""}>${esc(ui(`colour.${c}`))}</option>`).join("")}</select></div><div class="field"><label class="lbl" for="mission">${esc(ui("detectives.missionPick"))}</label><select id="mission" data-mission data-fid="mission">${Array.from({ length: unlockedMissions() }, (_, i) => `<option value="${i + 1}"${i + 1 === mission ? " selected" : ""}>${i + 1}</option>`).join("")}</select></div><button class="btn primary big" type="button" data-act="startTable" data-fid="go">${esc(ui("play"))}</button><button class="btn" type="button" data-act="menu">${esc(ui("back"))}</button></div>`,
      );
    } else if (stage === "table" && solo) {
      render(
        ctx.root,
        `<div data-play></div><div class="narrow stack"><button class="btn" type="button" data-act="stopTable" data-fid="stop">${esc(ui(solo.over() ? "seeResults" : "finishGame"))}</button></div>`,
      );
      tview = new TableView(ctx.root.querySelector("[data-play]") as HTMLElement, tableGame, {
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
        })}<button class="btn primary big" type="button" data-act="menu" data-fid="again">${esc(ui("playAgain"))}</button><button class="btn" type="button" data-act="home">${esc(ui("home"))}</button></div>`,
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
        })}<button class="btn primary big" type="button" data-act="menu" data-fid="again">${esc(ui("playAgain"))}</button><button class="btn" type="button" data-act="home">${esc(ui("home"))}</button></div>`,
      );
    } else if (state) {
      render(ctx.root, `<div data-play></div>`);
      view = new PlayView(ctx.root.querySelector("[data-play]") as HTMLElement, {
        answer,
        announce: ctx.announce,
      });
      view.sync(snapshot());
    }
  }

  return {
    render: draw,
    act(name, el) {
      if (view?.act(name, el) || tview?.act(name, el)) return;
      if (stage === "menu" && (name === "previousGame" || name === "nextGame"))
        return select(pickerStep(catalog.solo, card, name));
      if (name === "warmup") begin("sprint", true);
      else if (stage === "menu" && name === "useGame" && !loadingTable) {
        switch (card) {
          case "bingo":
            return void import("./bingo.ts").then((m) => ctx.go(m.bingoScreen));
          case "pinit":
            return ctx.go(pinSolo);
          case "pyramid":
            return void import("./pyramid.ts").then((m) => ctx.go(m.pyramidScreen));
          case "product4":
            return void loadProduct4().then((m) => ctx.go(m.product4Solo));
          case "balance":
            return void import("./balance.ts").then((m) => ctx.go(m.balanceScreen));
          case "target":
            return void import("./target.ts").then((m) => ctx.go(m.targetSoloScreen));
          case "zoo":
            return void import("./zoo-solo.ts").then((m) => ctx.go(m.zooSoloScreen));
          case "detectives":
            tableGame = card;
            stage = "setup";
            return draw();
          default:
            if (isMaterial(card)) return void beginTable(card);
            solo = null;
            return begin(card, false);
        }
      } else if (name === "startTable") void beginTable("detectives");
      else if (name === "stopTable") finishTable();
      else if (name === "menu") {
        stage = "menu";
        draw();
      } else if (name === "help") {
        openHelp(ctx, practiceScreen, card);
      } else if (name === "home") {
        ctx.go(homeScreen);
      }
    },
    input(ev) {
      const el = ev.target as HTMLSelectElement;
      if (el.matches("[data-pick]")) select(el.value as PickerGame);
      else if (el.matches("[data-colour]")) {
        colour = el.value;
        mission = Math.min(mission, unlockedMissions());
        draw();
      } else if (el.matches("[data-mission]")) mission = Number(el.value);
    },
    keydown(ev) {
      if (stage === "menu") {
        const act = pickerKey(ev);
        if (act) select(pickerStep(catalog.solo, card, act));
      } else if (stage === "play" || stage === "warmup") view?.key(ev);
      else if (stage === "table") tview?.keydown(ev);
    },
    destroy: stop,
  };
}
