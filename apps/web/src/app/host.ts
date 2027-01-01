import { defaultCatalog, type RoomMode, warmupPool } from "@getsmartr/core";
import {
  admittedPlayers,
  COUNTDOWN_MS,
  currentAwards,
  HostSession,
  type HostState,
  loadGame,
  MAX_PLAYERS,
  type RoundConfig,
  TABLE_SIZES,
  ZOO_COURSE,
  ZOO_LONG_COURSE,
  zooStarGoal,
} from "@getsmartr/rooms";
import { CONFIG, MAX_SKILLS, MINUTES, TURN_SECONDS } from "./arena-rules.ts";
import { connector } from "./connector.ts";
import { BOARDS, esc, render, stickerHtml } from "./dom.ts";
import { homeScreen } from "./home.ts";
import { addStrings, gameName, lang, modeName, skillName, ui, word } from "./i18n.ts";
import { loading, spare } from "./loading.ts";
import {
  afterSwipe,
  catalog,
  followDeck,
  type HostGame as GameKey,
  gameArt,
  kindClass,
  picker,
  pickerKey,
  pickerStep,
  position,
} from "./picker.ts";
import { qrSvg } from "./qr.ts";
import { awardsHtml, boardHtml } from "./results.ts";
import type { Ctx, Screen } from "./screen.ts";
import { slotHtml } from "./slots.ts";
import { type GameUi, isMaterial, loadScreen, type MaterialGame } from "./table.ts";
import { teamName, winnerHtml } from "./teams.ts";
import { formatClock } from "./view.ts";
import { cupNext, cupPlaces, cupRounds } from "./zoo-cup.ts";

const COLOURS = ["red", "orange", "gold", "green", "blue", "silver"];
/** Only these games hand out awards; the others' results have none to show. */
const givesAwards = (id: string): boolean => /^(sprint|race|survival)$/.test(id);
/** Tug of War rounds are short, so the host's choices add three minutes to the arena's. */
const MINUTE_CHOICES = [3, ...MINUTES];

/** What the host sets before a game it runs for the kids (tables, question source, game options). */
interface HostedSetup {
  source: "generated" | "printed";
  pack: string;
  tableSize: number;
  play: "tables" | "teams";
  teams: number;
  seating: "random" | "level";
  minutes: number;
  /** Tug of War keeps its own length, so picking it leaves the other games' length as the host set it. */
  tugMinutes: number;
  turn: number;
  deck: number;
  powers: boolean;
  colour: string;
  mission: string;
  hostCheck: boolean;
}

/** The games a host can seat teams at, and how many teams each takes. */
const TEAM_GAMES: Partial<Record<GameKey, number>> = {
  conquest: 5,
  tricks: 4,
  detectives: 5,
  tug: 2,
};
/** Tug of War is only ever played as two teams, and nobody waits for a turn in it. */
const TEAMS_ONLY: GameKey = "tug";
const canTeam = (id: GameKey): boolean => id in TEAM_GAMES;
const maxTeams = (id: GameKey): number => TEAM_GAMES[id] ?? 2;

// Only the teacher's page says these, so they stay off the first load.
addStrings(
  {
    startNeedsTwo: "This game needs two players at a table. Let in more players to start.",
    startNeedsTeams: "Let in more players, or choose fewer teams.",
    p4Even: "Product Four needs an even number of kids.",
    p4Negatives: "Include negative factors (grades 6–8)",
    startNeedsMode: "Choose how questions work to start.",
    finishPicking: "Confirm or cancel your game choice first.",
    tooManySkills: "Select at most eight maths skills.",
    startNeedsPlayers: "Let at least one player in to start.",
    setHostCheck: "I check each mission before it counts",
    setSource: "Question source",
    missionAt: "Mission {n}",
    copyFail: "The link could not be copied. The class can scan the QR code instead.",
    noAwardsYet: "Awards appear as players answer.",
    noKnocks: "Nobody is knocking.",
    sendAwayName: "Send {name} away",
    letInName: "Let {name} in",
    away: "away",
    emptyArena: "Nobody is in yet.",
    fullNote: "Full: 40 players are in.",
  },
  {
    startNeedsTwo: "Ehhez a játékhoz két játékos kell egy asztalhoz. Engedj be még játékosokat.",
    startNeedsTeams: "Engedj be még játékosokat, vagy válassz kevesebb csapatot.",
    p4Even: "A Négyes szorzathoz páros számú gyerek kell.",
    p4Negatives: "Negatív tényezőkkel (6–8. osztály)",
    startNeedsMode: "A kezdéshez válaszd ki, hogyan jönnek a kérdések.",
    finishPicking: "Előbb válassz játékot, vagy lépj vissza.",
    tooManySkills: "Legfeljebb nyolc matematikai készséget válassz.",
    startNeedsPlayers: "A kezdéshez engedj be legalább egy játékost.",
    setHostCheck: "Minden küldetést én ellenőrzök, mielőtt számít",
    setSource: "Kérdések forrása",
    missionAt: "{n}. küldetés",
    copyFail: "Nem sikerült a linket másolni. Az osztály beolvashatja a QR-kódot.",
    noAwardsYet: "A díjak a válaszok nyomán jelennek meg.",
    noKnocks: "Senki nem kopogtat.",
    sendAwayName: "{name} elküldése",
    letInName: "{name} beengedése",
    away: "nincs a vonalban",
    emptyArena: "Még senki sincs bent.",
    fullNote: "Tele: 40 játékos van bent.",
  },
);

type SeaSeat = { id: string; name: string; state: unknown };
type SeaClass = {
  update(seats: SeaSeat[], startAt: number, endsAt: number): void;
  remove(): void;
};
type SeaOpen = (shut: () => void) => SeaClass;
const isSea = (id: string | undefined): id is keyof typeof SEA_CLASSES => !!id && id in SEA_CLASSES;
/** Each drawn game's class screen, fetched ahead of its round when it can be, and what it reads of the tables. */
const SEA_CLASSES: Record<
  "balance" | "nap" | "gulp" | "reef" | "juggle" | "tug",
  () => Promise<SeaOpen>
> = {
  balance: async () => (await BOARDS.balance()).balanceClass,
  tug: async () => (await BOARDS.tug()).tugClass,
  nap: async () => {
    const m = await BOARDS.nap();
    return (shut) => {
      const view = m.napClass(shut);
      return {
        remove: view.remove,
        update(seats, startAt, endsAt) {
          const tables = seats.map(({ id, name, state }) => ({
            id,
            name,
            ...(state as { ph: "nap"; out: boolean; carry: number; score: number }),
          }));
          view.update({
            ph: tables[0]?.ph ?? "nap",
            fish: tables.map(({ id, name, out, carry }) => ({ id, name, out, carry })),
            total: tables.reduce((n, t) => n + t.score, 0),
            startAt,
            endsAt,
          });
        },
      };
    };
  },
  gulp: async () => (await BOARDS.gulp()).gulpClass,
  juggle: async () => {
    const m = await BOARDS.juggle();
    return (shut) => {
      const view = m.juggleClass(shut);
      return {
        remove: view.remove,
        update(seats, startAt, endsAt) {
          view.update({
            kids: seats.map(({ id, name, state }) => {
              const { balls, score, throws } = state as {
                balls: unknown[];
                score: number;
                throws: number;
              };
              return { id, name, balls: balls.length, score, throws };
            }),
            startAt,
            endsAt,
          });
        },
      };
    };
  },
  reef: async () => {
    const m = await BOARDS.reef();
    return (shut) => {
      const view = m.reefClass(shut);
      return {
        remove: view.remove,
        update(seats, startAt, endsAt) {
          view.update({
            patches: seats.map(({ name, state }) => ({
              name,
              ...(state as { cells: number[]; score: number }),
            })),
            startAt,
            endsAt,
          });
        },
      };
    };
  },
};

/** Ends the arena this tab hosts, telling everyone in it. Rejects when the arena cannot be reached. */
export async function closeArena(ctx: Ctx): Promise<void> {
  const host = await HostSession.resume({ connector: connector(), memory: ctx.memory });
  await host?.endRoom();
}

/**
 * The teacher's screen: opens a room, admits kids, sets each round up and shows the live board on the big screen.
 * `back` is the code Home offered to return to: only that arena is taken back, never a new one opened.
 */
export function hostScreen(ctx: Ctx, back?: string): Screen {
  let host: HostSession | null = null;
  let hs: HostState | null = null;
  let failed = false;
  let expired = false;
  let game: GameKey = "sprint";
  let draft: GameKey | null = null;
  let starting = false;
  let startFailed = false;
  /** The start that waits for the kids' pages: its round, and when it was asked for. */
  let held: { config: RoundConfig; since: number } | undefined;
  /** Set while a start is on its way: true once the teacher goes on without the rest, which it reads when sent. */
  let rest: boolean | null = null;
  /** How many of the kids here are ready for it, as last said. */
  let counted = "";
  function browse(id: GameKey, swiped = false) {
    draft = id;
    if (!swiped) draw();
    ctx.announce(`${gameName(id)}, ${position("host", id)}`);
  }
  function closePicker(): void {
    draft = null;
    draw();
    ctx.root.querySelector<HTMLElement>("[data-act=changeGame]")?.focus();
    ctx.announce(gameName(game));
  }
  const setup: HostedSetup = {
    source: "generated",
    pack: "",
    tableSize: 5,
    play: "tables",
    teams: 2,
    seating: "random",
    minutes: 10,
    tugMinutes: 3,
    turn: 60,
    deck: 36,
    powers: true,
    colour: "red",
    mission: "",
    hostCheck: false,
  };
  /** Printed packs of the game picked, known once its code has loaded. */
  let packs: readonly string[] = [];
  /** The grade Balance Scales draws its numbers for. */
  let grade = 3;
  /** Whether Product Four uses the factors -9 to 9, for grades 6 to 8. */
  let negatives = false;
  /** Games whose board drawing has been asked for, so a redraw does not ask again. */
  const asked = new Set<string>();
  const screens = new Map<string, GameUi>();
  /** Only the class screen's cross uncovers the board's trail, so the code that draws it is in by then. */
  let zooMap: typeof import("./zooclass.ts").zooMap | undefined;
  /** The next zoo race: 5 minutes and 56 paces, 3 minutes and 24, or a knockout of 5-minute rounds. */
  let zooRace: "5" | "3" | "cup" = "5";
  let classView: ReturnType<typeof import("./zooclass.ts").classScreen> | undefined;
  let classLoad: Promise<typeof import("./zooclass.ts")> | undefined;
  /** How long the shark sleeps in the next Shark Nap round. */
  let shark: "short" | "medium" | "long" = "medium";
  /** How fast the fish swim in the next Big Gulp round. */
  let swim: "slow" | "medium" | "fast" = "medium";
  /** Corals in small groups or all mixed, in the next Reef Builder round. */
  let corals: "calm" | "wild" = "calm";
  /** How fast the balls sink in the next Octo Juggle round. */
  let sink: "slow" | "medium" | "fast" = "medium";
  let seaView: SeaClass | undefined;
  let seaLoad: Promise<SeaOpen> | undefined;
  let seaRoundId = 0;
  /** The race the host left the full page of, which stays on the board until asked back. */
  let classShut: number | undefined;
  /** The knockout round just finished: how it was run and who goes through. */
  function cupEnd(s: HostState | null) {
    const config = s?.lastConfig;
    if (s?.phase !== "results" || s.lastGameId !== "zoo" || !config?.cup || !s.lastResults) return;
    const { results: rows, roundId } = s.lastResults;
    return { ...cupNext(config, rows), config, cup: config.cup, rows, roundId };
  }
  let deadline: [string, number] | undefined;
  /**
   * When the next knockout round starts by itself. Kept in the tab, so a reload does not count afresh, and here too,
   * for the tab may refuse to keep it.
   */
  function nextAt(round: number): number {
    const key = `${host?.code}${round}`;
    if (deadline?.[0] !== key) {
      const kept = ctx.memory.get("cupNext");
      deadline = kept?.[0] === key ? kept : [key, Date.now() + 20_000];
      ctx.memory.set("cupNext", deadline);
    }
    return deadline[1];
  }
  /**
   * What the teacher reads between two knockout rounds, and at the end of the last. The seconds are left for the tick
   * to write, so the markup stays the same and no button is replaced under the teacher's finger.
   */
  function cupPanel(s: HostState): string {
    const end = cupEnd(s);
    if (!end) return "";
    const { through } = end;
    const winner = !end.next;
    const eligible = end.rows.filter((r) => end.cup.in.includes(r.id));
    const names = eligible.slice(0, through.length);
    const name = winner && names[0]?.nickname;
    const tied = eligible[through.length - 1]?.score === 0 && eligible[through.length]?.score === 0;
    const button = (act: string, label: string, kind = "") =>
      `<button class="btn${kind}" type="button" data-act="${act}" data-fid="${act}">${label}</button>`;
    const draw = tied
      ? `<p>${word("A draw decided the tied places at the start.", "A rajtnál holtversenyben állók helyéről sorsolás döntött.")}</p>`
      : "";
    const body = winner
      ? `<h2>${esc(name ? word(`${name} wins the cup`, `${name} nyerte a kupát`) : word("The cup ended with no winner", "A kupa győztes nélkül ért véget"))}</h2>${draw}`
      : `<h2>${word(`${through.length} go through`, `${through.length} versenyző jutott tovább`)}</h2><ul class="cup-names">${names.map((r) => `<li>${esc(r.nickname)}</li>`).join("")}</ul>${draw}${held ? heldHtml(s) : `<p>${end.next?.settings?.places === 1 ? word("Next: Final in", "Következik a döntő:") : word("Next round in", "Következő kör:")} <b data-bind="next"></b> ${word("s", "mp")}</p><p>${word("Everyone else keeps racing for their own class place.", "A többiek a saját osztálybeli helyezésükért futnak tovább.")}</p>${button("cupnext", word("Start now", "Indulhat most"), " primary")} ${button("again", word("Stop the knockout", "Kupa leállítása"))}`}`;
    const knocks = pending(s).length ? ` ${button("admitAll", ui("letAll"), " yes")}` : "";
    return `<section class="panel center cup">${body}${knocks}</section>`;
  }
  /** Starts the next knockout round with those who went through. */
  function nextRound(): void {
    const next = cupEnd(hs)?.next;
    if (!next || starting || !host) return;
    starting = true;
    hold(next);
  }
  /** The zoo round on the class screen: the one being raced, or a knockout round just finished, with no start. */
  const classRound = (s: HostState | null) => {
    const live =
      (s?.phase === "countdown" || s?.phase === "round") && s.round?.config.gameId === "zoo"
        ? s.round
        : undefined;
    const end = live ? undefined : cupEnd(s);
    const shown = live ?? (end && { config: end.config, roundId: end.roundId, startAt: 0 });
    return shown?.roundId !== classShut ? shown : undefined;
  };
  /** The round the class screen is showing, which its cross leaves. */
  let classShown = 0;
  /** The sea game round the class screen shows, unless the host has left the full page of it. */
  const seaRound = (s: HostState | null) => {
    const id = s?.round?.config.gameId;
    return (s?.phase === "countdown" || s?.phase === "round") &&
      isSea(id) &&
      s.round &&
      s.round.roundId !== classShut
      ? { id, round: s.round }
      : undefined;
  };
  function syncSea(): void {
    const now = stopped || host?.replaced ? undefined : seaRound(hs);
    if (!now || now.round.roundId !== seaRoundId) {
      seaView?.remove();
      seaView = undefined;
      seaLoad = undefined;
      seaRoundId = now?.round.roundId ?? 0;
      if (!now) return;
    }
    seaLoad ??= SEA_CLASSES[now.id]();
    const load = seaLoad;
    void load.then(
      (show) => {
        const round = seaRound(hs)?.round;
        if (stopped || load !== seaLoad || !round?.hosted || !hs) return;
        seaView ??= show(() => {
          classShut = seaRound(hs)?.round.roundId;
          syncSea();
          draw();
          ctx.root.querySelector<HTMLElement>("[data-act=classfull]")?.focus();
        });
        const seats = round.hosted.tables.map((t) => {
          const id = t.seats[0] as string;
          return { id, name: hs?.players[id]?.nickname ?? "", state: t.state };
        });
        seaView.update(seats, round.startAt, round.startAt + round.config.durationMs);
        seaKnocks(pending(hs).length);
        seaCount(round.startAt);
      },
      () => {},
    );
  }
  /** The kids' 3-2-1 on the big screen too, over the still water. */
  function seaCount(startAt: number): void {
    const stage = document.querySelector(".sea-class .sea-stage");
    if (!stage) return;
    const n = Math.ceil((startAt - Date.now()) / 1000);
    let count = stage.querySelector(".count");
    if (!count) {
      count = document.createElement("b");
      count.className = "count";
      stage.append(count);
    }
    const text = n > 0 ? String(n) : "";
    if (count.textContent !== text) count.textContent = text;
  }
  /** The sea screens cover the page and its knock list, so their header lets the knockers in, as Zoo Escape's does. */
  function seaKnocks(n: number): void {
    const time = document.querySelector(".sea-class time");
    if (!time) return;
    let lets = document.querySelector<HTMLButtonElement>(".sea-class .let");
    if (!lets) {
      lets = document.createElement("button");
      lets.type = "button";
      lets.className = "let";
      lets.onclick = () => host?.admitAll();
      time.before(lets);
    }
    lets.hidden = !n;
    lets.textContent = `${ui("letAll")} (${n})`;
  }
  /** Puts the class race over the page, keeps it current, or takes it away. */
  function syncClass(): void {
    syncSea();
    if (stopped || host?.replaced || !classRound(hs)) {
      classView?.remove();
      classView = undefined;
      return;
    }
    classLoad ??= import("./zooclass.ts");
    // The big screen is optional: if its chunk cannot be fetched, the board and its standings stand alone.
    void classLoad.then(
      (m) => {
        const round = classRound(hs);
        if (stopped || !round) return;
        zooMap = m.zooMap;
        classView ??= m.classScreen(
          () => {
            classShut = classShown;
            syncClass();
            draw();
          },
          (name, el) => act(name, el),
        );
        classShown = round.roundId;
        const { cup, settings } = round.config;
        const liveBoard = host?.board ?? [];
        const results = hs?.lastResults?.results ?? [];
        const seats = round.startAt
          ? Math.max(Number(settings?.starSeats ?? 0), hs?.round?.hosted?.tables.length ?? 1)
          : (results[0]?.fastestRightMs ?? Number(settings?.starSeats ?? cup?.in.length ?? 1));
        const stars = round.startAt
          ? (liveBoard[0]?.streak ?? Number(settings?.starBase ?? 0))
          : (results[0]?.bestStreak ?? 0);
        const starGoal = zooStarGoal(Number(settings?.course ?? ZOO_COURSE), seats);
        classView.update({
          stars: (
            round.startAt
              ? (hs?.round?.hosted?.version ?? 0) >= 8
              : results[0]?.fastestRightMs != null
          )
            ? { count: stars, goal: starGoal }
            : undefined,
          rows: round.startAt ? (host?.board ?? []) : (hs?.lastResults?.results ?? []),
          course: Number(settings?.course ?? ZOO_COURSE),
          startAt: round.startAt,
          endsAt: round.startAt && round.startAt + round.config.durationMs,
          cup: cup && {
            places: Number(settings?.places),
            ids: cup.in,
            round: cup.path.length + 1,
            rounds: cupRounds(cup.in.length, cup.path.length),
          },
          end: !round.startAt && hs ? cupPanel(hs) : "",
          knocking: round.startAt && hs ? pending(hs).length : 0,
        });
      },
      () => {},
    );
  }
  let mode: RoomMode | null = null;
  let skills = new Set(warmupPool(defaultCatalog));
  let level = "";
  const offered = (gen: string) =>
    (game !== "zoo" && game !== "nap" && game !== "gulp" && game !== "reef" && game !== "juggle") ||
    /^(add|sub|mul|div)$/.test(gen);
  const selectedSkills = () =>
    [...skills].filter((id) => offered(defaultCatalog.byId.get(id)?.gen ?? ""));
  let skillsOpen = false;
  let showAll = false;
  let drawn = "";
  let copied = false;
  let copyFailed = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let unsubscribe: (() => void) | null = null;
  let stopped = false;
  let asking: HTMLDialogElement | undefined;
  /**
   * Asks before a press that cannot be taken back. It sits outside the screen, so a redraw cannot shut it, and a
   * second press where the first one was does not answer it.
   */
  function ask(question: string, yes: string, no: string, run: () => void): void {
    const box = document.createElement("dialog");
    box.className = "panel ask";
    box.setAttribute("aria-label", question);
    box.innerHTML = `<form method="dialog" class="stack"><p class="lead">${esc(question)}</p><button class="btn primary big" autofocus>${esc(no)}</button><button class="btn" value="yes">${esc(yes)}</button></form>`;
    box.onclose = () => {
      box.remove();
      if (box.returnValue) run();
    };
    document.body.append(box);
    box.showModal();
    asking = box;
  }
  // A redraw replaces the button under a finger or a mouse that is down on it, and the press is lost.
  let pressed = false;
  let lifting: ReturnType<typeof setTimeout>;
  /** A redraw asked for during a press. */
  let due = false;
  const redraw = () => {
    due = pressed;
    if (!pressed)
      afterSwipe(() => {
        if (!stopped) draw();
      });
  };
  const press = (e: Event) => {
    // Not a list: one that opens may take the release with it.
    if (!(e.target as Element).closest("button, label, summary")) return;
    clearTimeout(lifting);
    pressed = true;
  };
  const lift = () => {
    clearTimeout(lifting);
    // The click follows the release, and on a touch screen not always in the same task.
    lifting = setTimeout(() => {
      pressed = false;
      if (due) redraw();
    }, 100);
  };
  const lifts = ["pointerup", "pointercancel", "contextmenu", "blur"];
  ctx.root.addEventListener("pointerdown", press);
  for (const type of lifts) addEventListener(type, lift);
  /** The teacher's choices for the next round, kept in the tab so a reload or the logo does not clear them. */
  function keepSetup(): void {
    if (!host) return;
    ctx.memory.set("hostSetup", {
      game,
      mode,
      skills: [...skills],
      level,
      grade,
      negatives,
      zooRace,
      shark,
      swim,
      corals,
      sink,
      setup,
    });
  }
  function restoreSetup(): void {
    const kept = ctx.memory.get("hostSetup") as
      | {
          game: GameKey;
          mode: RoomMode | null;
          skills: string[];
          level: string;
          grade: number;
          negatives: boolean;
          zooRace: typeof zooRace;
          shark: typeof shark;
          swim: typeof swim;
          corals: typeof corals;
          sink: typeof sink;
          setup: HostedSetup;
        }
      | undefined;
    if (!kept) return;
    ({ game, mode, level, grade, negatives, zooRace, shark, swim, corals, sink } = kept);
    skills = new Set(kept.skills);
    Object.assign(setup, kept.setup);
    picked();
  }
  const course = () => (zooRace === "3" ? ZOO_COURSE : ZOO_LONG_COURSE);
  /** Names the picked game to the class, with the track length, which only Zoo Escape's pages read. */
  const nameGame = () => host?.prepare(game, false, course());
  /** Fetches what the picked game needs before it can be set up. */
  function picked(): void {
    packs = [];
    asked.clear();
    prepare(game);
    nameGame();
    if (spare()) preload(game);
  }
  /** The class screen's code and the host's rules, fetched ahead; a failure is met again when the round starts. */
  function preload(id: GameKey): void {
    if (id === "zoo") {
      classLoad ??= import("./zooclass.ts");
      classLoad.catch(() => {
        classLoad = undefined;
      });
    } else if (isSea(id)) SEA_CLASSES[id]().catch(() => {});
    host
      ?.load({ gameId: id, settings: isMaterial(id) ? { source: setup.source } : {} })
      .catch(() => {});
  }

  /** Shown over the page and the class screens while the relay link is being taken back. */
  let banner: HTMLElement | undefined;
  function syncLink(): void {
    if (stopped || !host?.linkDown || host.lost) {
      banner?.remove();
      banner = undefined;
      return;
    }
    if (!banner) {
      banner = document.createElement("p");
      banner.className = "alert linkdown";
      banner.setAttribute("role", "status");
      document.body.append(banner);
      ctx.announce(ui("reconnecting"));
    }
    banner.textContent = ui("reconnecting");
  }
  // A reload would drop a save still waiting on its gap, and with it the moves kids were just shown as counted.
  const keep = () => {
    host?.saveNow();
    keepSetup();
  };
  addEventListener("pagehide", keep);

  async function open(): Promise<void> {
    failed = false;
    draw();
    try {
      let found = await HostSession.resume({
        connector: connector(),
        memory: ctx.memory,
        wait: (id, get) => loading(get, () => ctx.go(homeScreen), `game.${id}`),
      });
      if (!found && back) {
        expired = true;
        return draw();
      }
      found ??= await HostSession.create({ connector: connector(), memory: ctx.memory });
      host = found;
      if (stopped) {
        host.detach();
        return;
      }
      restoreSetup();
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
    // A replaced page must not start the cup's next race, nor save its stale room over the tab's copy.
    if (!hs || host?.replaced) return;
    const now = Date.now();
    // Also redraws the wait when its choice to go on appears.
    if (held) onState(hs);
    const clock = ctx.root.querySelector<HTMLElement>("[data-bind=clock]");
    if (clock && hs.round) {
      clock.textContent = formatClock(hs.round.startAt + hs.round.config.durationMs - now);
    }
    const count = ctx.root.querySelector<HTMLElement>("[data-bind=count]");
    if (count && hs.round)
      count.textContent = String(Math.max(1, Math.ceil((hs.round.startAt - now) / 1000)));
    if (hs.phase === "round" && !pressed && now - lastSecond.at >= 1000) {
      lastSecond.at = now;
      const region = ctx.root.querySelector<HTMLElement>("[data-live]");
      if (region) render(region, liveBoard(hs));
    }
    const end = cupEnd(hs);
    if (end?.next) {
      const at = nextAt(end.roundId);
      for (const el of document.querySelectorAll("[data-bind=next]"))
        el.textContent = String(Math.max(0, Math.ceil((at - now) / 1000)));
      if (now >= at) nextRound();
    }
    syncClass();
  }

  function key(s: HostState): string {
    const players = Object.values(s.players);
    return [
      s.phase,
      host?.replaced,
      s.locked,
      players.map((p) => `${p.id}${p.admitted ? "+" : "-"}${p.slot === null ? "x" : ""}`).join(","),
      s.lastResults?.roundId,
      s.round?.roundId,
      held && `${connected(s).map((p) => host?.ready(p.id))}|${Date.now() - held.since < 5000}`,
    ].join("|");
  }

  function onState(s: HostState): void {
    const was = hs?.phase;
    hs = s;
    checkHeld(s);
    const k = key(s);
    // Saved with the round's end, not on the next tick: a page reloaded in between would count afresh.
    const end = cupEnd(s);
    if (end?.next) nextAt(end.roundId);
    // A dialog about a round or a screen that has gone has nothing left to ask.
    if (s.phase !== was || host?.replaced) asking?.close();
    // A knock is drawn once no press is under way and the games' cards rest.
    if (k !== drawn) redraw();
    syncClass();
    syncLink();
  }

  function pending(s: HostState) {
    return Object.values(s.players).filter((p) => !p.admitted && p.slot !== null);
  }

  /** Why Start is not available yet, as a UI string key, or null when it is. */
  function blocker(s: HostState): string | null {
    if (starting) return "loading";
    if (draft !== null) return "finishPicking";
    if (mode === null) return "startNeedsMode";
    if (selectedSkills().length > MAX_SKILLS) return "tooManySkills";
    if (selectedSkills().length === 0) return "startNeedsSkill";
    const here = connected(s).length;
    return unseated(here);
  }

  /** Why `n` kids cannot be seated at the game as it is set up, or null when they can. */
  function unseated(n: number): string | null {
    if (!n) return "startNeedsPlayers";
    if (
      (isMaterial(game) && TABLE_SIZES(game).min > n) ||
      (game === "zoo" && zooRace === "cup" && n < 2)
    )
      return "startNeedsTwo";
    const teams = canTeam(game) && (setup.play === "teams" || game === TEAMS_ONLY);
    if (teams && n < Math.min(setup.teams, maxTeams(game))) return "startNeedsTeams";
    return game === "product4" && n % 2 === 1 ? "p4Even" : null;
  }
  /** The same for the start being held. A later knockout race keeps its places, so anyone may run it. */
  const short = (n: number) => (held?.config.cup?.path.length ? null : unseated(n));

  async function start(): Promise<void> {
    if (!host || hs?.phase !== "lobby" || blocker(hs) || mode === null) return;
    const ids = selectedSkills();
    const asks = mode;
    // Built again once the download is in: a printed pack is known only from the game's own code.
    const build = (): RoundConfig => ({
      gameId: game,
      skills: ids,
      mode: asks,
      ...(isMaterial(game) ? hostedConfig(game) : CONFIG[game]),
      ...(game === "balance" ? { settings: { grade } } : {}),
      ...(game === "zoo" ? zooConfig(connected(hs as HostState).map((p) => p.id)) : {}),
      ...(game === "nap" ? { settings: { shark } } : {}),
      ...(game === "gulp" ? { settings: { swim } } : {}),
      ...(game === "reef" ? { settings: { corals } } : {}),
      ...(game === "juggle" ? { settings: { sink } } : {}),
      ...(game === "product4" && negatives ? { settings: { negatives: true } } : {}),
      ...(asks === "same-questions" && level !== ""
        ? {
            levels: Object.fromEntries(
              ids.map((id) => [
                id,
                Math.min(Number(level), (defaultCatalog.byId.get(id)?.levels.length ?? 1) - 1),
              ]),
            ),
          }
        : {}),
    });
    starting = true;
    startFailed = false;
    // The teacher's own download is waited for on the shared panel, which Back leaves. Asked for before the redraw
    // disables Start, so that the panel knows where the keyboard was.
    const wait = loading(
      async () => {
        if (isMaterial(game)) packs = (await loadGame(game)).packs ?? [];
        await (host as HostSession).load(build());
      },
      () => {
        starting = false;
        draw();
      },
      `game.${game}`,
    );
    draw();
    await wait;
    if (stopped || hs?.phase !== "lobby") {
      starting = false;
      return;
    }
    hold(build());
  }

  function hold(config: RoundConfig): void {
    asked.delete(config.gameId);
    held = { config, since: Date.now() };
    counted = "";
    host?.prepare(config.gameId, true);
    draw();
  }

  /** Stops waiting, and has every page that was fetching for this start stop too. */
  function unhold(): void {
    if (!held) return;
    host?.prepare(held.config.gameId);
    held = undefined;
    starting = false;
  }

  /** The kids here, and those of them whose pages are ready. */
  function readiness(s: HostState) {
    const here = connected(s);
    return { here, ready: here.filter((p) => host?.ready(p.id)).map((p) => p.id) };
  }

  /** The held round as it would start now, with everyone or only the kids who are ready; null if it cannot. */
  function seating() {
    // With the teacher's own link down, the roster and its answers are not this class's yet.
    if (!held || host?.linkDown !== false) return null;
    const { here, ready } = readiness(host.current);
    // The ready ones are everyone, unless the teacher goes on without the rest.
    if ((!rest && ready.length < here.length) || !ready.length || short(ready.length)) return null;
    let { config } = held;
    // A knockout not yet run is between the kids who start it.
    if (config.cup && !config.cup.path.length) config = { ...config, ...zooConfig(ready) };
    return { config, only: rest ? ready : undefined };
  }

  /** Starts the held round. Who it is for is asked again at the moment it is sent. */
  async function release(without = false): Promise<void> {
    const wait = held;
    if (!wait) return;
    // A start already on its way asks again when it is sent.
    if (rest !== null) {
      rest ||= without;
      return;
    }
    rest = without;
    if (!seating()) {
      rest = null;
      return;
    }
    // Not unhold: its cancel would queue ahead of the countdown, once for every child.
    try {
      await host?.startRound(wait.config, undefined, () => {
        const now = held === wait ? seating() : null;
        if (now) held = undefined;
        return now;
      });
    } catch {
      if (held === wait) held = undefined;
      host?.prepare(wait.config.gameId);
      startFailed = true;
      // A knockout race that could not load is tried again after another wait.
      deadline = undefined;
      ctx.memory.remove("cupNext");
    }
    // The press went with this attempt: the teacher decides again about a class that has changed.
    rest = null;
    // Not sent, as for a kid let in or a link dropped meanwhile: the wait goes on.
    if (!held) starting = false;
    if (!stopped && hs?.phase === "lobby") {
      checkHeld(hs);
      draw();
    }
  }

  function checkHeld(s: HostState): void {
    // A replaced page starts nothing, and asking it again would never end.
    if (!held || host?.linkDown || host?.replaced) return;
    if (seating()) return void release();
    const { here, ready } = readiness(s);
    const text = `${ready.length}/${here.length}`;
    if (text !== counted) {
      counted = text;
      ctx.announce(waitingText(text));
    }
  }

  const waitingText = (n: string) =>
    word(`Waiting for players: ${n} ready`, `Várunk a játékosokra: ${n} kész`);

  /** Under Start while the class gets ready. After a few seconds the teacher may go on without the rest. */
  function heldHtml(s: HostState): string {
    if (!held) return "";
    const { here, ready } = readiness(s);
    const why = short(ready.length);
    const late = Date.now() - held.since >= 5000;
    // No answer comes from a page older than the class wait, or one the question has not reached. A reload suits both.
    const old = here.filter((p) => host?.ready(p.id) === undefined).map((p) => p.nickname);
    const without = late
      ? `${old.length ? `<p class="alert">${esc(word("No answer yet, try a reload: ", "Még nincs válasz, frissítés segíthet: ") + old.join(", "))}</p>` : ""}<button class="btn yes wide" type="button" data-act="without" data-fid="without"${!ready.length || why ? " disabled" : ""}>${word("Start with ready players", "Indítás a kész játékosokkal")}</button>${why ? `<p class="hint">${esc(ui(why))}</p>` : ""}`
      : "";
    return `<p class="hint">${esc(waitingText(`${ready.length}/${here.length}`))}</p>${without}<button class="btn" type="button" data-act="unhold" data-fid="unhold">${esc(ui("cancelGame"))}</button>`;
  }

  /** The kids whose pages are connected. */
  const connected = (s: HostState) => admittedPlayers(s).filter((p) => p.slot !== null);

  function zooConfig(still: string[]): Partial<RoundConfig> {
    return {
      durationMs: zooRace === "3" ? 180_000 : CONFIG.zoo.durationMs,
      ...(zooRace === "cup"
        ? {
            cup: { in: still, path: [] },
            settings: { course: course(), places: cupPlaces(still.length) },
          }
        : { settings: { course: course() } }),
    };
  }

  const minutesOf = (id: GameKey) => (id === TEAMS_ONLY ? setup.tugMinutes : setup.minutes);

  function hostedConfig(id: MaterialGame): Pick<RoundConfig, "durationMs" | "settings"> {
    const table = TABLE_SIZES(id).max > 1 && id !== TEAMS_ONLY;
    const teams = canTeam(id) && (setup.play === "teams" || id === TEAMS_ONLY);
    const printed = setup.source === "printed";
    return {
      durationMs: minutesOf(id) * 60_000,
      settings: {
        source: setup.source,
        ...(printed ? { pack: setup.pack || (packs[0] ?? "") } : {}),
        ...(teams
          ? {
              play: "teams",
              teams: Math.min(setup.teams, maxTeams(id)),
              seating: setup.seating,
              ...(table ? { turnMs: setup.turn * 1000 } : {}),
            }
          : table
            ? { tableSize: setup.tableSize, seating: setup.seating, turnMs: setup.turn * 1000 }
            : {}),
        ...(id === "tricks" ? { deckSize: setup.deck, powers: setup.powers } : {}),
        ...(id === "detectives"
          ? {
              locale: lang(),
              ...(printed ? {} : { colour: setup.colour }),
              ...(setup.mission === "" ? {} : { mission: Number(setup.mission) }),
              ...(setup.hostCheck ? { hostCheck: true } : {}),
            }
          : {}),
      },
    };
  }

  /** The options of the game picked, shown under the game and the way it asks questions. */
  function setupHtml(): string {
    if (!isMaterial(game)) return "";
    const table = TABLE_SIZES(game).max > 1 && game !== TEAMS_ONLY;
    const sel = (id: string, label: string, options: [string, string][], value: string) =>
      `<div class="field"><label class="lbl" for="${id}">${esc(label)}</label><select id="${id}" data-set="${id}" data-fid="${id}">${options.map(([v, t]) => `<option value="${esc(v)}"${v === value ? " selected" : ""}>${esc(t)}</option>`).join("")}</select></div>`;
    const check = (id: string, label: string, on: boolean) =>
      `<label class="check"><input type="checkbox" data-flag="${id}" data-fid="${id}"${on ? " checked" : ""}><span>${esc(label)}</span></label>`;
    const max = Math.min(5, TABLE_SIZES(game).max);
    const teamGame = canTeam(game);
    const teams = teamGame && (setup.play === "teams" || game === TEAMS_ONLY);
    return `<div class="field"><span class="lbl">${esc(ui("hostedSetup"))}</span><div class="setgrid">${sel(
      "minutes",
      ui("setMinutes"),
      MINUTE_CHOICES.map((m) => [String(m), ui("minutesN", { n: m })]),
      String(minutesOf(game)),
    )}${
      teamGame && game !== TEAMS_ONLY
        ? sel(
            "play",
            ui("setPlay"),
            [
              ["tables", ui("playTables")],
              ["teams", ui("playTeams")],
            ],
            setup.play,
          )
        : ""
    }${
      table || teams
        ? sel(
            teams ? "teams" : "tableSize",
            ui(teams ? "setTeams" : "setTableSize"),
            Array.from(
              { length: (teams ? maxTeams(game) : max) - 1 },
              (_, i) => [String(i + 2), String(i + 2)] as [string, string],
            ),
            String(Math.min(teams ? setup.teams : setup.tableSize, teams ? maxTeams(game) : max)),
          ) +
          sel(
            "seating",
            ui("setSeating"),
            [
              ["random", ui("seatRandom")],
              ["level", ui("seatLevel")],
            ],
            setup.seating,
          ) +
          (
            table
              ? sel(
                  "turn",
                  ui("setTurn"),
                  TURN_SECONDS.map((t) => [String(t), ui("secondsN", { n: t })]),
                  String(setup.turn),
                )
              : ""
          )
        : ""
    }${
      // Tug of War has no printed cards.
      game === TEAMS_ONLY
        ? ""
        : sel(
            "source",
            ui("setSource"),
            [
              ["generated", ui("srcGenerated")],
              ["printed", ui("srcPrinted")],
            ],
            setup.source,
          )
    }${
      setup.source === "printed" && packs.length > 0
        ? sel(
            "pack",
            ui("setPack"),
            packs.map((p) => [p, p]),
            setup.pack || (packs[0] as string),
          )
        : ""
    }${
      game === "tricks"
        ? sel(
            "deck",
            ui("setDeck"),
            [
              ["27", "27"],
              ["36", "36"],
            ],
            String(setup.deck),
          ) + check("powers", ui("setPowers"), setup.powers)
        : ""
    }${
      game === "detectives"
        ? (setup.source === "printed"
            ? ""
            : sel(
                "colour",
                ui("detectives.colour"),
                COLOURS.map((c) => [c, ui(`colour.${c}`)]),
                setup.colour,
              )) +
          sel(
            "mission",
            ui("detectives.missionPick"),
            // The empty value leaves the mission to the game, which opens a fresh case at its first.
            Array.from(
              { length: 10 },
              (_, i) => [i ? String(i + 1) : "", ui("missionAt", { n: i + 1 })] as [string, string],
            ),
            setup.mission,
          ) +
          check("hostCheck", ui("setHostCheck"), setup.hostCheck)
        : ""
    }</div></div>`;
  }

  /** Loads what a game needs to be drawn and set up, then draws again. */
  function prepare(id: GameKey): void {
    if (!isMaterial(id)) return;
    // A refusal is met again by Start, on the panel that offers another try.
    void loadGame(id).then(
      (d) => {
        if (game === id) {
          packs = d.packs ?? [];
          draw();
        }
      },
      () => {},
    );
    // The board's drawing is only needed once a round runs, so it is fetched ahead for those who have data to spare.
    if (!screens.has(id) && !asked.has(id) && (spare() || (hs && hs.phase !== "lobby"))) {
      asked.add(id);
      void loadScreen(id).then(
        (u) => {
          screens.set(id, u);
          if (hs?.phase !== "lobby") draw();
        },
        // Tried again after a pause: each redraw until then would otherwise ask at once.
        () => setTimeout(() => asked.delete(id), 5000),
      );
    }
  }

  /** Who is knocking, each with a way in and out, on the lobby and while a round runs. */
  function knocks(s: HostState): string {
    const waiting = pending(s);
    const full = admittedPlayers(s).length >= MAX_PLAYERS;
    return `<h2>${esc(ui("knocking", { n: waiting.length }))}</h2><button class="btn yes wide" type="button" data-act="admitAll" data-fid="all"${waiting.length === 0 || full ? " disabled" : ""}>${esc(ui("letAll"))}</button>${waiting.length === 0 ? `<p class="note">${esc(ui("noKnocks"))}</p>` : `<ul class="knocks">${waiting.map((p) => `<li>${stickerHtml(p.avatar, p.id)}<span class="name">${esc(p.nickname)}</span><button class="btn yes" type="button" data-act="admit" data-id="${esc(p.id)}" data-fid="in-${esc(p.id)}" aria-label="${esc(ui("letInName", { name: p.nickname }))}"${full ? " disabled" : ""}>${esc(ui("letIn"))}</button><button class="btn" type="button" data-act="decline" data-id="${esc(p.id)}" data-fid="out-${esc(p.id)}" aria-label="${esc(ui("sendAwayName", { name: p.nickname }))}">${esc(ui("sendAway"))}</button></li>`).join("")}</ul>`}`;
  }

  function lobbyHtml(s: HostState): string {
    const admitted = admittedPlayers(s);
    const full = admitted.length >= MAX_PLAYERS;
    const code = (host?.code ?? "").split("");
    const link = host ? host.joinLink(location.origin) : "";
    const why = blocker(s);
    const seg = (id: string, label: string, on: boolean, act: string, value: string) =>
      `<button class="btn" type="button" aria-pressed="${on}" data-act="${act}" data-v="${value}" data-fid="${id}">${esc(label)}</button>`;
    const modes: RoomMode[] = ["own-level", "same-questions"];
    const selected = selectedSkills();
    const skillList = defaultCatalog.skills
      .filter((sk) => offered(sk.gen))
      .map(
        (sk) =>
          `<label class="check"><input type="checkbox" data-skill="${esc(sk.id)}" data-fid="sk-${esc(sk.id)}"${skills.has(sk.id) ? " checked" : ""}${!skills.has(sk.id) && selected.length >= MAX_SKILLS ? " disabled" : ""}><span>${esc(skillName(sk.id))}</span></label>`,
      )
      .join("");
    const topLevel = Math.max(
      1,
      ...selected.map((id) => defaultCatalog.byId.get(id)?.levels.length ?? 1),
    );
    return `<div class="arena">
<section class="panel join-card"><h2>${esc(ui("joinWith"))}</h2><div class="codeqr"><div><div class="bigcode" role="img" aria-label="${esc(ui("codeField"))}: ${esc(code.join(" "))}">${code.map((c) => `<span aria-hidden="true"><b>${esc(c)}</b></span>`).join("")}</div><p>${esc(ui("scanOr"))}</p><button class="btn" type="button" data-act="copy" data-fid="copy">${esc(copied ? ui("linkCopied") : ui("copyLink"))}</button>${copyFailed ? `<p class="alert">${esc(ui("copyFail"))}</p>` : ""}</div><div class="qrbox">${qrSvg(link, ui("qrLabel"))}</div></div></section>
<section class="panel knockcard">${knocks(s)}<button class="btn wide" type="button" data-act="lock" aria-pressed="${s.locked}" data-fid="lock">${esc(s.locked ? ui("unlock") : ui("lock"))}</button>${s.locked ? `<p class="note">${esc(ui("lockedNote"))}</p>` : ""}</section>
<section class="panel crowdcard"><h2>${esc(ui("inside", { n: admitted.length, max: MAX_PLAYERS }))}</h2>${admitted.length === 0 ? `<p class="note">${esc(ui("emptyArena"))}</p>` : `<ul class="crowd">${admitted.map((p) => `<li${p.slot === null ? ' class="away"' : ""}>${stickerHtml(p.avatar, p.id)}<span class="name">${esc(p.nickname)}${p.slot === null ? ` <small>(${esc(ui("away"))})</small>` : ""}</span></li>`).join("")}</ul>`}${full ? `<p class="note">${esc(ui("fullNote"))}</p>` : ""}</section>
<section class="panel setup"${starting ? " inert" : ""}>${
      draft
        ? `<h2>${esc(ui("chooseGame"))}</h2>${picker("host", draft)}`
        : `<div class="pick-confirmed ${kindClass(game)}">${gameArt(game)}<div class="grow"><span class="lbl">${esc(ui("game"))}</span><h2>${esc(gameName(game))}</h2></div><button class="btn" data-act="changeGame" data-fid="changeGame"${starting ? " disabled" : ""}>${esc(ui("changeGame"))}</button></div>
${game === "zoo" ? `<div class="field"><span class="lbl" id="l-length">${word("Race length", "A verseny hossza")}</span><div class="segs" role="group" aria-labelledby="l-length">${(["5", "3", "cup"] as const).map((m) => seg(`length-${m}`, m === "cup" ? word("Knockout", "Kieséses") : ui("minutesN", { n: Number(m) }), zooRace === m, "length", m)).join("")}</div></div>` : ""}${game === "nap" ? `<div class="field"><span class="lbl" id="l-shark">${word("Shark sleeps", "A cápa alvása")}</span><div class="segs" role="group" aria-labelledby="l-shark">${(["short", "medium", "long"] as const).map((m) => seg(`shark-${m}`, m === "short" ? word("Short", "Rövid") : m === "long" ? word("Long", "Hosszú") : word("Medium", "Közepes"), shark === m, "shark", m)).join("")}</div></div>` : ""}${game === "gulp" ? `<div class="field"><span class="lbl" id="l-swim">${word("Fish swim", "A halak úszása")}</span><div class="segs" role="group" aria-labelledby="l-swim">${(["slow", "medium", "fast"] as const).map((m) => seg(`swim-${m}`, m === "slow" ? word("Slow", "Lassú") : m === "fast" ? word("Fast", "Gyors") : word("Medium", "Közepes"), swim === m, "swim", m)).join("")}</div></div>` : ""}${game === "reef" ? `<div class="field"><span class="lbl" id="l-corals">${word("Corals come", "Így jönnek a korallok")}</span><div class="segs" role="group" aria-labelledby="l-corals">${(["calm", "wild"] as const).map((m) => seg(`corals-${m}`, m === "calm" ? word("In small groups", "Kis csoportokban") : word("All mixed", "Teljesen vegyesen"), corals === m, "corals", m)).join("")}</div></div>` : ""}${game === "juggle" ? `<div class="field"><span class="lbl" id="l-sink">${word("Balls sink", "A labdák süllyednek")}</span><div class="segs" role="group" aria-labelledby="l-sink">${(["slow", "medium", "fast"] as const).map((m) => seg(`sink-${m}`, m === "slow" ? word("Slowly", "Lassan") : m === "fast" ? word("Fast", "Gyorsan") : word("Medium", "Közepesen"), sink === m, "sink", m)).join("")}</div></div>` : ""}${game === "product4" ? `<div class="field"><label class="check"><input type="checkbox" data-negatives data-fid="negatives"${negatives ? " checked" : ""}><span>${esc(ui("p4Negatives"))}</span></label></div>` : ""}${game === "balance" ? `<div class="field"><span class="lbl" id="l-grade">${esc(ui("balance.grade"))}</span><div class="segs" role="group" aria-labelledby="l-grade">${[1, 2, 3, 4, 5, 6, 7, 8].map((g) => seg(`grade-${g}`, String(g), grade === g, "grade", String(g))).join("")}</div></div>` : ""}<div class="field"><span class="lbl" id="l-mode">${esc(ui("questions"))}</span><div class="segs" role="group" aria-labelledby="l-mode">${modes.map((m) => seg(`mode-${m}`, modeName(m), mode === m, "mode", m)).join("")}</div></div>
${mode === "same-questions" ? `<div class="field"><label class="lbl" for="level">${esc(ui("level"))}</label><select id="level" data-level data-fid="level"><option value=""${level === "" ? " selected" : ""}>${esc(ui("levelMedian"))}</option>${Array.from({ length: topLevel }, (_, i) => `<option value="${i}"${level === String(i) ? " selected" : ""}>${esc(ui("levelN", { n: i + 1 }))}</option>`).join("")}</select></div>` : ""}
${setupHtml()}<details class="skills" data-skills${skillsOpen ? " open" : ""}><summary class="btn" data-fid="skills-sum">${esc(ui("maths"))} · ${selected.length}</summary><div class="checks">${skillList}</div></details>`
    }</section>
<div class="startbox">${held ? heldHtml(s) : `<div class="startbar"><button class="btn primary big wide" type="button" data-act="start" data-fid="start" aria-describedby="why"${why ? " disabled" : ""}>${esc(ui("start"))}</button><p class="hint" id="why">${esc(why ? ui(why) : "")}</p></div>`}${startFailed ? `<p class="alert" role="alert">${esc(ui("loadFailed"))}</p>` : ""}<button class="btn" type="button" data-act="close" data-fid="close">${esc(ui("endArena"))}</button></div>
</div>`;
  }

  function liveBoard(s: HostState): string {
    const rows = host?.board ?? [];
    const awards = currentAwards(s);
    const id = s.round?.config.gameId ?? game;
    const shown = isMaterial(id) ? screens.get(id) : undefined;
    if (isMaterial(id) && !screens.has(id) && !asked.has(id)) prepare(id);
    // Only each table's public part leaves the host's state, so a private hand never reaches the shared screen.
    const tables =
      shown?.pub && s.round?.hosted
        ? s.round.hosted.tables.map((t) => ({
            id: t.id,
            seats: t.seats,
            pub: (shown.pub as (x: unknown) => unknown)(t.state),
          }))
        : [];
    const checks = (s.round?.hosted?.tables ?? []).filter(
      (t) =>
        id === "detectives" && (t.state as { phase?: string }).phase === "host-check" && !t.done,
    );
    const teams = (s.round?.hosted?.teams ?? []).map((t) => ({ id: t.id, seats: t.members }));
    // A child who has left is off the board until they are back; the scores and places of the others stand.
    const here = rows.filter((r) => s.players[r.id]?.slot !== null);
    const away = rows.length - here.length;
    const names = Object.fromEntries([
      ...rows.map((r) => [r.id, r.nickname]),
      ...teams.map((t) => [t.id, teamName(t.id)]),
    ]);
    const standing = teams
      .map((t) => ({ t, row: rows.find((r) => t.seats.includes(r.id)) }))
      .sort((a, b) => (a.row?.rank ?? 99) - (b.row?.rank ?? 99));
    const squads = teams.length
      ? `<section class="panel"><h2>${esc(ui("team.standings"))}</h2><ul class="crowd">${standing.map(({ t, row }) => `<li><span class="name">${esc(teamName(t.id))}<br><small>${esc(t.seats.map((id) => names[id] ?? id).join(", "))}</small></span><b>${row?.score ?? 0}</b></li>`).join("")}</ul></section>`
      : "";
    const approve = checks.length
      ? `<section class="panel checkcard"><h2>${esc(ui("detectives.approveTitle"))}</h2><ul class="knocks">${checks.map((t) => `<li><span class="name">${esc(names[t.seats[0] as string] ?? t.seats[0] ?? "")}</span><button class="btn yes" type="button" data-act="approve" data-id="${esc(t.seats[0] as string)}" data-fid="ok-${esc(t.seats[0] as string)}">${esc(ui("detectives.approve"))}</button></li>`).join("")}</ul></section>`
      : "";
    const fill =
      s.round && s.round.roundId === classShut
        ? `<button class="btn" type="button" data-act="classfull" data-fid="classfull">${word("Fill the page", "Teljes oldal")}</button>`
        : "";
    const trail =
      id === "zoo" && s.round
        ? `${fill}${zooMap?.(rows, Number(s.round.config.settings?.course ?? ZOO_COURSE), gameName("zoo")) ?? ""}`
        : id && isSea(id) && fill
          ? `<p>${fill}</p>`
          : "";
    const all = showAll || id === "zoo";
    const side = `${approve}${squads}${givesAwards(id) ? `<h2 class="sr">${esc(ui("awards"))}</h2>${awardsHtml(awards, rows, "noAwardsYet")}` : ""}${slotHtml("teams", { gameId: id, rows })}`;
    return `${trail}<div class="bgrid"><div class="col">${side}</div><section class="panel${all ? " everyone" : ""}"><h2>${esc(ui("liveBoard"))}${away ? ` <small>· ${away} ${esc(ui("away"))}</small>` : ""}</h2>${boardHtml(here, { ownId: null, showAll: all })}${id !== "zoo" && here.length > 8 ? showAllButton() : ""}${slotHtml("table", { gameId: id, rows, tables, teams })}</section></div>`;
  }

  const showAllButton = () =>
    `<button class="btn" type="button" data-act="showall" data-fid="showall">${esc(ui(showAll ? "hideAll" : "showAll"))}</button>`;

  /** The knock list off the lobby, only while someone is at the door. */
  const door = (s: HostState) =>
    pending(s).length ? `<section class="panel knockcard">${knocks(s)}</section>` : "";

  function roundHeader(s: HostState, title: string, clock: boolean): string {
    return `<div class="row between"><h1 class="h2">${esc(title)}</h1><div class="row"><span class="chip">${esc(host?.code ?? "")}</span>${clock && s.round ? `<span class="chip sun big" role="timer" aria-label="${esc(ui("timeLeft"))}"><span data-bind="clock">${formatClock(s.round.startAt + s.round.config.durationMs - Date.now())}</span></span><button class="btn" type="button" data-act="stop" data-fid="stop">${word("Stop the round", "Kör leállítása")}</button>` : ""}</div></div>`;
  }

  let shownPhase: HostState["phase"] | undefined;
  const endedHtml = (text: string) =>
    `<div class="narrow stack"><div class="panel center"><h1 class="h2" role="alert">${esc(text)}</h1></div><button class="btn primary big" type="button" data-act="home" data-fid="home">${esc(ui("home"))}</button></div>`;
  function draw(): void {
    // Game code and the saved room can arrive after the teacher has gone to another page.
    if (stopped) return;
    const details = ctx.root.querySelector<HTMLDetailsElement>("[data-skills]");
    if (details) skillsOpen = details.open;
    const s = hs;
    if (s) drawn = key(s);
    let body: string;
    if (failed) {
      body = `<div class="narrow stack"><p class="alert" role="alert">${esc(ui("hostFailed"))}</p><button class="btn primary big" type="button" data-act="retry" data-fid="retry">${esc(ui("retry"))}</button><button class="btn" type="button" data-act="home">${esc(ui("home"))}</button></div>`;
    } else if (expired) {
      body = endedHtml(word(`The arena ${back} has ended.`, `Ez az aréna véget ért: ${back}`));
    } else if (host?.replaced) {
      body = endedHtml(ui("denied.tab"));
    } else if (!s) {
      body = `<div class="narrow stack center"><p class="lead" role="status">${esc(ui("loading"))}</p></div>`;
    } else if (s.phase === "lobby") {
      body = lobbyHtml(s);
    } else if (s.phase === "countdown" && s.round) {
      body = `<div class="narrow stack center"><div class="panel center"><h1 class="h2">${esc(gameName(s.round.config.gameId))} · ${esc(modeName(s.round.config.mode))}</h1><p class="count" data-bind="count" aria-hidden="true">${Math.max(1, Math.ceil(COUNTDOWN_MS / 1000))}</p><p class="sr" role="status">${esc(ui("getReady"))}</p></div></div>`;
    } else if (s.phase === "round" && s.round) {
      body = `${roundHeader(s, ui("roundTitle", { n: s.round.roundId, game: gameName(s.round.config.gameId) }), true)}${door(s)}<div data-live>${liveBoard(s)}</div>`;
      lastSecond.at = Date.now();
    } else if (s.phase === "results" && s.lastResults) {
      const res = s.lastResults;
      const id = s.lastGameId ?? "";
      const title = s.lastGameId
        ? ui("roundTitle", { n: res.roundId, game: gameName(s.lastGameId) })
        : ui("roundNumber", { n: res.roundId });
      const end = cupEnd(s);
      body = `<div class="row between"><h1 class="h2">${esc(ui("results"))} · ${esc(title)}</h1></div>${winnerHtml(res.results)}${end ? cupPanel(s) : door(s)}<div class="bgrid"><div class="col">${givesAwards(id) ? `<h2>${esc(ui("awards"))}</h2>${awardsHtml(res.awards, res.results)}` : ""}${slotHtml("teams", { gameId: id, rows: [] })}</div><section class="panel"><h2>${esc(ui("liveBoard"))}</h2>${boardHtml(res.results, { ownId: null, showAll })}${res.results.length > 8 ? showAllButton() : ""}${slotHtml("table", { gameId: id, rows: [] })}</section></div><div class="row">${end?.next ? "" : `<button class="btn primary big" type="button" data-act="again" data-fid="again">${esc(ui("nextRound"))}</button>`}<button class="btn" type="button" data-act="close" data-fid="close">${esc(ui("endArena"))}</button></div>`;
    } else {
      body = endedHtml(ui(host?.lost ? "ended.host-gone" : "ended.host-ended"));
    }
    // Focus returns to the control the teacher used, and it stays where it was on the page: without this the
    // page scrolls to it, and a knock listed above pushes it away.
    const used =
      s?.phase === shownPhase && ctx.root.contains(document.activeElement)
        ? (document.activeElement as HTMLElement)
        : undefined;
    const top = used?.getBoundingClientRect().top;
    if (s?.phase !== shownPhase) scrollTo(0, 0);
    shownPhase = s?.phase;
    render(
      ctx.root,
      `<div class="host-view${s && s.phase !== "lobby" ? " live" : ""}">${body}</div>`,
    );
    if (
      top !== undefined &&
      ctx.root.contains(document.activeElement) &&
      document.activeElement !== ctx.root
    )
      scrollBy({
        top: (document.activeElement as Element).getBoundingClientRect().top - top,
        behavior: "instant",
      });
    if (draft) followDeck(ctx.root, draft, browse as (id: string, swiped?: boolean) => void);
  }

  void open();
  function act(name: string, el: HTMLElement): void {
    const id = el.dataset.id as string;
    if (name === "changeGame") {
      if (starting || hs?.phase !== "lobby") return;
      draft = game;
      draw();
      ctx.root.querySelector<HTMLElement>("[data-pick]")?.focus();
    } else if (draft && (name === "previousGame" || name === "nextGame"))
      browse(pickerStep(catalog.host, draft, name));
    else if (name === "cancelGame" && draft) closePicker();
    else if (name === "useGame" && draft) {
      const changed = game !== draft;
      game = draft;
      if (changed) picked();
      closePicker();
    } else if (name === "grade") {
      grade = Number(el.dataset.v);
      draw();
    } else if (name === "length") {
      zooRace = el.dataset.v as typeof zooRace;
      nameGame();
      draw();
    } else if (name === "sink") {
      sink = el.dataset.v as typeof sink;
      draw();
    } else if (name === "swim") {
      swim = el.dataset.v as typeof swim;
      draw();
    } else if (name === "corals") {
      corals = el.dataset.v as typeof corals;
      draw();
    } else if (name === "shark") {
      shark = el.dataset.v as typeof shark;
      draw();
    } else if (name === "cupnext") {
      nextRound();
    } else if (name === "classfull") {
      classShut = undefined;
      draw();
      syncClass();
    } else if (name === "mode") {
      mode = el.dataset.v as RoomMode;
      draw();
    } else if (name === "admit") host?.admit(id);
    else if (name === "decline") host?.decline(id);
    else if (name === "admitAll") host?.admitAll();
    else if (name === "lock") host?.setLocked(!hs?.locked);
    else if (name === "approve") host?.hostAction(id);
    else if (name === "stop") {
      const roundId = hs?.round?.roundId;
      ask(
        word(
          "Stop this round now? The scores so far count.",
          "Leállítod most a kört? Az eddigi pontok számítanak.",
        ),
        word("Stop the round", "Kör leállítása"),
        word("Keep playing", "Menjen tovább"),
        () => {
          if (hs?.round?.roundId === roundId) host?.stopRound();
        },
      );
    } else if (name === "start") {
      void start();
    } else if (name === "without" && hs) {
      void release(true);
    } else if (name === "unhold") {
      unhold();
      // A knockout waits out another count rather than asking again at once.
      deadline = undefined;
      ctx.memory.remove("cupNext");
      draw();
      syncClass();
    } else if (name === "again") {
      unhold();
      mode = null;
      host?.backToLobby();
    } else if (name === "showall") {
      showAll = !showAll;
      draw();
    } else if (name === "copy") {
      const link = host?.joinLink(location.origin) ?? "";
      const done = (ok: boolean) => {
        copied = ok;
        copyFailed = !ok;
        ctx.announce(ui(ok ? "linkCopied" : "copyFail"));
        draw();
      };
      // A browser with no clipboard at all rejects here too, rather than leaving the press unanswered.
      void Promise.resolve()
        .then(() => navigator.clipboard.writeText(link))
        .then(
          () => done(true),
          () => done(false),
        );
    } else if (name === "close") {
      ask(
        word("Close the arena? It ends for everyone.", "Bezárod az arénát? Mindenkinek véget ér."),
        ui("endArena"),
        word("Keep it open", "Maradjon nyitva"),
        () => {
          stopped = true;
          void (host?.endRoom() ?? Promise.resolve()).then(() => {
            // Forgotten after leaving, which saves the setup one last time; the next arena starts fresh.
            ctx.go(homeScreen);
            ctx.memory.remove("hostSnapshot");
            ctx.memory.remove("hostSetup");
          });
        },
      );
    } else if (name === "retry") void open();
    else if (name === "home") ctx.go(homeScreen);
  }
  return {
    keepsIdentity: true,
    busy: () => !host?.replaced && (hs?.phase === "countdown" || hs?.phase === "round"),
    render() {
      drawn = "";
      draw();
      syncLink();
    },
    act,
    keydown(ev) {
      if (!draft) return;
      if (
        ev.key === "Escape" &&
        ev.target instanceof Element &&
        ev.target.matches("[data-picker] button, [data-pick]")
      ) {
        ev.preventDefault();
        closePicker();
        return;
      }
      const act = pickerKey(ev);
      if (act) browse(pickerStep(catalog.host, draft, act));
    },
    input(ev) {
      const el = ev.target as HTMLInputElement;
      if (draft && el.matches("[data-pick]")) browse(el.value as GameKey);
      else if (el.dataset.set) {
        const k = el.dataset.set;
        if (k === "source") {
          setup.source = el.value === "printed" ? "printed" : "generated";
          // The printed deck is fetched as soon as it is chosen.
          if (setup.source === "printed") preload(game);
        } else if (k === "pack") setup.pack = el.value;
        else if (k === "seating") setup.seating = el.value === "level" ? "level" : "random";
        else if (k === "colour") setup.colour = el.value;
        else if (k === "mission") setup.mission = el.value;
        else if (k === "minutes")
          setup[game === TEAMS_ONLY ? "tugMinutes" : "minutes"] = Number(el.value);
        else if (k === "tableSize") setup.tableSize = Number(el.value);
        else if (k === "play") setup.play = el.value === "teams" ? "teams" : "tables";
        else if (k === "teams") setup.teams = Number(el.value);
        else if (k === "turn") setup.turn = Number(el.value);
        else if (k === "deck") setup.deck = Number(el.value);
        draw();
      } else if (el.matches("[data-negatives]")) {
        negatives = el.checked;
        draw();
      } else if (el.dataset.flag) {
        if (el.dataset.flag === "powers") setup.powers = el.checked;
        else if (el.dataset.flag === "hostCheck") setup.hostCheck = el.checked;
        draw();
      } else if (el.dataset.skill) {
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
      keepSetup();
      syncClass();
      asking?.close();
      ctx.root.removeEventListener("pointerdown", press);
      for (const type of lifts) removeEventListener(type, lift);
      syncLink();
      removeEventListener("pagehide", keep);
      if (timer) clearInterval(timer);
      unsubscribe?.();
      host?.detach();
    },
  };
}
