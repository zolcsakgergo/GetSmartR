import { defaultCatalog, type LegacyGameId, type RoomMode, warmupPool } from "@getsmartr/core";
import {
  admittedPlayers,
  COUNTDOWN_MS,
  currentAwards,
  HostSession,
  type HostState,
  MAX_PLAYERS,
  type RoundConfig,
} from "@getsmartr/rooms";
import { connector } from "./connector.ts";
import { esc, render, stickerHtml } from "./dom.ts";
import { homeScreen } from "./home.ts";
import { gameName, modeName, skillName, ui } from "./i18n.ts";
import { qrSvg } from "./qr.ts";
import { awardsHtml, boardHtml } from "./results.ts";
import type { Ctx, Screen } from "./screen.ts";
import { slotHtml } from "./slots.ts";
import { formatClock } from "./view.ts";

const GAMES: (LegacyGameId | "pinit")[] = ["sprint", "race", "survival", "pinit"];
const MAX_SKILLS = 8;
const CONFIG: Record<
  LegacyGameId | "pinit",
  Pick<RoundConfig, "durationMs" | "target" | "lives">
> = {
  sprint: { durationMs: 60_000 },
  race: { durationMs: 180_000, target: 10 },
  survival: { durationMs: 300_000, lives: 3 },
  pinit: { durationMs: 300_000 },
};

/** The teacher's screen: opens a room, admits kids, sets each round up and shows the live board on the big screen. */
export function hostScreen(ctx: Ctx): Screen {
  let host: HostSession | null = null;
  let hs: HostState | null = null;
  let failed = false;
  let game: LegacyGameId | "pinit" = "sprint";
  let mode: RoomMode | null = null;
  let skills = new Set(warmupPool(defaultCatalog));
  let level = "";
  let skillsOpen = false;
  let showAll = false;
  let drawn = "";
  let copied = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let unsubscribe: (() => void) | null = null;
  let stopped = false;

  async function open(): Promise<void> {
    failed = false;
    draw();
    try {
      host =
        (await HostSession.resume({ connector: connector(), memory: ctx.memory })) ??
        (await HostSession.create({ connector: connector(), memory: ctx.memory }));
      if (stopped) {
        host.detach();
        return;
      }
      unsubscribe = host.subscribe(onState);
      timer = setInterval(secondTick, 250);
      onState(host.current);
    } catch {
      failed = true;
      draw();
    }
  }

  const lastSecond = { at: 0 };
  function secondTick(): void {
    if (!hs) return;
    const now = Date.now();
    const clock = ctx.root.querySelector<HTMLElement>("[data-bind=clock]");
    if (clock && hs.round) {
      clock.textContent = formatClock(hs.round.startAt + hs.round.config.durationMs - now);
    }
    const count = ctx.root.querySelector<HTMLElement>("[data-bind=count]");
    if (count && hs.round)
      count.textContent = String(Math.max(1, Math.ceil((hs.round.startAt - now) / 1000)));
    if (hs.phase === "round" && now - lastSecond.at >= 1000) {
      lastSecond.at = now;
      const region = ctx.root.querySelector<HTMLElement>("[data-live]");
      if (region) render(region, liveBoard(hs));
    }
  }

  function key(s: HostState): string {
    const players = Object.values(s.players);
    return [
      s.phase,
      s.locked,
      players.map((p) => `${p.id}${p.admitted ? "+" : "-"}${p.slot === null ? "x" : ""}`).join(","),
      s.lastResults?.roundId,
      s.round?.roundId,
    ].join("|");
  }

  function onState(s: HostState): void {
    hs = s;
    const k = key(s);
    if (k !== drawn) draw();
  }

  function pending(s: HostState) {
    return Object.values(s.players).filter((p) => !p.admitted && p.slot !== null);
  }

  /** Why Start is not available yet, as a UI string key, or null when it is. */
  function blocker(s: HostState): string | null {
    if (mode === null) return "startNeedsMode";
    if (skills.size === 0) return "startNeedsSkill";
    if (admittedPlayers(s).filter((p) => p.slot !== null).length === 0) return "startNeedsPlayers";
    return null;
  }

  function start(): void {
    if (!host || !hs || blocker(hs) || mode === null) return;
    const ids = [...skills];
    const config: RoundConfig = {
      gameId: game,
      skills: ids,
      mode,
      ...CONFIG[game],
      ...(mode === "same-questions" && level !== ""
        ? {
            levels: Object.fromEntries(
              ids.map((id) => [
                id,
                Math.min(Number(level), (defaultCatalog.byId.get(id)?.levels.length ?? 1) - 1),
              ]),
            ),
          }
        : {}),
    };
    // Each round asks again how its questions work.
    mode = null;
    host.startRound(config);
  }

  function lobbyHtml(s: HostState): string {
    const admitted = admittedPlayers(s);
    const waiting = pending(s);
    const full = admitted.length >= MAX_PLAYERS;
    const code = (host?.code ?? "").split("");
    const link = host ? host.joinLink(location.origin) : "";
    const why = blocker(s);
    const seg = (id: string, label: string, on: boolean, act: string, value: string) =>
      `<button class="btn" type="button" aria-pressed="${on}" data-act="${act}" data-v="${value}" data-fid="${id}">${esc(label)}</button>`;
    const modes: RoomMode[] = ["own-level", "same-questions"];
    const skillList = defaultCatalog.skills
      .map(
        (sk) =>
          `<label class="check"><input type="checkbox" data-skill="${esc(sk.id)}" data-fid="sk-${esc(sk.id)}"${skills.has(sk.id) ? " checked" : ""}${!skills.has(sk.id) && skills.size >= MAX_SKILLS ? " disabled" : ""}><span>${esc(skillName(sk.id))}</span></label>`,
      )
      .join("");
    const topLevel = Math.max(
      1,
      ...[...skills].map((id) => defaultCatalog.byId.get(id)?.levels.length ?? 1),
    );
    return `<div class="arena">
<div class="col"><section class="panel join-card"><h2>${esc(ui("joinWith"))}</h2><div class="codeqr"><div><div class="bigcode" role="img" aria-label="${esc(ui("codeField"))}: ${esc(code.join(" "))}">${code.map((c) => `<span aria-hidden="true"><b>${esc(c)}</b></span>`).join("")}</div><p>${esc(ui("scanOr"))}</p><button class="btn" type="button" data-act="copy" data-fid="copy">${esc(copied ? ui("linkCopied") : ui("copyLink"))}</button></div><div class="qrbox">${qrSvg(link, ui("qrLabel"))}</div></div></section>
<section class="panel crowdcard"><h2>${esc(ui("inside", { n: admitted.length, max: MAX_PLAYERS }))}</h2>${admitted.length === 0 ? `<p class="note">${esc(ui("emptyArena"))}</p>` : `<ul class="crowd">${admitted.map((p) => `<li${p.slot === null ? ' class="away"' : ""}>${stickerHtml(p.avatar, p.id)}<span class="name">${esc(p.nickname)}${p.slot === null ? ` <small>(${esc(ui("away"))})</small>` : ""}</span></li>`).join("")}</ul>`}${full ? `<p class="note">${esc(ui("fullNote"))}</p>` : ""}</section>
<section class="panel setup"><div class="field"><span class="lbl" id="l-game">${esc(ui("game"))}</span><div class="segs" role="group" aria-labelledby="l-game">${GAMES.map((g) => seg(`game-${g}`, gameName(g), game === g, "game", g)).join("")}</div></div>
<div class="field"><span class="lbl" id="l-mode">${esc(ui("questions"))}</span><div class="segs" role="group" aria-labelledby="l-mode">${modes.map((m) => seg(`mode-${m}`, modeName(m), mode === m, "mode", m)).join("")}</div></div>
${mode === "same-questions" ? `<div class="field"><label class="lbl" for="level">${esc(ui("level"))}</label><select id="level" data-level data-fid="level"><option value=""${level === "" ? " selected" : ""}>${esc(ui("levelMedian"))}</option>${Array.from({ length: topLevel }, (_, i) => `<option value="${i}"${level === String(i) ? " selected" : ""}>${esc(ui("levelN", { n: i + 1 }))}</option>`).join("")}</select></div>` : ""}
<details class="skills" data-skills${skillsOpen ? " open" : ""}><summary data-fid="skills-sum">${esc(ui("maths"))} · ${skills.size}</summary><div class="checks">${skillList}</div></details></section></div>
<div class="col"><section class="panel knockcard"><h2>${esc(ui("knocking", { n: waiting.length }))}</h2>${waiting.length === 0 ? `<p class="note">${esc(ui("noKnocks"))}</p>` : `<ul class="knocks">${waiting.map((p) => `<li>${stickerHtml(p.avatar, p.id)}<span class="name">${esc(p.nickname)}</span><button class="btn yes" type="button" data-act="admit" data-id="${esc(p.id)}" data-fid="in-${esc(p.id)}" aria-label="${esc(ui("letInName", { name: p.nickname }))}"${full ? " disabled" : ""}>${esc(ui("letIn"))}</button><button class="btn" type="button" data-act="decline" data-id="${esc(p.id)}" data-fid="out-${esc(p.id)}" aria-label="${esc(ui("sendAwayName", { name: p.nickname }))}">${esc(ui("sendAway"))}</button></li>`).join("")}</ul>`}<button class="btn yes wide" type="button" data-act="admitAll" data-fid="all"${waiting.length === 0 || full ? " disabled" : ""}>${esc(ui("letAll"))}</button><button class="btn wide" type="button" data-act="lock" aria-pressed="${s.locked}" data-fid="lock">${esc(s.locked ? ui("unlock") : ui("lock"))}</button>${s.locked ? `<p class="note">${esc(ui("lockedNote"))}</p>` : ""}</section>
<div class="startbox"><button class="btn primary big wide" type="button" data-act="start" data-fid="start" aria-describedby="why"${why ? " disabled" : ""}>${esc(ui("start"))}</button><p class="hint" id="why">${esc(why ? ui(why) : "")}</p><button class="btn" type="button" data-act="close" data-fid="close">${esc(ui("endArena"))}</button></div></div></div>`;
  }

  function liveBoard(s: HostState): string {
    const rows = host?.board ?? [];
    const awards = currentAwards(s);
    const id = s.round?.config.gameId ?? game;
    return `<div class="bgrid"><div class="col"><h2 class="sr">${esc(ui("awards"))}</h2>${awardsHtml(awards, rows, "noAwardsYet")}${slotHtml("teams", { gameId: id, rows })}</div><section class="panel"><h2>${esc(ui("liveBoard"))}</h2>${boardHtml(rows, { ownId: null, gameId: id })}${slotHtml("table", { gameId: id, rows })}</section></div>`;
  }

  function roundHeader(s: HostState, title: string, clock: boolean): string {
    return `<div class="row between"><h1 class="h2">${esc(title)}</h1><div class="row"><span class="chip">${esc(host?.code ?? "")}</span>${clock && s.round ? `<span class="chip sun big" role="timer" aria-label="${esc(ui("timeLeft"))}"><span data-bind="clock">${formatClock(s.round.startAt + s.round.config.durationMs - Date.now())}</span></span>` : ""}</div></div>`;
  }

  function draw(): void {
    const s = hs;
    if (s) drawn = key(s);
    let body: string;
    if (failed) {
      body = `<div class="narrow stack"><p class="alert" role="alert">${esc(ui("hostFailed"))}</p><button class="btn primary big" type="button" data-act="retry" data-fid="retry">${esc(ui("retry"))}</button><button class="btn" type="button" data-act="home">${esc(ui("home"))}</button></div>`;
    } else if (!s) {
      body = `<div class="narrow stack center"><p class="lead" role="status">${esc(ui("loading"))}</p></div>`;
    } else if (s.phase === "lobby") {
      body = lobbyHtml(s);
    } else if (s.phase === "countdown" && s.round) {
      body = `<div class="narrow stack center"><div class="panel center"><h1 class="h2">${esc(gameName(s.round.config.gameId))} · ${esc(modeName(s.round.config.mode))}</h1><p class="count" data-bind="count" aria-hidden="true">${Math.max(1, Math.ceil(COUNTDOWN_MS / 1000))}</p><p class="sr" role="status">${esc(ui("getReady"))}</p></div></div>`;
    } else if (s.phase === "round" && s.round) {
      body = `${roundHeader(s, ui("roundTitle", { n: s.round.roundId, game: gameName(s.round.config.gameId) }), true)}<div data-live>${liveBoard(s)}</div>`;
      lastSecond.at = Date.now();
    } else if (s.phase === "results" && s.lastResults) {
      const res = s.lastResults;
      const id = s.lastGameId ?? "";
      const title = s.lastGameId
        ? ui("roundTitle", { n: res.roundId, game: gameName(s.lastGameId) })
        : ui("roundNumber", { n: res.roundId });
      body = `<div class="row between"><h1 class="h2">${esc(ui("results"))} · ${esc(title)}</h1></div><div class="bgrid"><div class="col"><h2>${esc(ui("awards"))}</h2>${awardsHtml(res.awards, res.results)}${slotHtml("teams", { gameId: id, rows: [] })}</div><section class="panel"><h2>${esc(ui("liveBoard"))}</h2>${boardHtml(res.results, { ownId: null, gameId: id, showAll })}${res.results.length > 8 ? `<button class="btn" type="button" data-act="showall" data-fid="showall">${esc(ui(showAll ? "hideAll" : "showAll"))}</button>` : ""}${slotHtml("table", { gameId: id, rows: [] })}</section></div><div class="row"><button class="btn primary big" type="button" data-act="again" data-fid="again">${esc(ui("nextRound"))}</button><button class="btn" type="button" data-act="close" data-fid="close">${esc(ui("endArena"))}</button></div>`;
    } else {
      body = `<div class="narrow stack"><div class="panel center"><h1 class="h2" role="alert">${esc(ui("ended.host-ended"))}</h1></div><button class="btn primary big" type="button" data-act="home" data-fid="home">${esc(ui("home"))}</button></div>`;
    }
    render(
      ctx.root,
      `<div class="host-view${s && s.phase !== "lobby" ? " live" : ""}">${body}</div>`,
    );
  }

  void open();
  return {
    keepsIdentity: true,
    render() {
      drawn = "";
      draw();
    },
    act(name, el) {
      const id = el.dataset.id as string;
      if (name === "game") {
        game = el.dataset.v as LegacyGameId | "pinit";
        draw();
      } else if (name === "mode") {
        mode = el.dataset.v as RoomMode;
        draw();
      } else if (name === "admit") host?.admit(id);
      else if (name === "decline") host?.decline(id);
      else if (name === "admitAll") host?.admitAll();
      else if (name === "lock") host?.setLocked(!hs?.locked);
      else if (name === "start") {
        start();
      } else if (name === "again") {
        mode = null;
        host?.backToLobby();
      } else if (name === "showall") {
        showAll = !showAll;
        draw();
      } else if (name === "copy") {
        const link = host?.joinLink(location.origin) ?? "";
        void navigator.clipboard?.writeText(link).then(
          () => {
            copied = true;
            ctx.announce(ui("linkCopied"));
            draw();
          },
          () => ctx.announce(ui("copyFail")),
        );
      } else if (name === "close") {
        stopped = true;
        void (host?.endRoom() ?? Promise.resolve()).then(() => {
          ctx.memory.remove("hostSnapshot");
          ctx.go(homeScreen);
        });
      } else if (name === "retry") void open();
      else if (name === "home") ctx.go(homeScreen);
    },
    input(ev) {
      const el = ev.target as HTMLInputElement;
      if (el.dataset.skill) {
        if (el.checked) skills.add(el.dataset.skill);
        else skills.delete(el.dataset.skill);
        skills = new Set(skills);
        skillsOpen = true;
        draw();
      } else if (el.matches("[data-level]")) {
        level = el.value;
        draw();
      }
    },
    destroy() {
      stopped = true;
      if (timer) clearInterval(timer);
      unsubscribe?.();
      host?.detach();
    },
  };
}
