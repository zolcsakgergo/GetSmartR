import { type Catalog, defaultCatalog, type Locale, newLearner } from "@getsmartr/core";
import type { BrowserMemory } from "@getsmartr/memory";
import { generateRoomCode, normalizeRoomCode, randomToken } from "./codes.ts";
import { type HostedGameId, isHosted, loadDeck, loadGame } from "./games/index.ts";
import {
  currentBoard,
  currentLobby,
  forKid,
  type HostContext,
  type HostEffect,
  type HostEvent,
  type HostSnapshot,
  type HostState,
  hostReduce,
  newHostState,
  type RoundConfig,
  restoreHost,
  snapshotHost,
} from "./host.ts";
import type { CloseReason } from "./hub.ts";
import type { Levels } from "./levels.ts";
import { rollIdentity } from "./names.ts";
import {
  newPlayerState,
  type PlayerEffect,
  type PlayerEvent,
  type PlayerState,
  playerReduce,
} from "./player.ts";
import {
  type BoardRow,
  BROADCAST,
  HOST_SEND_BUDGET,
  HOST_SLOT,
  type HostMsg,
  MAX_PLAYERS,
  type PlayerMsg,
  parseHostMsg,
  parsePlayerMsg,
  type Reaction,
} from "./protocol.ts";
import {
  Counter,
  deriveKxKey,
  exportKey,
  generateKx,
  generateRoomKey,
  importKey,
  type KeyKind,
  type KxKeyPair,
  open,
  ReplayGuard,
  restoreKx,
  seal,
} from "./seal.ts";
import { ConnectError, type Frame, type RoomConnector, type RoomLink } from "./transport.ts";

/** The effectful shells around the pure reducers: sealing, transports, the clock and tab memory. */

export interface Clock {
  now(): number;
}
const LINK_PROOF = "link";
/** A device clock that moves this far against the page's own steady one has been set, not merely read unevenly. */
const CLOCK_JUMP_MS = 250;
const systemClock: Clock = { now: () => Date.now() };

type Listener<S> = (state: S) => void;

export interface StoredHostRoom {
  v: 1;
  code: string;
  hostToken: string;
  roomKey: string;
  kxPriv: JsonWebKey;
  snapshot: HostSnapshot;
}

export interface HostOptions {
  connector: RoomConnector;
  catalog?: Catalog;
  memory?: BrowserMemory;
  clock?: Clock;
  tickMs?: number;
  /** Pause between reconnect attempts; tests shorten it. */
  retryMs?: number;
  /** Shows the wait for what a saved round needs, and may ask for it again. */
  wait?: <T>(game: HostedGameId, get: () => Promise<T>) => Promise<T>;
}

const PERSIST_GAP_MS = 300;
const REPLAY_GAP_MS = 60;
/** Reactions go out as one frame per second, however many kids clapped. */
const REACTION_GAP_MS = 1000;
/** How long a returned link waits for the pages it finds to greet: a silent one must not hold the class. */
const SETTLE_MS = 3000;

/** Roster changes within this window go out as one roster, since every roster is sealed once per kid. */
const LOBBY_COALESCE_MS = 150;

async function loadFor(id: HostedGameId, settings: RoundConfig["settings"]) {
  const [driver, deck] = await Promise.all([
    loadGame(id),
    settings?.source === "printed" ? loadDeck(id) : undefined,
  ]);
  return {
    games: { [id]: driver } as HostContext["games"],
    ...(deck === undefined ? {} : { decks: { [id]: deck } as HostContext["decks"] }),
  };
}

export class HostSession {
  #state: HostState;
  readonly #listeners = new Set<Listener<HostState>>();
  // Members marked `private`, not `#`, here and in PlayerSession are ones the tests read or swap from outside.
  private readonly ctx: HostContext;
  readonly #guard = new ReplayGuard();
  readonly #counter = new Counter();
  /** Every seat's own key, agreed with the host by ECDH when the kid joined; nothing private is sealed under any other. */
  private readonly pairwise = new Map<number, { key: CryptoKey; pub: string }>();
  private queue: Promise<void> = Promise.resolve();
  #startToken = 0;
  /**
   * The game named to the class. `pages` holds, for each seat that has answered its numbered start, the key of the
   * connection that is ready, or "" while that page is still fetching.
   */
  private named: {
    gameId: RoundConfig["gameId"];
    n: number;
    course: number | undefined;
    pages: Map<number, string>;
  } | null = null;
  #starts = 0;
  /** How often the link has dropped. */
  #drops = 0;
  /** Seats the relay showed taken that have not greeted since the link came back, and what ends the wait for them. */
  #unheard = new Set<number>();
  #heard: (() => void) | undefined;
  readonly #sentAt: number[] = [];
  #persistedAt = 0;
  #lobbyTimer: ReturnType<typeof setTimeout> | null = null;
  #reactions: { id: string; kind: Reaction }[] = [];
  #reactionsSentAt = 0;
  #reactionTimer: ReturnType<typeof setTimeout> | null = null;
  #persistTimer: ReturnType<typeof setTimeout> | null = null;
  #timer: ReturnType<typeof setInterval> | null = null;
  #closedLocally = false;
  /** The relay link is down and being taken back. */
  linkDown = false;
  /** Another tab took the arena over; this page no longer runs it. */
  replaced = false;
  /** The room went while the link was down, so it was not the teacher who closed it. */
  lost = false;

  #link: RoomLink;
  readonly #roomKey: CryptoKey;
  readonly #kx: KxKeyPair;
  readonly #hostToken: string;
  private constructor(
    state: HostState,
    link: RoomLink,
    roomKey: CryptoKey,
    readonly roomKeyText: string,
    kx: KxKeyPair,
    hostToken: string,
    private readonly opts: HostOptions,
    loaded?: Pick<HostContext, "games" | "decks">,
  ) {
    this.#link = link;
    this.#roomKey = roomKey;
    this.#kx = kx;
    this.#hostToken = hostToken;
    this.#state = state;
    this.ctx = { catalog: opts.catalog ?? defaultCatalog, ...loaded };
    this.#attach(link);
    this.#timer = setInterval(
      () => this.#dispatch({ type: "tick", now: this.#now() }),
      opts.tickMs ?? 250,
    );
  }

  /** Opens a new room under a fresh random code. */
  static async create(opts: HostOptions): Promise<HostSession> {
    const roomKey = await generateRoomKey();
    const kx = await generateKx();
    const hostToken = randomToken(16);
    for (let attempt = 0; ; attempt++) {
      const code = generateRoomCode();
      try {
        const link = await opts.connector.claim(code, hostToken, kx.pub);
        const session = new HostSession(
          newHostState(code),
          link,
          roomKey,
          await exportKey(roomKey),
          kx,
          hostToken,
          opts,
        );
        session.run({ type: "persist" });
        return session;
      } catch (e) {
        if (!(e instanceof ConnectError && e.reason === "taken") || attempt >= 5) throw e;
      }
    }
  }

  /** Takes back the room saved in this tab. Returns null when there is nothing to resume or the room is gone. */
  static async resume(opts: HostOptions): Promise<HostSession | null> {
    const saved = opts.memory?.get("hostSnapshot") as StoredHostRoom | undefined;
    if (saved?.v !== 1) return null;
    const roomKey = await importKey(saved.roomKey);
    const kx = await restoreKx(saved.kxPriv);
    if (!roomKey || !kx) return null;
    // Before the claim: a download that fails must not leave this page holding the room.
    const ctx: HostContext = { catalog: opts.catalog ?? defaultCatalog };
    const config = saved.snapshot.state.round?.config;
    if (config && isHosted(config.gameId)) {
      const { gameId, settings } = config;
      const get = () => loadFor(gameId, settings);
      Object.assign(ctx, await (opts.wait?.(gameId, get) ?? get()));
    }
    try {
      const link = await opts.connector.claim(saved.code, saved.hostToken, kx.pub, true);
      return new HostSession(
        restoreHost(saved.snapshot, ctx, (opts.clock ?? systemClock).now()),
        link,
        roomKey,
        saved.roomKey,
        kx,
        saved.hostToken,
        opts,
        ctx,
      );
    } catch (e) {
      if (e instanceof ConnectError && e.reason !== "unreachable") {
        opts.memory?.remove("hostSnapshot");
        return null;
      }
      throw e;
    }
  }

  get code(): string {
    return this.#state.code;
  }
  get current(): HostState {
    return this.#state;
  }
  /** The live board for either kind of round; a table round needs the loaded game, so the session supplies it. */
  get board(): BoardRow[] {
    return currentBoard(this.#state, this.ctx);
  }
  subscribe(fn: Listener<HostState>): () => void {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  }
  /** The link a QR code carries. The key sits after #, which browsers never send to any server. */
  joinLink(origin: string): string {
    return `${origin}/#/join/${this.#state.code}/${this.roomKeyText}`;
  }

  #now(): number {
    return (this.opts.clock ?? systemClock).now();
  }

  admit = (id: string) => this.#dispatch({ type: "admit", id, now: this.#now() });
  admitAll = () => this.#dispatch({ type: "admitAll", now: this.#now() });
  decline = (id: string) => this.#dispatch({ type: "decline", id, now: this.#now() });
  setLocked = (locked: boolean) => this.#dispatch({ type: "setLocked", locked });
  setAutoAdmit = (on: boolean) => this.#dispatch({ type: "setAutoAdmit", on });
  /**
   * A game that runs on the host loads its code first, which takes a moment the first time. The start then waits until
   * nothing is ahead of it, and only then asks `seating` who the round is for; null means no round.
   */
  startRound = async (
    config: RoundConfig,
    countdownMs?: number,
    seating: () => { config: RoundConfig; only?: readonly string[] | undefined } | null = () => ({
      config,
    }),
  ): Promise<void> => {
    const token = ++this.#startToken;
    await this.load(config);
    // Everything queued applied and sent, no roster about to go, and room left in the send allowance to tell every seat
    // the count at once. Waiting outside the queue lets what arrives meanwhile be read first.
    for (;;) {
      const tail = this.queue;
      await tail;
      // A later start or a dropped link superseded this one, or this page has stopped running the arena: a round dealt
      // now would be saved where nobody sees it.
      if (token !== this.#startToken || this.#closedLocally) return;
      const full = this.#sentAt.at(Math.min(this.pairwise.size - HOST_SEND_BUDGET, 0) - 1) ?? 0;
      const wait = full + 1000 - Date.now();
      if (tail === this.queue && !this.#lobbyTimer && wait <= 0) break;
      await new Promise((r) => setTimeout(r, Math.max(wait, 0)));
    }
    const seated = seating();
    if (!seated) return;
    this.named = null;
    this.#dispatch({
      type: "start",
      ...seated,
      seed: randomToken(8),
      now: this.#now(),
      countdownMs,
    });
  };
  /** The host's own move for a kid, such as the HQ check that lets a Detectives mission count. */
  hostAction = (id: string) => this.#dispatch({ type: "hostAction", id, now: this.#now() });
  stopRound = () => this.#dispatch({ type: "stop" });
  setStandings = (standings: HostState["standings"]) =>
    this.#dispatch({ type: "setStandings", standings });

  /**
   * Has every child's page fetch a game. With `wait` this numbers a start, and `ready` names who has answered it.
   */
  prepare(gameId: RoundConfig["gameId"], wait = false, course?: number): void {
    this.named = { gameId, course, n: wait ? ++this.#starts : 0, pages: new Map() };
    this.#fanOut(this.#asked());
  }
  #asked(): HostMsg {
    const { gameId, n, course } = this.named as NonNullable<HostSession["named"]>;
    return { type: "prepare", gameId, n, course };
  }
  /**
   * Where a kid's page stands on the numbered start: ready over the connection they are on, still fetching, or with no
   * answer yet.
   */
  ready(id: string): boolean | undefined {
    const slot = this.#state.players[id]?.slot as number;
    const pub = this.named?.pages.get(slot);
    return pub === undefined ? undefined : pub === this.pairwise.get(slot)?.pub;
  }
  /** Loads what starting a round needs on the host, so that the start itself waits on nothing. */
  async load({ gameId, settings }: Pick<RoundConfig, "gameId" | "settings">): Promise<void> {
    if (!isHosted(gameId)) return;
    // Loads before merging, so two loads in flight never overwrite each other's drivers.
    const loaded = await loadFor(gameId, settings);
    this.ctx.games = { ...this.ctx.games, ...loaded.games };
    if (loaded.decks) this.ctx.decks = { ...this.ctx.decks, ...loaded.decks };
  }
  backToLobby = () => {
    // A start still loading its code would otherwise begin a round in the lobby just returned to.
    this.#startToken++;
    this.named = null;
    this.#dispatch({ type: "toLobby", now: this.#now() });
  };

  async endRoom(): Promise<void> {
    this.#dispatch({ type: "close", reason: "host-ended" });
    await this.queue;
  }

  /** The page is going away but the room is not over: let go of the relay and keep the tab's snapshot for a resume. */
  detach(): void {
    this.#stop();
    this.#link.close();
  }

  /** Resolves when everything queued so far has been sealed and sent. */
  async flush(): Promise<void> {
    await this.queue;
  }

  #attach(link: RoomLink): void {
    this.#link = link;
    // A link that dropped may still have news in the queue, about seats as they were.
    const drops = this.#drops;
    const current = () => drops === this.#drops;
    link.listen({
      frame: (f) => {
        // Read before the queue, which a whole class being let in holds up for seconds.
        const arrivedAt = this.#now();
        void this.#enqueue(async () => {
          if (current()) await this.#onFrame(f, arrivedAt, current);
        });
      },
      peer: (slot, up) =>
        void this.#enqueue(async () => {
          if (current()) this.#peer(slot, up);
        }),
      closed: (reason) => {
        if (!current()) return;
        if (reason === "dropped" && !this.#closedLocally) return void this.#reconnect();
        this.#stop();
        // Another tab holds the arena now: claiming it again would take it back and forth between the two.
        if (reason === "replaced") {
          this.replaced = true;
          return this.#setLinkDown(false);
        }
        this.#dispatch({
          type: "close",
          reason: reason === "dropped" ? "host-ended" : (reason as "time-limit" | "host-ended"),
        });
      },
    });
  }

  #peer(slot: number, up: boolean): void {
    if (up) this.#guard.forget(slot);
    else {
      this.pairwise.delete(slot);
      this.#greeted(slot);
    }
    // The next kid on this seat, or this one after a reload, has its own answer to give.
    this.named?.pages.delete(slot);
    this.#dispatch({ type: "peer", slot, up, now: this.#now() });
  }

  #greeted(slot: number): void {
    this.#unheard.delete(slot);
    if (!this.#unheard.size) this.#heard?.();
  }

  /** Tries for as long as it takes: only the relay can say that the room is gone. */
  async #reconnect(): Promise<void> {
    // Forgotten whole, before any seat is looked at again: a start must not go on a half-read roster. The start takes a
    // new number, so that an answer still on its way from the dropped link counts for nothing.
    if (this.named)
      this.named = { ...this.named, n: this.named.n && ++this.#starts, pages: new Map() };
    this.#startToken++;
    const drop = ++this.#drops;
    this.#setLinkDown(true);
    for (let attempt = 0; !this.#closedLocally; attempt++) {
      await new Promise((r) =>
        setTimeout(r, this.opts.retryMs ?? Math.min(500 * 2 ** attempt, 5000)),
      );
      try {
        const link = await this.opts.connector.claim(
          this.#state.code,
          this.#hostToken,
          this.#kx.pub,
          true,
        );
        if (this.#closedLocally) return link.close();
        // Seats changed hands unseen while the link was down: a kid on a slot another one held starts their count
        // again, and one whose slot is empty is away.
        this.#attach(link);
        // Seats are numbered from 1, after the host's own.
        for (let slot = 1; slot <= MAX_PLAYERS; slot++) this.#peer(slot, link.peers.includes(slot));
        this.#unheard = new Set(link.peers.filter((slot) => slot !== HOST_SLOT));
        // Readiness from before the drop was just cleared, so the pages still here are asked again.
        if (this.named) this.#fanOut(this.#asked());
        // Only its greeting says who sits in a seat: nothing starts until each has, or has had the time to.
        await new Promise<void>((done) => {
          this.#heard = done;
          if (!this.#unheard.size) done();
          else setTimeout(done, SETTLE_MS);
        });
        // The last greeting is still being acted on.
        await this.queue;
        // Dropped again meanwhile: that drop's own return says when.
        if (drop === this.#drops) this.#setLinkDown(false);
        return;
      } catch (e) {
        if (e instanceof ConnectError && e.reason !== "unreachable") break;
      }
    }
    if (this.#closedLocally) return;
    this.lost = true;
    this.#stop();
    this.#dispatch({ type: "close", reason: "host-ended" });
  }

  #setLinkDown(down: boolean): void {
    this.linkDown = down;
    for (const l of this.#listeners) l(this.#state);
  }

  #stop(): void {
    this.#closedLocally = true;
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
    if (this.#persistTimer) this.#persistNow();
    if (this.#lobbyTimer) clearTimeout(this.#lobbyTimer);
    this.#lobbyTimer = null;
    if (this.#reactionTimer) clearTimeout(this.#reactionTimer);
    this.#reactionTimer = null;
  }

  #enqueue(job: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(job).catch(() => {});
    return this.queue;
  }

  #dispatch(event: HostEvent): void {
    const step = hostReduce(this.#state, event, this.ctx);
    // A ping changes only a kid's round trip, which no page draws.
    const changed = event.type !== "ping" && step.state !== this.#state;
    this.#state = step.state;
    for (const effect of step.effects) this.run(effect);
    if (changed) for (const l of this.#listeners) l(this.#state);
  }

  /**
   * Every accepted answer asks for a save so a reload loses almost nothing, but writing the whole room forty
   * times a second would be wasteful: save at once, then at most every PERSIST_GAP_MS with the latest state.
   */
  #persistSoon(): void {
    const gap = PERSIST_GAP_MS - (Date.now() - this.#persistedAt);
    if (gap <= 0) this.#persistNow();
    else this.#persistTimer ??= setTimeout(() => this.#persistNow(), gap);
  }

  /** Writes a save still waiting on its gap at once, for a page about to be reloaded or closed. */
  saveNow(): void {
    if (this.#persistTimer) this.#persistNow();
  }

  #persistNow(): void {
    if (this.#persistTimer) clearTimeout(this.#persistTimer);
    this.#persistTimer = null;
    this.#persistedAt = Date.now();
    if (this.#state.phase === "closed") return;
    this.opts.memory?.set("hostSnapshot", {
      v: 1,
      code: this.#state.code,
      hostToken: this.#hostToken,
      roomKey: this.roomKeyText,
      kxPriv: this.#kx.privJwk,
      snapshot: snapshotHost(this.#state),
    } satisfies StoredHostRoom);
  }

  private run(effect: HostEffect): void {
    if (effect.type === "persist") {
      this.#persistSoon();
    } else if (effect.type === "reaction") {
      this.#reactions.push({ id: effect.id, kind: effect.kind });
      const wait = REACTION_GAP_MS - (Date.now() - this.#reactionsSentAt);
      if (wait <= 0) this.#flushReactions();
      else this.#reactionTimer ??= setTimeout(() => this.#flushReactions(), wait);
    } else if (effect.type === "endRoom") {
      if (this.#persistTimer) clearTimeout(this.#persistTimer);
      this.#persistTimer = null;
      void this.#enqueue(async () => {
        this.#stop();
        this.#link.endRoom();
        const saved = this.opts.memory?.get("hostSnapshot") as StoredHostRoom | undefined;
        if (saved?.code === this.#state.code && saved.hostToken === this.#hostToken)
          this.opts.memory?.remove("hostSnapshot");
      });
    } else if (effect.to === "all" && effect.msg.type === "lobby" && !effect.msg.restart) {
      this.#lobbyTimer ??= setTimeout(() => {
        this.#lobbyTimer = null;
        if (this.#state.phase !== "closed") this.#fanOut(currentLobby(this.#state));
      }, LOBBY_COALESCE_MS);
    } else if (effect.to === "all") {
      this.#fanOut(effect.msg);
    } else {
      const slot = effect.to as number;
      const bound = this.pairwise.get(slot);
      void this.#enqueue(() => this.#sendTo(slot, effect.msg, bound));
      // A kid let in, or back, hears which game is on its way.
      if (effect.msg.type === "welcome" && this.named) {
        const asked = this.#asked();
        void this.#enqueue(() => this.#sendTo(slot, asked, bound));
      }
    }
  }

  #flushReactions(): void {
    if (this.#reactionTimer) clearTimeout(this.#reactionTimer);
    this.#reactionTimer = null;
    this.#reactionsSentAt = Date.now();
    const items = this.#reactions.splice(0, MAX_PLAYERS);
    if (items.length > 0 && this.#state.phase !== "closed")
      this.#fanOut({ type: "reactions", items });
  }

  #fanOut(message: HostMsg): void {
    // A roster still waiting out its delay would otherwise arrive after a message that was caused later.
    if (this.#lobbyTimer && message.type !== "lobby") {
      clearTimeout(this.#lobbyTimer);
      this.#lobbyTimer = null;
      this.#fanOut(currentLobby(this.#state));
    }
    const recipients = Object.values(this.#state.players).filter(
      (p) => p.admitted && p.slot !== null,
    );
    for (const recipient of recipients) {
      const slot = recipient.slot as number;
      let msg = message;
      // A kid left out of a start waits for the next one, and is told a round is running.
      if (msg.type === "roundStart" && !this.#state.round?.participants.includes(recipient.id))
        msg = currentLobby(this.#state);
      if (msg.type === "roundStart") {
        const own = msg.playerLevels?.[recipient.id];
        msg = { ...msg, playerLevels: own ? { [recipient.id]: own } : {} };
      } else if (msg.type === "roundEnd") msg = forKid(msg, recipient.id);
      const bound = this.pairwise.get(slot);
      void this.#enqueue(async () => {
        const current = this.#state.players[recipient.id];
        if (current?.admitted && current.slot === slot) await this.#sendTo(slot, msg, bound);
      });
    }
  }

  /**
   * Admitting a whole class sends a welcome and a roster to every kid at once; spreading the frames keeps the host
   * under the relay's per-socket allowance instead of being disconnected for exceeding it.
   */
  async #paceSend(): Promise<void> {
    for (;;) {
      const now = Date.now();
      while (this.#sentAt.length > 0 && now - (this.#sentAt[0] as number) >= 1000)
        this.#sentAt.shift();
      if (this.#sentAt.length < HOST_SEND_BUDGET) break;
      await new Promise((resolve) =>
        setTimeout(resolve, 1000 - (now - (this.#sentAt[0] as number))),
      );
    }
    this.#sentAt.push(Date.now());
  }

  /**
   * Private to the connection it was made for: `bound` is the key exchange that held this slot when the message was
   * queued. A slot a different kid has taken since, or one that dropped, has another entry or none, and the message is
   * dropped rather than sealed under whatever key the slot holds now.
   */
  async #sendTo(
    to: number,
    msg: HostMsg,
    bound: { key: CryptoKey; pub: string } | undefined,
  ): Promise<void> {
    const pw = this.pairwise.get(to);
    if (!pw || pw !== bound) return;
    await this.#paceSend();
    let out: HostMsg = msg.type === "welcome" ? { ...msg, roomKey: this.roomKeyText } : msg;
    if (out.type === "pong") out = { ...out, heldMs: Math.max(0, this.#now() - out.hostNow) };
    const ct = await seal(pw.key, { to, from: HOST_SLOT, k: "p" }, this.#counter.next(), out);
    if (this.pairwise.get(to) !== bound) return;
    this.#link.send({ to, k: "p", ct });
  }

  async #holdsRoomKey(from: number, proof: string): Promise<boolean> {
    const sealed = await open(this.#roomKey, { to: HOST_SLOT, from, k: "r" }, proof);
    return sealed?.m === LINK_PROOF;
  }

  async #onFrame(f: Frame, arrivedAt: number, current: () => boolean): Promise<void> {
    if (f.to !== HOST_SLOT || f.from === HOST_SLOT) return;
    // A kid speaks only under their own key: a frame sealed under the shared room key proves nothing about who sent it.
    if (f.k !== "p" || !f.pub) return;
    let key: CryptoKey | null;
    const known = this.pairwise.get(f.from);
    if (known && known.pub === f.pub) key = known.key;
    else {
      key = await deriveKxKey(this.#kx.priv, this.#kx.pub, f.pub, this.#kx.pub);
      if (key) this.pairwise.set(f.from, { key, pub: f.pub });
    }
    if (!key) return;
    const sealed = await open(key, { to: f.to, from: f.from, k: f.k }, f.ct);
    // The link can drop while a frame is being read, and what it said is then about seats as they were.
    if (!current() || !sealed || !this.#guard.accept(f.from, sealed.c)) return;
    const msg = parsePlayerMsg(sealed.m);
    if (!msg) return;
    const now = msg.type === "ping" ? arrivedAt : this.#now();
    switch (msg.type) {
      case "hello": {
        this.#greeted(f.from);
        const proven = msg.proof === undefined || (await this.#holdsRoomKey(f.from, msg.proof));
        if (!current()) return;
        // The host sees no knock from a damaged link; the kid is told, or their page would wait for ever.
        if (!proven)
          return this.#sendTo(
            f.from,
            { type: "denied", reason: "link" },
            this.pairwise.get(f.from),
          );
        return this.#dispatch({ type: "knock", slot: f.from, hello: msg, now });
      }
      case "ready":
        if (msg.n !== this.named?.n) return;
        this.named.pages.set(f.from, msg.wait ? "" : f.pub);
        for (const l of this.#listeners) l(this.#state);
        return;
      case "answer":
        return this.#dispatch({ type: "answer", slot: f.from, msg, now });
      case "action":
        return this.#dispatch({ type: "action", slot: f.from, msg, now });
      case "ping":
        return this.#dispatch({ type: "ping", slot: f.from, id: msg.id, rttMs: msg.rttMs, now });
      case "react":
        return this.#dispatch({ type: "react", slot: f.from, kind: msg.kind, now });
    }
  }
}

export interface JoinOptions {
  connector: RoomConnector;
  /** Typed code or link code, any case. */
  code: string;
  /** The key from the link's fragment, which the kid proves to the host in their hello; a wrong key is dropped before the host sees a knock. Admission stays the host's either way. */
  roomKey?: string;
  locale?: Locale;
  /** The name and avatar to knock with, from the preview the kid rerolled. Without them: this tab's saved ones, else new ones. */
  identity?: { nickname: string; avatar: string };
  catalog?: Catalog;
  memory?: BrowserMemory;
  clock?: Clock;
  /** Starting levels, if this tab already knows the kid's level. */
  levels?: Levels;
  /** Pause between reconnect attempts; tests shorten it. */
  retryMs?: number;
  /** Fetches what `gameId` needs; a kid with `n` set is waited for until this resolves. */
  prepare?: (gameId: RoundConfig["gameId"], n: number, course?: number) => Promise<unknown>;
}

export class PlayerSession {
  private state: PlayerState;
  readonly #listeners = new Set<Listener<PlayerState>>();
  readonly #ctx: { catalog: Catalog };
  readonly #guard = new ReplayGuard();
  readonly #counter = new Counter();
  #key: CryptoKey | null = null;
  #kx: KxKeyPair | null = null;
  private pairKey: CryptoKey | null = null;
  private link!: RoomLink;
  #queue: Promise<void> = Promise.resolve();
  #timer: ReturnType<typeof setInterval> | null = null;
  #leaving = false;
  /** How far the device clock was ahead of the page's steady one at the last event. */
  #lead: number;
  readonly code: string;

  readonly #opts: JoinOptions;
  private constructor(opts: JoinOptions, code: string, state: PlayerState) {
    this.#opts = opts;
    this.state = state;
    this.code = code;
    this.#lead = this.#now() - performance.now();
    this.#ctx = { catalog: opts.catalog ?? defaultCatalog };
  }

  static async join(opts: JoinOptions): Promise<PlayerSession> {
    const code = normalizeRoomCode(opts.code);
    if (!code) throw new ConnectError("no-room");
    const memory = opts.memory;
    const locale = opts.locale ?? "en";
    const [savedCode, token] = memory?.get("rejoinToken")?.split(".") ?? [];
    const fresh = rollIdentity(locale);
    const identity = {
      nickname:
        opts.identity?.nickname ?? (memory?.get("name") as string | undefined) ?? fresh.nickname,
      avatar:
        opts.identity?.avatar ?? (memory?.get("avatar") as string | undefined) ?? fresh.avatar,
      token: savedCode === code && token ? token : randomToken(16),
      levels: opts.levels ?? {},
    };
    const session = new PlayerSession(opts, code, newPlayerState(identity));
    if (opts.roomKey) {
      session.#key = await importKey(opts.roomKey);
      if (!session.#key) throw new ConnectError("no-room");
    }
    await session.#connect();
    if (session.state.phase !== "ended")
      session.#timer = setInterval(
        () => session.#dispatch({ type: "tick", now: session.#now() }),
        100,
      );
    return session;
  }

  get current(): PlayerState {
    return this.state;
  }
  subscribe(fn: Listener<PlayerState>): () => void {
    this.#listeners.add(fn);
    return () => this.#listeners.delete(fn);
  }
  #now(): number {
    return (this.#opts.clock ?? systemClock).now();
  }

  answer(
    value: Parameters<typeof playerReduce>[1] extends infer E
      ? E extends { type: "answer"; value: infer V }
        ? V
        : never
      : never,
  ): void {
    this.#dispatch({ type: "answer", value, now: this.#now() });
  }
  /** A move in a hosted game, as the game's own action shape, for example `{ kind: "roll" }`. */
  act(action: Record<string, unknown>): void {
    this.#dispatch({ type: "act", action, now: this.#now() });
  }
  /** Whether this kid's own key opens a frame, which tests use to show a frame is not meant for another kid. */
  async canOpen(f: Frame): Promise<boolean> {
    const key = f.k === "p" ? this.pairKey : this.#key;
    return key !== null && (await open(key, { to: f.to, from: f.from, k: f.k }, f.ct)) !== null;
  }
  react(kind: "clap" | "thumbsup" | "star" | "heart" | "laugh"): void {
    this.#dispatch({ type: "react", kind });
  }
  async flush(): Promise<void> {
    await this.#queue;
  }
  leave(): void {
    this.#dispatch({ type: "leave" });
  }

  /** The page moved on without leaving: let go of the relay and keep the token, so the kid can come back. */
  detach(): void {
    this.#halt();
    this.link.close();
  }

  #halt(): void {
    this.#leaving = true;
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
  }

  async #connect(): Promise<void> {
    const link = await this.#opts.connector.join(this.code);
    // Detached while this was connecting: keep no socket open.
    if (this.#leaving) return link.close();
    this.link = link;
    // Every join, by link or by typed code, agrees a key of this kid's own with the host.
    if (!link.hostPub) throw new ConnectError("no-room");
    this.#kx = await generateKx();
    this.pairKey = await deriveKxKey(this.#kx.priv, this.#kx.pub, link.hostPub, link.hostPub);
    // Ahead of the events held for the listener, which are newer than the greeting's list of who is here.
    this.#dispatch({ type: "linkUp", away: !link.peers.includes(HOST_SLOT), now: this.#now() });
    link.listen({
      frame: (f) => void this.#enqueue(() => this.#onFrame(f)),
      peer: (slot, up) => {
        if (slot === HOST_SLOT && up) this.#guard.forget(slot);
        this.#dispatch({ type: "peer", slot, up });
      },
      closed: (reason) => {
        if (reason === "dropped" && !this.#leaving) return void this.#reconnect();
        this.#dispatch({
          type: "host",
          msg: {
            type: "closed",
            // Only the host's seat is ever replaced.
            reason: reason === "dropped" ? "host-gone" : (reason as CloseReason),
          },
          now: this.#now(),
        });
      },
    });
  }

  async #reconnect(): Promise<void> {
    this.#dispatch({ type: "linkDown" });
    // A kid's own network may be gone for any length of time; only the relay can say that the room is.
    for (let attempt = 0; !this.#leaving; attempt++) {
      await new Promise((r) =>
        setTimeout(r, this.#opts.retryMs ?? Math.min(500 * 2 ** attempt, 5000)),
      );
      try {
        await this.#connect();
        return;
      } catch (e) {
        // A full room may only be holding this kid's own dead socket for a while.
        if (e instanceof ConnectError && e.reason !== "unreachable" && e.reason !== "full") break;
      }
    }
    if (this.#leaving) return;
    this.#dispatch({
      type: "host",
      msg: { type: "closed", reason: "host-gone" },
      now: this.#now(),
    });
  }

  #enqueue(job: () => Promise<void>): Promise<void> {
    this.#queue = this.#queue.then(job).catch(() => {});
    return this.#queue;
  }

  /** Tells the reducer first when the device clock has been set, so no event is judged by a mix of the two. */
  #dispatch(event: PlayerEvent): void {
    const now = this.#now();
    const lead = now - performance.now();
    const by = lead - this.#lead;
    this.#lead = lead;
    // This call finds no further jump, so it goes straight to the reducer.
    if (Math.abs(by) > CLOCK_JUMP_MS) this.#dispatch({ type: "tick", now, by });
    const identityToken = this.state.identity.token;
    const step = playerReduce(this.state, event, this.#ctx);
    const changed = step.state !== this.state;
    this.state = step.state;
    if (this.state.phase === "ended" && !this.#leaving) {
      this.#halt();
      this.#key = null;
      this.pairKey = null;
      this.#kx = null;
      const token = `${this.code}.${identityToken}`;
      if (this.#opts.memory?.get("rejoinToken") === token) {
        // A kid who left on purpose, or plays in another tab, comes back as the same kid; the mark keeps Home from
        // offering the way back.
        if (this.state.endedReason === "left" || this.state.denied === "tab")
          this.#opts.memory.set("rejoinToken", `${token}.left`);
        else this.#opts.memory.remove("rejoinToken");
      }
      this.link.close();
    }
    for (const effect of step.effects) this.#run(effect);
    if (changed) for (const l of this.#listeners) l(this.state);
  }

  #run(effect: PlayerEffect): void {
    if (effect.type === "persist") {
      const m = this.#opts.memory;
      if (!m) return;
      m.set("name", this.state.identity.nickname);
      m.set("avatar", this.state.identity.avatar);
      if (this.state.id) m.set("rejoinToken", `${this.code}.${this.state.identity.token}`);
      return;
    }
    const replay = effect.msg.type === "answer" && effect.msg.replay === true;
    void this.#enqueue(async () => {
      // The relay drops a kid past 20 frames a second, and a long round's replay would otherwise go out at once.
      if (replay) await new Promise((r) => setTimeout(r, REPLAY_GAP_MS));
      await this.#send(effect.msg);
    });
  }

  async #send(msg: PlayerMsg): Promise<void> {
    const slot = this.link.slot;
    if (!this.pairKey || !this.#kx) return;
    const k: KeyKind = "p";
    const out =
      msg.type === "hello" && this.#key
        ? {
            ...msg,
            proof: await seal(
              this.#key,
              { to: HOST_SLOT, from: slot, k: "r" },
              this.#counter.next(),
              LINK_PROOF,
            ),
          }
        : msg;
    const ct = await seal(
      this.pairKey,
      { to: HOST_SLOT, from: slot, k },
      this.#counter.next(),
      out,
    );
    this.link.send({ to: HOST_SLOT, k, pub: this.#kx.pub, ct });
  }

  async #onFrame(f: Frame): Promise<void> {
    if (f.from !== HOST_SLOT || (f.to !== this.link.slot && f.to !== BROADCAST)) return;
    const key = f.k === "p" ? this.pairKey : this.#key;
    if (!key) return;
    const sealed = await open(key, { to: f.to, from: f.from, k: f.k }, f.ct);
    if (!sealed || !this.#guard.accept(f.from, sealed.c)) return;
    const msg = parseHostMsg(sealed.m);
    if (!msg) return;
    if (msg.type === "welcome" && msg.roomKey && this.#key === null) {
      const key2 = await importKey(msg.roomKey);
      if (!key2) return;
      this.#key = key2;
    }
    if (msg.type === "prepare") return this.#prepare(msg.gameId, msg.n, msg.course);
    this.#dispatch({ type: "host", msg, now: this.#now() });
  }

  /** Not awaited by the queue: the frames behind it must not wait for a download. */
  #prepare(gameId: RoundConfig["gameId"], n: number, course?: number): void {
    const { link } = this;
    // An answer belongs to the connection that was asked: after a drop the host asks the new one again.
    const answer = (wait?: true) =>
      void this.#enqueue(async () => {
        if (n && link === this.link) await this.#send({ type: "ready", n, ...(wait && { wait }) });
      });
    // Said at once, so the teacher can tell a slow page from one too old to answer.
    answer(true);
    void Promise.resolve(this.#opts.prepare?.(gameId, n, course)).then(() => answer());
  }
}

export { newLearner };
