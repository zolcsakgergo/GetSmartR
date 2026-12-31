import {
  CODE_ALPHABET,
  CODE_LENGTH,
  ConnectError,
  normalizeRoomCode,
  PlayerSession,
  type PlayerState,
  type RoundEndMsg,
} from "@getsmartr/rooms";
import { connector } from "./connector.ts";
import { esc, loadProduct4, render, stickerHtml } from "./dom.ts";
import { homeScreen, meCard, rerollInto } from "./home.ts";
import { lang, ui, word } from "./i18n.ts";
import { loading, spare, stopLoading, tugTeams } from "./loading.ts";
import type { PlaySnap, PlayView } from "./play.ts";
import { awardsHtml, boardHtml, resultsHtml } from "./results.ts";
import type { Ctx, Screen } from "./screen.ts";
import { scoreUnit, slotHtml } from "./slots.ts";
import { isMaterial, loadScreen, TableView, tableHead } from "./table.ts";
import { teamName, winnerHtml, withTeams } from "./teams.ts";
import { seatFill } from "./view.ts";

const loadPlay = () => import("./play.ts");
/** The code of each game that brings a board of its own; the others play on the round view or the table screens. */
const BOARDS = {
  zoo: () => import("./zoo.ts"),
  nap: () => import("./nap.ts"),
  gulp: () => import("./gulp.ts"),
  reef: () => import("./reef.ts"),
  juggle: () => import("./juggle.ts"),
  pinit: () => import("./pinit.ts"),
  pyramid: () => import("./pyramid.ts"),
  product4: loadProduct4,
  balance: () => import("./balance.ts"),
  target: () => import("./target.ts"),
};
/** Everything a child's page needs before it can take its first answer in a game. */
const gameCode = (id: string): Promise<unknown> =>
  isMaterial(id) ? loadScreen(id) : (BOARDS[id as keyof typeof BOARDS]?.() ?? Promise.resolve());

/** The kid's side: code or QR link, knock, wait, play, results, and every way a room can end. */
export function joinScreen(
  ctx: Ctx,
  link?: { code: string; roomKey?: string | undefined; broken?: boolean },
  /** The code of an arena this tab holds a seat in: it is knocked on at once. */
  back?: string,
): Screen {
  let code = link?.code ?? back ?? "";
  let gone = false;
  let roomKey: string | undefined = link?.roomKey;
  let session: PlayerSession | null = null;
  let ps: PlayerState | null = null;
  let error: string | null = null;
  let connecting = false;
  /** The code was sent short, or something longer was pasted. */
  let wrongLength = false;
  let showAll = false;
  /** 1 while a start the host numbered is being fetched for, 2 once this page is ready for it. */
  let wait = 0;
  /** The phase a wait on screen belongs to. */
  let shown: string | undefined;
  let lastGame = "sprint";
  let drawn = "";
  let view: PlayView | null = null;
  // The round view is fetched when Join opens, not with Home, whose first load has no room for it.
  // A failure here is met again, and shown, at the knock.
  loadPlay().catch(() => {});
  let Play: typeof PlayView;
  let pin: { sync(v: never): void; destroy(): void } | null = null;
  let bal: import("./balance.ts").BalanceView | null = null;
  let pyramid: { sync(v: never): void } | null = null;
  let zoo: ReturnType<typeof import("./zoo.ts").zooBoard> | null = null;
  let privateRace: import("./zoo.ts").ZooView | null = null;
  let seaGame: import("./sea/board.ts").SeaGame | null = null;
  /** A sea game's board, kept across room redraws so the water and a half-typed answer stay as they are. */
  function mountSea(at: HTMLElement, id: "nap" | "gulp" | "reef" | "juggle") {
    if (seaGame && ps) {
      at.replaceWith(seaGame.root);
      seaGame.sync(ps);
      return;
    }
    // Each game seats itself, so that the first load carries one call for all of them.
    mount(at, BOARDS[id] as typeof BOARDS.nap, (m) =>
      m.seat(
        at,
        (a) => session?.act(a),
        () => ps,
        (game) => (seaGame = game),
      ),
    );
  }
  /** Draws a board once its code is in, unless the page has moved on. */
  function mount<M>(at: HTMLElement, get: () => Promise<M>, draw: (m: M) => void) {
    const id = ps?.round?.start.gameId;
    void loading(get, home, `game.${id}`).then((m) => {
      if (at.isConnected) draw(m);
    });
  }
  function mountZoo(at: HTMLElement) {
    // Keep the same form and feedback timer across room redraws and the handoff to results.
    if (zoo && ps) {
      at.replaceWith(zoo.root);
      zoo.sync(ps, privateRace ?? undefined);
      return;
    }
    mount(at, BOARDS.zoo, (m) => {
      if (!ps) return;
      zoo = m.zooBoard(at, (a) => session?.act(a));
      zoo.sync(ps, privateRace ?? undefined);
    });
  }
  let p4: { set(v: never): void } | null = null;
  /** The play area of a game the host runs, once its round has started. */
  let tview: TableView | null = null;
  /** Set while a language change redraws: the game under way then keeps its node and what is typed in it. */
  let relang = false;
  let unsubscribe: (() => void) | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  const fromLink = link?.roomKey !== undefined;

  const why = (): string => {
    if ([...code].some((c) => !CODE_ALPHABET.includes(c))) return ui("codeLetters");
    return wrongLength ? ui("codeSix") : "";
  };
  function showWhy(): void {
    const at = ctx.root.querySelector<HTMLElement>("[data-why]");
    const text = why();
    if (!at || at.textContent === text) return;
    at.textContent = text;
    at.hidden = !text;
    if (text) ctx.announce(text);
  }
  /** The tiles stand in for the unseen input, so they show where the next letter goes. */
  function markCaret(input: HTMLInputElement): void {
    const at = Math.min(input.selectionStart ?? code.length, CODE_LENGTH - 1);
    ctx.root.querySelectorAll("[data-tiles] span").forEach((t, i) => {
      t.classList.toggle("at", i === at);
    });
  }

  const stopTimer = () => {
    if (timer) clearInterval(timer);
    timer = null;
  };

  function snapshot(s: PlayerState): PlaySnap {
    const r = s.round;
    if (!r) throw new Error("No round to show");
    const g = r.game;
    const last = g?.answers.at(-1);
    const row = r.board.find((b) => b.id === s.id);
    const rank = row
      ? {
          rank: row.rank,
          total: r.board.length,
          tied: r.board.some((b) => b.id !== row.id && b.rank === row.rank),
        }
      : null;
    const id = r.start.gameId;
    const over = !r.question;
    return {
      gameId: id,
      name: s.nickname,
      avatar: s.identity.avatar,
      seat: s.id ?? "p1",
      stage: !r.started ? "countdown" : over ? "wait" : "play",
      startsAt: r.startsAtLocal,
      endsAt: r.startsAtLocal + r.start.durationMs,
      durationMs: r.start.durationMs,
      question: r.started ? r.question : null,
      answered: g?.answers.length ?? 0,
      lastRight: last?.right ?? null,
      // The kid's own count uses times the referee may not have believed, so it differs after a reload.
      lastPoints: null,
      score: row?.score ?? (g?.answers.length ? null : 0),
      unit: row?.unit ?? "points",
      pending: Boolean(r.hosted) && !row,
      streak: g?.streak ?? 0,
      right: g?.right ?? 0,
      target: r.start.target ?? 10,
      lives: id === "survival" ? (g?.lives ?? 0) : null,
      livesMax: r.start.lives ?? 3,
      pausedUntil: r.pausedUntil,
      rank,
      waitKey: !g
        ? r.hosted
          ? "tableSeat"
          : "watching"
        : id === "survival" && g.lives <= 0
          ? "outOfLives"
          : id === "race" && g.right >= (r.start.target ?? 10)
            ? "finished"
            : "roundOver",
      warmup: null,
    };
  }

  async function knock(): Promise<void> {
    const normal = normalizeRoomCode(code);
    if (!normal) {
      wrongLength = code.length < CODE_LENGTH;
      showWhy();
    }
    if (!normal || connecting) return;
    error = null;
    // Before the knock: a child already in an arena could miss a round waiting for the view. A second press takes the
    // place of the first, so one knock is sent.
    ({ PlayView: Play } = await loading(loadPlay, undefined, "ui.joinTitle"));
    if (gone || connecting) return;
    connecting = true;
    draw();
    try {
      const joined = await PlayerSession.join({
        connector: connector(),
        memory: ctx.memory,
        code: normal,
        locale: lang(),
        identity: ctx.me(),
        prepare: getReady,
        ...(roomKey ? { roomKey } : {}),
      });
      // The page moved on while this was connecting.
      if (gone) return joined.detach();
      session = joined;
      connecting = false;
      unsubscribe = joined.subscribe(onState);
      timer = setInterval(() => {
        view?.tick();
        tview?.tick();
        zoo?.tick();
      }, 200);
      onState(joined.current);
    } catch (e) {
      const reason = e instanceof ConnectError ? e.reason : "unreachable";
      // Home stops offering an arena that is no longer there.
      if (reason === "no-room" && ctx.memory.get("rejoinToken")?.startsWith(`${normal}.`))
        ctx.memory.remove("rejoinToken");
      if (gone) return;
      connecting = false;
      error = reason;
      draw();
    }
  }

  /** The host names the next game: fetched quietly, and waited for in the open once a start needs this child. */
  async function getReady(id: string, starting: number, course?: number): Promise<void> {
    if (starting) {
      wait = 1;
      await loading(() => gameCode(id), home, `game.${id}`);
      // Still in the lobby: the others may not be ready yet.
      wait = 2;
    } else {
      if (spare()) {
        gameCode(id).catch(() => {});
        // The picture each game draws first, asked for ahead but never waited for.
        const art =
          id === "tug"
            ? `sea/${tugTeams()}`
            : id === "zoo"
              ? "zoo/heads"
              : /^(nap|gulp|reef|juggle)$/.test(id) && `sea/toy/${id}-back`;
        if (art) new Image().src = `/${art}.webp`;
        if (id === "tug") new Image().src = "/sea/zoo/back.webp";
        // Zoo's track, once the teacher's setup names its length, and the child's own runner, which their seat and name
        // already settle.
        if (id === "zoo" && course) new Image().src = `/zoo/board-${course > 24 ? 56 : 24}.webp`;
        const me = ps?.id ? { id: ps.id, nickname: ps.nickname } : null;
        if (id === "zoo" && me)
          BOARDS.zoo().then(
            (m) => {
              new Image().src = `/zoo/${m.zooRunner(me)}.webp`;
            },
            () => {},
          );
      }
      if (!wait) return;
      // The start was called off, or has gone ahead without this page.
      wait = 0;
      stopLoading();
    }
    drawn = "";
    if (ps) onState(ps);
  }

  /** Home, with the way back to this seat: a wait that failed must not cost a child their place. */
  const home = () => ctx.go(homeScreen);

  function leave(): void {
    session?.leave();
    cleanup();
    ctx.go(homeScreen);
  }

  function cleanup(): void {
    seaGame?.stop();
    zoo?.stop();
    stopTimer();
    unsubscribe?.();
    unsubscribe = null;
  }

  function key(s: PlayerState): string {
    // The race reads the roster itself, and a redraw would take the focus from a child's answer box.
    const racing = s.phase === "playing" && s.round?.start.gameId === "zoo";
    return [
      s.phase,
      s.denied,
      s.endedReason,
      s.hostAway,
      // Only the screens that say so, or a child let in mid-round would redraw everyone's board.
      s.phase !== "playing" && s.running,
      racing || s.locked,
      racing || s.lobby.map((p) => p.id).join(","),
      s.results?.roundId,
      s.round?.start.gameId === "zoo"
        ? s.round.start.roundId
        : s.phase === "playing"
          ? s.round?.started
            ? "go"
            : "count"
          : "",
      s.phase === "results" ? s.results?.results.map((r) => `${r.id}${r.rank}`).join(",") : "",
    ].join("|");
  }

  function onState(s: PlayerState): void {
    if (s.denied === "link") {
      ctx.go((c) => joinScreen(c, { code, broken: true }));
      return;
    }
    if (
      s.phase === "ended" ||
      s.phase === "lobby" ||
      (s.round && s.round.start.roundId !== ps?.round?.start.roundId)
    ) {
      zoo?.stop();
      zoo = null;
      privateRace = null;
    }
    if (s.phase !== "playing" || s.round?.start.roundId !== ps?.round?.start.roundId) {
      seaGame?.stop();
      seaGame = null;
    }
    // A new screen in the same place starts at its top; a child scrolled down to the button before it.
    if (s.phase !== ps?.phase || s.round?.start.roundId !== ps?.round?.start.roundId)
      scrollTo(0, 0);
    // A start this child is not in has gone ahead, or a round is on: there is nothing left to wait for.
    if (s.running || (s.phase !== "lobby" && s.phase !== "results")) {
      if (wait === 1) stopLoading();
      wait = 0;
    }
    ps = s;
    if (s.round?.start.gameId === "zoo" && s.round.hosted?.view)
      privateRace = s.round.hosted.view as import("./zoo.ts").ZooView;
    if (s.round) lastGame = s.round.start.gameId;
    // Results sent again after a reload name their game, which this page never saw.
    lastGame = s.results?.gameId ?? lastGame;
    const k = `${lang()}|${key(s)}`;
    if (k !== drawn) {
      drawn = k;
      draw();
      announceChange(s);
    } else if (s.phase === "playing" && s.round) {
      zoo?.sync(s);
      seaGame?.sync(s);
      view?.sync(snapshot(s));
      pin?.sync(s.round.hosted?.view as never);
      syncBalance(s);
      if (tview) syncTable(s);
    }
  }

  function syncBalance(s: PlayerState): void {
    const v = s.round?.hosted?.view;
    if (v) {
      bal?.sync(v as never);
      pyramid?.sync(v as never);
      p4?.set(v as never);
    }
  }

  function syncTable(s: PlayerState): void {
    const r = s.round;
    const h = r?.hosted;
    if (!r || !h || !tview) return;
    const row = r.board.find((b) => b.id === s.id);
    const id = s.id ?? "p1";
    const endsAt = r.startsAtLocal + r.start.durationMs;
    tview.sync({
      view: h.view,
      // On a team the table's seat is the team, so the game compares its own seat with the team's id.
      me: h.team?.id ?? id,
      people: withTeams(
        Object.fromEntries(
          [...s.lobby, { id, nickname: s.nickname, avatar: s.identity.avatar }].map((p) => [
            p.id,
            { nickname: p.nickname, avatar: p.avatar },
          ]),
        ),
        r.start.teams,
      ),
      head: tableHead({
        name: h.team ? `${teamName(h.team.id)} · ${s.nickname}` : s.nickname,
        avatar: s.identity.avatar,
        seat: id,
        score: row?.score ?? null,
        unit: row?.unit ?? scoreUnit(r.start.gameId),
        endsAt,
      }),
      endsAt,
      wait: h.ack < h.seq,
      idle: "tableSeat",
    });
  }

  function announceChange(s: PlayerState): void {
    if (s.phase === "lobby") ctx.announce(ui("admitted"));
    else if (s.phase === "results") ctx.announce(ui("results"));
  }

  function endedText(s: PlayerState): string {
    if (s.denied) return ui(`denied.${s.denied}`);
    return ui(`ended.${s.endedReason ?? "host-gone"}`);
  }

  function draw(): void {
    const s = ps;
    // A wait for a phase that has passed has nothing left to show.
    if (shown !== s?.phase) stopLoading();
    shown = s?.phase;
    const kept =
      relang && s?.phase === "playing" ? ctx.root.querySelector<HTMLElement>("[data-play]") : null;
    relang = false;
    // A board still on its way draws into the node it was given, so only a mounted one is kept.
    const mounted = view || tview || bal || pyramid || p4 || pin;
    if (!kept || !mounted) {
      view = null;
      pin?.destroy();
      pin = null;
      bal = null;
      pyramid = null;
      p4 = null;
      tview = null;
    }
    if (!session || !s) {
      const tiles = Array.from(
        { length: CODE_LENGTH },
        (_, i) => `<span>${esc(code[i] ?? " ")}</span>`,
      ).join("");
      render(
        ctx.root,
        `<div class="narrow stack"><div class="row"><button class="btn back" type="button" data-act="home" aria-label="${esc(ui("back"))}">←</button><h1 class="h2">${esc(ui("joinTitle"))}</h1></div>
<label class="codefield"><span class="lbl">${esc(ui("codeLabel"))}</span><span class="codewrap"><span class="code" aria-hidden="true" data-tiles>${tiles}</span><input class="codein" data-code value="${esc(code)}" autocomplete="off" autocapitalize="characters" spellcheck="false" enterkeyhint="go" aria-label="${esc(ui("codeField"))}" data-fid="code"${code ? "" : " data-focus"}></span></label>
<p class="alert" data-why${why() ? "" : " hidden"}>${esc(why())}</p>${link?.broken ? `<p class="alert" role="alert">${esc(ui("linkBroken"))}</p>` : ""}
${fromLink ? `<p class="note ok">${esc(ui("linkFound"))}</p>` : `<p class="note">${esc(ui("qrHint"))}</p>`}
${error ? `<p class="alert" role="alert">${esc(ui(`err.${error}`))}</p>` : ""}${meCard(ctx)}
<button class="btn primary big" type="button" data-act="knock" data-fid="knock"${normalizeRoomCode(code) && !connecting ? "" : " disabled"}>${esc(connecting ? ui("loading") : ui("knock"))}</button></div>`,
      );
      const input = ctx.root.querySelector("[data-code]") as HTMLInputElement;
      input.onfocus = input.onkeyup = () => markCaret(input);
      // A press on a tile picks its letter, so the next one typed replaces it.
      input.onclick = (e) => {
        const i = Math.floor((e.offsetX / input.clientWidth) * CODE_LENGTH);
        input.setSelectionRange(Math.min(i, code.length), Math.min(i + 1, code.length));
        markCaret(input);
      };
      markCaret(input);
      return;
    }
    const banner =
      s.phase === "connecting"
        ? `<p class="alert" role="status">${esc(ui("reconnecting"))}</p>`
        : s.hostAway
          ? `<p class="alert" role="status">${esc(ui("hostAway"))}</p>`
          : "";
    const me = `<div class="who">${stickerHtml(s.identity.avatar, s.id ?? "p1")}<strong class="name">${esc(s.nickname)}</strong></div>`;
    switch (s.phase) {
      case "connecting":
      case "knocking":
      case "waiting":
        render(
          ctx.root,
          `<div class="narrow stack center">${banner}<div class="panel center wait"><div class="pop">${stickerHtml(s.identity.avatar, s.id ?? "p1")}</div><strong class="name">${esc(s.nickname)}</strong><h1 class="h2">${esc(s.phase === "connecting" ? ui("loading") : ui("waiting"))}</h1><p>${esc(ui(s.running ? "roundRunning" : "waitingSub"))}</p></div><button class="btn" type="button" data-act="leave">${esc(ui("leave"))}</button></div>`,
        );
        break;
      case "lobby": {
        // One left out of a start sits ready too, and is told about the round instead.
        const waiting = wait > 1 && !s.running;
        render(
          ctx.root,
          `<div class="narrow stack">${banner}<div class="panel center"><h1 class="h2">${esc(waiting ? word("Waiting for players", "Várunk a játékosokra") : ui("admitted"))}</h1>${waiting ? "" : `<p>${esc(ui(s.running ? "roundRunning" : "admittedSub"))}</p>`}${me}</div>${s.locked ? `<p class="note">${esc(ui("lockedNote"))}</p>` : ""}<section class="panel"><h2>${esc(ui("roster", { n: s.lobby.length }))}</h2><ul class="crowd">${s.lobby.map((p) => `<li class="${p.id === s.id ? "own" : ""}">${stickerHtml(p.avatar, p.id)}<span class="name">${esc(p.nickname)}${p.id === s.id ? ` <small>(${esc(ui("you"))})</small>` : ""}</span></li>`).join("")}</ul></section><button class="btn" type="button" data-act="leave">${esc(ui("leave"))}</button></div>`,
        );
        break;
      }
      case "playing": {
        render(ctx.root, `${banner}<div data-play></div>`);
        const at = ctx.root.querySelector("[data-play]") as HTMLElement;
        // These have nothing to draw before the start, so they share the other games' count-in.
        const early =
          !s.round?.started &&
          /^(balance|pyramid|product4|target|pinit)$/.test(s.round?.start.gameId ?? "");
        if (s.round?.start.gameId === "zoo") {
          mountZoo(at);
          break;
        }
        if (
          s.round?.start.gameId === "nap" ||
          s.round?.start.gameId === "gulp" ||
          s.round?.start.gameId === "reef" ||
          s.round?.start.gameId === "juggle"
        ) {
          mountSea(at, s.round.start.gameId);
          break;
        }
        // The boards below have no lock of their own, and the host drops a move sent while it is away without a word.
        at.inert = s.hostAway && !!s.round?.hosted;
        if (kept && mounted) {
          at.replaceWith(kept);
          kept.inert = at.inert;
          view?.sync(snapshot(s));
          if (tview) syncTable(s);
          (pin as { redraw?(): void } | null)?.redraw?.();
          syncBalance(s);
          break;
        }
        if (s.round?.hosted && s.round.started && isMaterial(s.round.start.gameId)) {
          const game = s.round.start.gameId;
          mount(
            at,
            () => loadScreen(game),
            (screen) => {
              tview = new TableView(at, game, screen, {
                send: (a) => session?.act(a),
                announce: ctx.announce,
              });
              if (ps) syncTable(ps);
            },
          );
          break;
        }
        if (!early && s.round?.start.gameId === "pinit") {
          // Pin It has its own screen, fetched the first time a kid plays it.
          mount(at, BOARDS.pinit, (m) => {
            const mounted = m.mountPin(at, {
              pin: (p) => session?.act({ kind: "pin", pin: p }),
              announce: ctx.announce,
            });
            pin = mounted as typeof pin;
            mounted.sync((ps?.round?.hosted?.view ?? null) as never);
          });
          break;
        }
        if (!early && s.round?.start.gameId === "pyramid") {
          mount(at, BOARDS.pyramid, (m) => {
            pyramid = m.pyramidBoard(at, (a) => session?.act(a));
            if (ps) syncBalance(ps);
          });
          break;
        }
        if (!early && s.round?.start.gameId === "product4") {
          const names = Object.fromEntries(s.lobby.map((p) => [p.id, p.nickname]));
          mount(at, BOARDS.product4, (m) => {
            p4 = new m.Board(at, { names, announce: ctx.announce, act: (a) => session?.act(a) });
            if (ps) syncBalance(ps);
          });
          break;
        }
        if (!early && s.round?.start.gameId === "balance") {
          mount(at, BOARDS.balance, (m) => {
            bal = new m.BalanceView(at, { act: (a) => session?.act(a), announce: ctx.announce });
            if (ps) syncBalance(ps);
          });
          break;
        }
        if (!early && s.round?.start.gameId === "target") {
          mount(at, BOARDS.target, (m) => {
            pyramid = new m.TargetView(at, (a) => session?.act(a));
            if (ps) syncBalance(ps);
          });
          break;
        }
        view = new Play(at, {
          answer: (v) => session?.answer(v),
          announce: ctx.announce,
        });
        if (s.round) view.sync(snapshot(s));
        break;
      }
      case "results":
        render(
          ctx.root,
          `${banner}${lastGame === "zoo" ? "<div data-zoo></div>" : ""}${resultsScreen(s)}`,
        );
        if (lastGame === "zoo" && privateRace)
          mountZoo(ctx.root.querySelector("[data-zoo]") as HTMLElement);
        break;
      case "ended":
        render(
          ctx.root,
          `<div class="narrow stack"><div class="panel center"><h1 class="h2" role="alert">${esc(endedText(s))}</h1></div><button class="btn primary big" type="button" data-act="${s.denied || s.endedReason === "left" ? "again" : "home"}" data-fid="end">${esc(s.denied ? ui("retry") : ui("home"))}</button>${s.denied ? `<button class="btn" type="button" data-act="home">${esc(ui("home"))}</button>` : ""}</div>`,
        );
        break;
    }
  }

  function resultsScreen(s: PlayerState): string {
    const res = s.results as RoundEndMsg;
    const mine = res.results.find((r) => r.id === s.id);
    const gameId = lastGame;
    const rows = res.results;
    const tied = mine ? rows.some((r) => r.id !== mine.id && r.rank === mine.rank) : false;
    return `<div class="narrow stack"><h1>${esc(ui("results"))}</h1>${winnerHtml(rows)}${
      mine
        ? resultsHtml({
            name: mine.nickname,
            avatar: mine.avatar,
            seat: seatFill(mine.id),
            score: mine.score,
            unit: mine.unit,
            right: mine.right,
            wrong: mine.wrong,
            ...(isMaterial(gameId) || gameId === "zoo"
              ? {}
              : { bestStreak: mine.bestStreak, fastestRightMs: mine.fastestRightMs }),
            rank: { rank: mine.rank, tied, total: rows.length },
          })
        : ""
    }<section class="panel"><h2>${esc(ui("liveBoard"))}</h2>${boardHtml(rows, { ownId: s.id, showAll })}${rows.length > 8 ? `<button class="btn" type="button" data-act="showall" data-fid="showall">${esc(ui(showAll ? "hideAll" : "showAll"))}</button>` : ""}</section><section class="stack"><h2>${esc(ui("awards"))}</h2>${awardsHtml(res.awards, rows)}</section>${slotHtml("table", { gameId, rows: [] })}<p class="note">${esc(ui(s.running ? "roundRunning" : "waitHost"))}</p><button class="btn" type="button" data-act="leave">${esc(ui("leave"))}</button></div>`;
  }

  if (back) void knock();

  return {
    busy: () => ps?.phase === "playing" || !!ps?.resuming,
    get keepsIdentity() {
      return session !== null;
    },
    render() {
      drawn = "";
      relang = true;
      if (ps) onState(ps);
      else draw();
    },
    act(name, el) {
      if (view?.act(name, el) || tview?.act(name, el) || bal?.act(name, el.dataset.key)) return;
      if (name === "knock") void knock();
      else if (name === "home") {
        cleanup();
        ctx.go(homeScreen);
      } else if (name === "leave") leave();
      else if (name === "again") {
        cleanup();
        ctx.go((c) => joinScreen(c, { code, roomKey }));
      } else if (name === "reroll") rerollInto(ctx, ctx.root);
      else if (name === "showall") {
        showAll = !showAll;
        draw();
      }
    },
    input(ev) {
      const el = ev.target as HTMLInputElement;
      if (!el.matches("[data-code]")) return;
      const clean = (text: string) => text.toUpperCase().replace(/[^A-Z0-9]/g, "");
      const raw = el.value;
      const caret = el.selectionStart ?? raw.length;
      let at = clean(raw.slice(0, caret)).length;
      let next = clean(raw);
      wrongLength = false;
      // No maxlength on the input: it would cut a pasted code's last letter to keep its space or dash.
      if (next.length > CODE_LENGTH) {
        const added = clean(raw.slice(Math.max(0, caret - (raw.length - code.length)), caret));
        wrongLength = added.length > 1 && added.length !== CODE_LENGTH;
        if (added.length >= CODE_LENGTH) next = added;
        else if (code.length === CODE_LENGTH) {
          next = code;
          at -= added.length;
        }
        next = next.slice(0, CODE_LENGTH);
      }
      // Writing the value moves the caret to the end, so it is put back where the child was.
      if (raw !== next) {
        el.value = next;
        el.setSelectionRange(at, at);
      }
      if (next !== code && link && next !== link.code) roomKey = undefined;
      // A knock still waiting for the round view was for the code as it was.
      if (next !== code) stopLoading();
      code = next;
      ctx.root.querySelectorAll<HTMLElement>("[data-tiles] span").forEach((t, i) => {
        t.textContent = code[i] ?? " ";
      });
      markCaret(el);
      showWhy();
      const button = ctx.root.querySelector<HTMLButtonElement>("[data-act=knock]");
      if (button) button.disabled = !normalizeRoomCode(code);
    },
    keydown(ev) {
      if (view) view.key(ev);
      // Keys are heard on the whole page, so a locked board does not stop them.
      else if (ps?.hostAway) return;
      else if (tview) tview.keydown(ev);
      else if (bal) bal.key(ev);
      else if (ev.key === "Enter" && (ev.target as HTMLElement).matches?.("[data-code]"))
        void knock();
    },
    destroy() {
      gone = true;
      cleanup();
      session?.detach();
    },
  };
}
