import type { CloseReason, Port, Refusal } from "./hub.ts";
import { HOST_SLOT } from "./protocol.ts";
import type { KeyKind } from "./seal.ts";

/** One transport interface, three implementations (relay, in-memory in memory.ts, BroadcastChannel). WebRTC can join behind it later. */

export interface Frame {
  to: number;
  from: number;
  k: KeyKind;
  pub?: string;
  ct: string;
}
export type OutFrame = Omit<Frame, "from">;

export interface LinkListener {
  frame(f: Frame): void;
  /** Another seat came up or went down. Slot 0 is the host. */
  peer(slot: number, up: boolean): void;
  closed(reason: CloseReason | "dropped" | "replaced"): void;
}

export interface RoomLink {
  readonly slot: number;
  readonly hostPub: string | null;
  /** Seats already taken when this link connected. */
  readonly peers: readonly number[];
  send(frame: OutFrame): void;
  /** Host only: end the room for everyone now. */
  endRoom(): void;
  /** Hands over events; frames that arrived earlier are delivered first, in order. */
  listen(listener: LinkListener): void;
  close(): void;
}

export class ConnectError extends Error {
  constructor(readonly reason: Refusal | "unreachable") {
    super(`Could not connect: ${reason}`);
  }
}

export interface RoomConnector {
  claim(code: string, hostToken: string, hostPub: string, resume?: boolean): Promise<RoomLink>;
  join(code: string): Promise<RoomLink>;
}

type RelayText = { t: string; [k: string]: unknown };

/** Client side of the relay's text protocol, independent of what carries the text. */
export class LinkCore implements RoomLink {
  slot = -1;
  hostPub: string | null = null;
  peers: number[] = [];
  #listener: LinkListener | null = null;
  #queue: (() => void)[] = [];
  #ended = false;

  readonly #sendText: (text: string) => void;
  readonly #closeCarrier: () => void;
  constructor(sendText: (text: string) => void, closeCarrier: () => void) {
    this.#sendText = sendText;
    this.#closeCarrier = closeCarrier;
  }

  /** Returns true once the opening hello has been read. */
  receiveText(text: string): boolean {
    let m: RelayText;
    try {
      m = JSON.parse(text) as RelayText;
    } catch {
      return false;
    }
    if (m.t === "hello") {
      this.slot = Number(m.slot);
      this.hostPub = typeof m.hostPub === "string" ? m.hostPub : null;
      this.peers = Array.isArray(m.peers) ? (m.peers as number[]) : [];
      return true;
    }
    if (m.t === "frame") {
      const f = m as unknown as Frame;
      this.#emit(() => this.#listener?.frame(f));
    } else if (m.t === "peer") {
      this.#emit(() => this.#listener?.peer(Number(m.slot), m.up === true));
    } else if (m.t === "closed") {
      this.#emit(() => this.#listener?.closed(m.reason as CloseReason));
    }
    return false;
  }

  /** The carrier went away: dropped, unless the relay says another page took the host's seat. */
  carrierGone(why?: string): void {
    if (this.#ended) return;
    this.#emit(() => this.#listener?.closed(why === "replaced" ? why : "dropped"));
  }

  #emit(fn: () => void): void {
    if (this.#listener) fn();
    else this.#queue.push(fn);
  }

  send(frame: OutFrame): void {
    this.#sendText(JSON.stringify({ t: "frame", ...frame }));
  }
  endRoom(): void {
    if (this.slot === HOST_SLOT) this.#sendText(JSON.stringify({ t: "end" }));
  }
  listen(listener: LinkListener): void {
    this.#listener = listener;
    const pending = this.#queue;
    this.#queue = [];
    for (const fn of pending) fn();
  }
  close(): void {
    this.#ended = true;
    this.#closeCarrier();
  }
}

/** Production: one WebSocket per device to the relay at `baseUrl` (ws:// or wss://). */
export class RelayConnector implements RoomConnector {
  readonly #baseUrl: string;
  readonly #WS: typeof WebSocket;
  constructor(baseUrl: string, WS: typeof WebSocket = WebSocket) {
    this.#baseUrl = baseUrl;
    this.#WS = WS;
  }

  claim(code: string, hostToken: string, hostPub: string, resume = false): Promise<RoomLink> {
    const q = new URLSearchParams({
      role: "host",
      token: hostToken,
      pub: hostPub,
      ...(resume ? { resume: "1" } : {}),
    });
    return this.#open(code, q);
  }
  join(code: string): Promise<RoomLink> {
    return this.#open(code, new URLSearchParams({ role: "player" }));
  }

  #open(code: string, query: URLSearchParams): Promise<RoomLink> {
    return new Promise((resolve, reject) => {
      let ws: WebSocket;
      try {
        ws = new this.#WS(`${this.#baseUrl.replace(/\/$/, "")}/room/${code}?${query}`);
      } catch {
        return reject(new ConnectError("unreachable"));
      }
      let opened = false;
      const link = new LinkCore(
        (t) => ws.send(t),
        () => ws.close(1000, "bye"),
      );
      ws.onmessage = (e) => {
        if (typeof e.data !== "string") return;
        if (link.receiveText(e.data) && !opened) {
          opened = true;
          resolve(link);
        }
      };
      ws.onclose = (e) => {
        if (opened) return link.carrierGone(e.reason);
        const reason = (["taken", "no-room", "full", "closed"] as const).find(
          (r) => r === e.reason,
        );
        reject(new ConnectError(reason ?? "unreachable"));
      };
      ws.onerror = () => {};
    });
  }
}

/** A hub's port that hands text to a function, later, so a reply never runs inside the call that caused it. */
export class CallbackPort implements Port {
  open = true;
  readonly #deliver: (text: string) => void;
  readonly #onClose: (reason: string) => void;
  constructor(deliver: (text: string) => void, onClose: (reason: string) => void) {
    this.#deliver = deliver;
    this.#onClose = onClose;
  }
  send(text: string): void {
    if (this.open) queueMicrotask(() => this.open && this.#deliver(text));
  }
  close(_code: number, reason: string): void {
    if (!this.open) return;
    queueMicrotask(() => {
      this.open = false;
      this.#onClose(reason);
    });
  }
}
