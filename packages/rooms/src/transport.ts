import { type CloseReason, type HubOptions, type Port, type Refusal, RoomHub } from "./hub.ts";
import { HOST_SLOT } from "./protocol.ts";
import type { KeyKind } from "./seal.ts";

/** One transport interface, three implementations (relay, in-memory, BroadcastChannel). WebRTC can join behind it later. */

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
  closed(reason: CloseReason | "dropped"): void;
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
  private listener: LinkListener | null = null;
  private queue: (() => void)[] = [];
  private ended = false;

  constructor(
    private readonly sendText: (text: string) => void,
    private readonly closeCarrier: () => void,
  ) {}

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
      this.emit(() => this.listener?.frame(f));
    } else if (m.t === "peer") {
      this.emit(() => this.listener?.peer(Number(m.slot), m.up === true));
    } else if (m.t === "closed") {
      this.emit(() => this.listener?.closed(m.reason as CloseReason));
    }
    return false;
  }

  /** The carrier went away without the relay saying why. */
  carrierGone(): void {
    if (this.ended) return;
    this.emit(() => this.listener?.closed("dropped"));
  }

  private emit(fn: () => void): void {
    if (this.listener) fn();
    else this.queue.push(fn);
  }

  send(frame: OutFrame): void {
    this.sendText(JSON.stringify({ t: "frame", ...frame }));
  }
  endRoom(): void {
    if (this.slot === HOST_SLOT) this.sendText(JSON.stringify({ t: "end" }));
  }
  listen(listener: LinkListener): void {
    this.listener = listener;
    const pending = this.queue;
    this.queue = [];
    for (const fn of pending) fn();
  }
  close(): void {
    this.ended = true;
    this.closeCarrier();
  }
}

/** Production: one WebSocket per device to the relay at `baseUrl` (ws:// or wss://). */
export class RelayConnector implements RoomConnector {
  constructor(
    private readonly baseUrl: string,
    private readonly WS: typeof WebSocket = WebSocket,
  ) {}

  claim(code: string, hostToken: string, hostPub: string, resume = false): Promise<RoomLink> {
    const q = new URLSearchParams({
      role: "host",
      token: hostToken,
      pub: hostPub,
      ...(resume ? { resume: "1" } : {}),
    });
    return this.open(code, q);
  }
  join(code: string): Promise<RoomLink> {
    return this.open(code, new URLSearchParams({ role: "player" }));
  }

  private open(code: string, query: URLSearchParams): Promise<RoomLink> {
    return new Promise((resolve, reject) => {
      let ws: WebSocket;
      try {
        ws = new this.WS(`${this.baseUrl.replace(/\/$/, "")}/room/${code}?${query}`);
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
        if (opened) return link.carrierGone();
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
class CallbackPort implements Port {
  open = true;
  constructor(
    private readonly deliver: (text: string) => void,
    private readonly onClose: (reason: string) => void,
  ) {}
  send(text: string): void {
    if (this.open) queueMicrotask(() => this.open && this.deliver(text));
  }
  close(_code: number, reason: string): void {
    if (!this.open) return;
    queueMicrotask(() => {
      this.open = false;
      this.onClose(reason);
    });
  }
}

/** Connects to a hub held in this page's memory. For tests and for simulating a relay without a server. */
export class MemoryNetwork {
  private readonly rooms = new Map<string, RoomHub>();
  constructor(private readonly hubOptions: Partial<HubOptions> = {}) {}

  hub(code: string): RoomHub | undefined {
    return this.rooms.get(code);
  }

  connector(): RoomConnector {
    return {
      claim: (code, token, pub, resume = false) =>
        this.connect(code, (hub, port) => hub.claimHost(token, pub, port, resume), !resume),
      join: (code) => this.connect(code, (hub, port) => hub.joinPlayer(port), false),
    };
  }

  private async connect(
    code: string,
    enter: (hub: RoomHub, port: Port) => { slot: number } | { refused: Refusal },
    create: boolean,
  ): Promise<RoomLink> {
    let hub = this.rooms.get(code);
    if (!hub || hub.closed) {
      if (!create) throw new ConnectError("no-room");
      hub = new RoomHub(this.hubOptions);
      const created = hub;
      hub.onEnd = () => {
        if (this.rooms.get(code) === created) this.rooms.delete(code);
      };
      this.rooms.set(code, hub);
    }
    const h = hub;
    let slot = -1;
    const link: LinkCore = new LinkCore(
      (text) => queueMicrotask(() => h.receive(slot, port, text)),
      () => queueMicrotask(() => h.disconnect(slot, port)),
    );
    const port = new CallbackPort(
      (text) => link.receiveText(text),
      () => link.carrierGone(),
    );
    const result = enter(h, port);
    if ("refused" in result) throw new ConnectError(result.refused);
    slot = result.slot;
    await Promise.resolve();
    await Promise.resolve();
    return link;
  }
}

interface Wire {
  kind: "connect" | "up" | "down" | "bye";
  cid: string;
  text?: string;
}

/**
 * Several tabs on one computer, for development: the host's tab runs the hub and the other tabs reach it over a
 * BroadcastChannel. It does not survive a host reload, since the hub lives in the host's page.
 */
export class BroadcastConnector implements RoomConnector {
  constructor(private readonly hubOptions: Partial<HubOptions> = {}) {}

  async claim(code: string, token: string, pub: string): Promise<RoomLink> {
    const hub = new RoomHub(this.hubOptions);
    const channel = new BroadcastChannel(`gsr-room-${code}`);
    const remotes = new Map<string, { port: Port; slot: number }>();
    hub.onEnd = () => channel.close();
    channel.onmessage = (e: MessageEvent<Wire>) => {
      const m = e.data;
      if (m.kind === "connect") {
        const port: Port = {
          send: (text) => channel.postMessage({ kind: "down", cid: m.cid, text } satisfies Wire),
          close: () => channel.postMessage({ kind: "bye", cid: m.cid } satisfies Wire),
        };
        const r = hub.joinPlayer(port);
        if ("slot" in r) remotes.set(m.cid, { port, slot: r.slot });
        else channel.postMessage({ kind: "bye", cid: m.cid, text: r.refused } satisfies Wire);
      } else if (m.kind === "up") {
        const r = remotes.get(m.cid);
        if (r && m.text !== undefined) hub.receive(r.slot, r.port, m.text);
      } else if (m.kind === "bye") {
        const r = remotes.get(m.cid);
        if (r) {
          remotes.delete(m.cid);
          hub.disconnect(r.slot, r.port);
        }
      }
    };
    // The host's own seat is local: it talks to the same hub through a port, not through the channel.
    let slot = -1;
    const link: LinkCore = new LinkCore(
      (text) => queueMicrotask(() => hub.receive(slot, port, text)),
      () => queueMicrotask(() => hub.disconnect(slot, port)),
    );
    const port = new CallbackPort(
      (text) => link.receiveText(text),
      () => link.carrierGone(),
    );
    const r = hub.claimHost(token, pub, port);
    if ("refused" in r) throw new ConnectError(r.refused);
    slot = r.slot;
    await Promise.resolve();
    await Promise.resolve();
    return link;
  }

  join(code: string): Promise<RoomLink> {
    return new Promise((resolve, reject) => {
      const cid = crypto.randomUUID();
      const channel = new BroadcastChannel(`gsr-room-${code}`);
      let opened = false;
      const link = new LinkCore(
        (text) => channel.postMessage({ kind: "up", cid, text } satisfies Wire),
        () => {
          channel.postMessage({ kind: "bye", cid } satisfies Wire);
          channel.close();
        },
      );
      const timer = setTimeout(() => {
        channel.close();
        reject(new ConnectError("no-room"));
      }, 1500);
      channel.onmessage = (e: MessageEvent<Wire>) => {
        const m = e.data;
        if (m.cid !== cid) return;
        if (m.kind === "down" && m.text !== undefined) {
          if (link.receiveText(m.text) && !opened) {
            opened = true;
            clearTimeout(timer);
            resolve(link);
          }
        } else if (m.kind === "bye") {
          clearTimeout(timer);
          if (opened) link.carrierGone();
          else reject(new ConnectError((m.text as Refusal | undefined) ?? "unreachable"));
        }
      };
      channel.postMessage({ kind: "connect", cid } satisfies Wire);
    });
  }
}
