import * as z from "zod/mini";
import {
  BROADCAST,
  clientFrame,
  HOST_SLOT,
  MAX_HOST_CT,
  MAX_PLAYER_CT,
  MAX_PLAYERS,
  ROOM_LIFE_MS,
} from "./protocol.ts";

/**
 * The relay's whole job, with no network in it: seat numbers, forwarding, caps and timers. The Cloudflare
 * Durable Object, the in-memory test transport and the BroadcastChannel dev transport all run this class.
 * It holds sealed frames only in passing and keeps nothing: no storage, no logs.
 */

export interface Port {
  send(text: string): void;
  close(code: number, reason: string): void;
}

export interface HubOptions {
  maxPlayers: number;
  playerFramesPerSecond: number;
  /** The most frames a kid may send at once. */
  playerBurstFrames: number;
  /** The host fans a welcome out to every kid who joins at once, so it gets a wider allowance. */
  hostFramesPerSecond: number;
  /**
   * The most frames the host may send at once. Frames sent within the allowance can still arrive bunched: a
   * second's frames held up on the way land together with the next second's. The host never sends more than
   * HOST_SEND_BUDGET in any second, so a hold-up of S seconds lands at most HOST_SEND_BUDGET × (S + 1) at once;
   * two seconds' allowance covers a hold-up of 1.5 s, while the rate over time stays capped at
   * hostFramesPerSecond.
   */
  hostBurstFrames: number;
  hostGraceMs: number;
  maxLifeMs: number;
  hostMaxFrameChars: number;
  playerMaxFrameChars: number;
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
}

export const DEFAULT_HUB_OPTIONS: HubOptions = {
  maxPlayers: MAX_PLAYERS,
  playerFramesPerSecond: 20,
  playerBurstFrames: 20,
  hostFramesPerSecond: 100,
  hostBurstFrames: 200,
  hostGraceMs: 2 * 60 * 1000,
  maxLifeMs: ROOM_LIFE_MS,
  hostMaxFrameChars: MAX_HOST_CT + 256,
  playerMaxFrameChars: MAX_PLAYER_CT + 256,
  now: () => Date.now(),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export type Refusal = "taken" | "no-room" | "full" | "closed";
export type CloseReason = "host-gone" | "time-limit" | "host-ended";

interface Seat {
  port: Port;
  /** Frames the socket may still send now. It refills at the seat's per-second allowance, up to its burst. */
  allowance: number;
  refilledAt: number;
}

export class RoomHub {
  private readonly opts: HubOptions;
  private readonly seats = new Map<number, Seat>();
  private hostToken: string | null = null;
  private hostPub: string | null = null;
  private graceTimer: unknown = null;
  private lifeTimer: unknown = null;
  private done = false;
  /** Called once when the room ends or empties, so its owner can drop it. */
  onEnd: (() => void) | null = null;

  constructor(options: Partial<HubOptions> = {}) {
    this.opts = { ...DEFAULT_HUB_OPTIONS, ...options };
  }

  get closed(): boolean {
    return this.done;
  }
  get seatCount(): number {
    return this.seats.size;
  }

  claimHost(
    token: string,
    hostPub: string,
    port: Port,
    resume = false,
  ): { slot: number } | { refused: Refusal } {
    if (this.done) return { refused: "closed" };
    // A reload may only take back a room that still exists; it can never create one after the grace ran out.
    if (resume && this.hostToken === null) return { refused: "no-room" };
    if (this.hostToken !== null && token !== this.hostToken) return { refused: "taken" };
    const old = this.seats.get(HOST_SLOT);
    if (old) {
      this.seats.delete(HOST_SLOT);
      old.port.close(4001, "replaced");
    }
    if (this.hostToken === null) {
      this.hostToken = token;
      this.lifeTimer = this.opts.setTimer(() => this.end("time-limit"), this.opts.maxLifeMs);
    }
    this.hostPub = hostPub;
    this.cancelGrace();
    const peers = [...this.seats.keys()].filter((s) => s !== HOST_SLOT);
    this.seats.set(HOST_SLOT, this.seat(port, this.opts.hostBurstFrames));
    port.send(JSON.stringify({ t: "hello", slot: HOST_SLOT, hostPub, peers }));
    for (const slot of peers)
      this.seats.get(slot)?.port.send(JSON.stringify({ t: "peer", slot: HOST_SLOT, up: true }));
    return { slot: HOST_SLOT };
  }

  joinPlayer(port: Port): { slot: number } | { refused: Refusal } {
    if (this.done) return { refused: "closed" };
    if (this.hostToken === null) return { refused: "no-room" };
    let slot = 0;
    for (let s = 1; s <= this.opts.maxPlayers; s++) {
      if (!this.seats.has(s)) {
        slot = s;
        break;
      }
    }
    if (slot === 0) return { refused: "full" };
    this.seats.set(slot, this.seat(port, this.opts.playerBurstFrames));
    port.send(
      JSON.stringify({
        t: "hello",
        slot,
        hostPub: this.hostPub,
        peers: this.seats.has(HOST_SLOT) ? [HOST_SLOT] : [],
      }),
    );
    this.seats.get(HOST_SLOT)?.port.send(JSON.stringify({ t: "peer", slot, up: true }));
    return { slot };
  }

  /** Handles one text message from the socket in `slot`. Anything malformed or abusive closes that socket only. */
  receive(slot: number, port: Port, text: string): void {
    const seat = this.seats.get(slot);
    if (!seat || seat.port !== port || this.done) return;
    const now = this.opts.now();
    const [perSecond, burst] =
      slot === HOST_SLOT
        ? [this.opts.hostFramesPerSecond, this.opts.hostBurstFrames]
        : [this.opts.playerFramesPerSecond, this.opts.playerBurstFrames];
    seat.allowance = Math.min(
      burst,
      seat.allowance + (Math.max(0, now - seat.refilledAt) * perSecond) / 1000,
    );
    seat.refilledAt = now;
    if (seat.allowance < 1) return void this.drop(slot, 1008, "rate");
    seat.allowance -= 1;
    const maxChars =
      slot === HOST_SLOT ? this.opts.hostMaxFrameChars : this.opts.playerMaxFrameChars;
    if (text.length > maxChars) return void this.drop(slot, 1009, "size");
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return void this.drop(slot, 1003, "format");
    }
    if (slot === HOST_SLOT && (parsed as { t?: unknown } | null)?.t === "end")
      return void this.end("host-ended");
    const frame = z.safeParse(clientFrame, parsed);
    if (!frame.success) return void this.drop(slot, 1003, "format");
    const { to, k, pub, ct } = frame.data;
    if (slot !== HOST_SLOT && to !== HOST_SLOT) return void this.drop(slot, 1008, "route");
    if (to === BROADCAST && (slot !== HOST_SLOT || k !== "r"))
      return void this.drop(slot, 1008, "route");
    const out = JSON.stringify({
      t: "frame",
      from: slot,
      to,
      k,
      ...(pub === undefined ? {} : { pub }),
      ct,
    });
    if (to === BROADCAST) {
      for (const [s, seat2] of this.seats) if (s !== HOST_SLOT) seat2.port.send(out);
    } else {
      // A frame for a seat nobody holds is dropped; the sender learns from the peer-down notice.
      this.seats.get(to)?.port.send(out);
    }
  }

  /** The socket in `slot` ended. A stale socket (already replaced) is ignored. */
  disconnect(slot: number, port: Port): void {
    const seat = this.seats.get(slot);
    if (!seat || seat.port !== port) return;
    this.seats.delete(slot);
    this.afterLeave(slot);
  }

  /** The host asks to end the room now; players get the usual closed notice. */
  end(reason: CloseReason): void {
    if (this.done) return;
    this.done = true;
    this.cancelGrace();
    if (this.lifeTimer !== null) this.opts.clearTimer(this.lifeTimer);
    this.lifeTimer = null;
    const note = JSON.stringify({ t: "closed", reason });
    const seats = [...this.seats.values()];
    this.seats.clear();
    for (const s of seats) {
      s.port.send(note);
      s.port.close(1000, reason);
    }
    this.onEnd?.();
  }

  private seat(port: Port, burst: number): Seat {
    return { port, allowance: burst, refilledAt: this.opts.now() };
  }

  private drop(slot: number, code: number, reason: string): void {
    const seat = this.seats.get(slot);
    if (!seat) return;
    this.seats.delete(slot);
    seat.port.close(code, reason);
    this.afterLeave(slot);
  }

  private afterLeave(slot: number): void {
    if (this.done) return;
    if (slot === HOST_SLOT) {
      for (const [, s] of this.seats)
        s.port.send(JSON.stringify({ t: "peer", slot: HOST_SLOT, up: false }));
      this.cancelGrace();
      this.graceTimer = this.opts.setTimer(() => this.end("host-gone"), this.opts.hostGraceMs);
    } else {
      this.seats.get(HOST_SLOT)?.port.send(JSON.stringify({ t: "peer", slot, up: false }));
    }
    if (this.seats.size === 0 && this.graceTimer === null) this.end("host-gone");
  }

  private cancelGrace(): void {
    if (this.graceTimer !== null) this.opts.clearTimer(this.graceTimer);
    this.graceTimer = null;
  }
}
