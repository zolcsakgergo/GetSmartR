import { defaultCatalog } from "@getsmartr/core";
import { createBrowserMemory } from "@getsmartr/memory";
import {
  type Frame,
  HostSession,
  PlayerSession,
  parseJoinFragment,
  type RoundConfig,
  rollIdentity,
} from "@getsmartr/rooms";
import { connector } from "./app/connector.ts";

/**
 * Dev and test harness for study rooms ("Brain Arenas"): the console and the end-to-end tests drive rooms through
 * `window.gsrRooms` without clicking, beside the screens in `app/`, which use the same connector.
 */
let host: HostSession | null = null;
let player: PlayerSession | null = null;
const memory = createBrowserMemory();

/** What this page's kid saw, for tests: when each board arrived and which questions were shown, in order. */
const seen = {
  boardTimes: [] as number[],
  boards: [] as { roundId: number; rows: { id: string; rank: number; score: number }[] }[],
  questions: [] as string[],
};
function watch(p: PlayerSession) {
  let lastBoard: unknown = null;
  let lastQuestion: unknown = null;
  let lastRound = 0;
  p.subscribe((s) => {
    const r = s.round;
    if (r && r.start.roundId !== lastRound) {
      lastRound = r.start.roundId;
      seen.questions = [];
    }
    if (r && r.board !== lastBoard && r.board.length > 0) {
      seen.boardTimes.push(Date.now());
      seen.boards.push({
        roundId: r.start.roundId,
        rows: r.board.map(({ id, rank, score }) => ({ id, rank, score })),
      });
    }
    lastBoard = r?.board ?? null;
    if (r?.question && r.question !== lastQuestion) {
      const { index, skillId, level, answer: _a, timeLimitMs: _t, ...body } = r.question;
      seen.questions.push(JSON.stringify({ index, skillId, level, ...body }));
    }
    lastQuestion = r?.question ?? null;
  });
}

const clean = <T>(v: T): T => JSON.parse(JSON.stringify(v));

export const gsrRooms = {
  /** Opens a room and returns what a teacher would share: the code and the QR link. */
  async host() {
    host = await HostSession.create({ connector: connector(), memory });
    return { code: host.code, link: host.joinLink(location.origin) };
  },
  /** After a reload: takes the room back if the relay still holds it. */
  async resume() {
    host = await HostSession.resume({ connector: connector(), memory });
    return host ? { code: host.code, link: host.joinLink(location.origin) } : null;
  },
  /** Joins from a link fragment (key included) or a typed code. */
  async join(input: {
    code: string;
    roomKey?: string;
    locale?: "en" | "hu";
    identity?: { nickname: string; avatar: string };
  }) {
    player = await PlayerSession.join({ connector: connector(), memory, ...input });
    watch(player);
    return player.current.nickname;
  },
  /** Joins from this page's own #/join/CODE/KEY fragment, as scanning the QR code would. */
  async joinFromFragment() {
    const parsed = parseJoinFragment(location.hash);
    if (!parsed) throw new Error("No join link in this page");
    return gsrRooms.join(parsed);
  },
  /** What the reroll button would show in a language. */
  roll: (locale: "en" | "hu") => rollIdentity(locale),
  hostState: () => (host ? clean(host.current) : null),
  playerState: () => (player ? clean({ ...player.current }) : null),
  admitAll: () => host?.admitAll(),
  startRound: (config: RoundConfig, countdownMs?: number) => host?.startRound(config, countdownMs),
  setStandings: (standings: "scores" | "placement") => host?.setStandings(standings),
  backToLobby: () => host?.backToLobby(),
  endRoom: () => host?.endRoom(),
  /** A move in a hosted game; the host judges it and sends this kid's own view back. */
  act: (action: Record<string, unknown>) => player?.act(action),
  leave: () => player?.leave(),
  /** Whether this kid's own key opens a captured frame; privacy tests use it to show another kid's frame stays shut. */
  canOpen: (frame: Frame) => player?.canOpen(frame) ?? false,
  react: (kind: "clap" | "thumbsup" | "star" | "heart" | "laugh") => player?.react(kind),
  /** Answers the current question correctly (or not), for test drivers that stand in for a kid. */
  answerCurrent(right = true) {
    const q = player?.current.round?.question;
    if (!player || !q || !player.current.round?.started) return false;
    const a = q.answer;
    const value =
      a.kind === "number"
        ? a.value
        : a.kind === "choice"
          ? a.correct
          : a.kind === "truefalse"
            ? a.value
            : 0;
    player.answer(right ? value : typeof value === "number" ? value + 1 : false);
    return true;
  },
  seen: () => clean(seen),
  skills: () => defaultCatalog.skills.map((s) => s.id),
};

Object.assign(window, { gsrRooms });
