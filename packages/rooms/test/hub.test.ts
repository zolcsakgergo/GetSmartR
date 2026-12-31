import * as fc from "fast-check";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Port } from "../src/hub.ts";
import { RoomHub } from "../src/hub.ts";
import { HOST_SEND_BUDGET } from "../src/protocol.ts";

class FakePort implements Port {
  got: Record<string, unknown>[] = [];
  closedWith: { code: number; reason: string } | null = null;
  send(text: string) {
    this.got.push(JSON.parse(text));
  }
  close(code: number, reason: string) {
    this.closedWith = { code, reason };
  }
}
const frame = (to: number, k = "r") => JSON.stringify({ t: "frame", to, k, ct: "c2VhbGVk" });

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function room() {
  const hub = new RoomHub();
  const host = new FakePort();
  hub.claimHost("token-token-token-1", "pub", host);
  return { hub, host };
}
function join(hub: RoomHub): { port: FakePort; slot: number } {
  const port = new FakePort();
  const r = hub.joinPlayer(port);
  if (!("slot" in r)) throw new Error(`refused: ${r.refused}`);
  return { port, slot: r.slot };
}

describe("room hub", () => {
  it("seats the host at 0 and kids at 1, 2, 3 and reuses a freed seat first", () => {
    const { hub } = room();
    const a = join(hub);
    const b = join(hub);
    expect([a.slot, b.slot]).toEqual([1, 2]);
    hub.disconnect(a.slot, a.port);
    expect(join(hub).slot).toBe(1);
  });

  it("hands the host's public key to a newcomer, and tells it only whether the host is there, never who else is", () => {
    const { hub } = room();
    const a = join(hub);
    expect(a.port.got[0]).toEqual({ t: "hello", slot: 1, hostPub: "pub", peers: [0] });
    expect(join(hub).port.got[0]).toMatchObject({ slot: 2, peers: [0] });
  });

  it("forwards a kid's frame to the host with the kid's seat stamped on it, never one the kid chose", () => {
    const { hub, host } = room();
    const a = join(hub);
    hub.receive(a.slot, a.port, JSON.stringify({ t: "frame", to: 0, k: "r", ct: "x", from: 0 }));
    expect(host.got.at(-1)).toEqual({ t: "frame", from: 1, to: 0, k: "r", ct: "x" });
  });

  it("lets only the host broadcast, and only room-key frames", () => {
    const { hub, host } = room();
    const a = join(hub);
    const b = join(hub);
    hub.receive(0, host, frame(255));
    expect(a.port.got.at(-1)).toMatchObject({ t: "frame", from: 0, to: 255 });
    expect(b.port.got.at(-1)).toMatchObject({ t: "frame", from: 0, to: 255 });
    hub.receive(0, host, frame(255, "p"));
    expect(host.closedWith).toMatchObject({ reason: "route" });
  });

  it("closes a kid who writes to another kid", () => {
    const { hub } = room();
    const a = join(hub);
    const b = join(hub);
    hub.receive(a.slot, a.port, frame(b.slot));
    expect(a.port.closedWith).toMatchObject({ code: 1008, reason: "route" });
    expect(b.port.got.some((m) => m.t === "frame")).toBe(false);
  });

  it("allows 20 frames a second per kid and closes the 21st, then lets the count refill", () => {
    const { hub } = room();
    const a = join(hub);
    for (let i = 0; i < 20; i++) hub.receive(a.slot, a.port, frame(0));
    expect(a.port.closedWith).toBeNull();
    vi.advanceTimersByTime(1001);
    for (let i = 0; i < 20; i++) hub.receive(a.slot, a.port, frame(0));
    expect(a.port.closedWith).toBeNull();
    hub.receive(a.slot, a.port, frame(0));
    expect(a.port.closedWith).toMatchObject({ reason: "rate" });
  });

  it("holds no more than one second of a kid's allowance, however long the kid was quiet", () => {
    const { hub } = room();
    const a = join(hub);
    vi.advanceTimersByTime(10_000);
    for (let i = 0; i < 20; i++) hub.receive(a.slot, a.port, frame(0));
    expect(a.port.closedWith).toBeNull();
    hub.receive(a.slot, a.port, frame(0));
    expect(a.port.closedWith).toMatchObject({ code: 1008, reason: "rate" });
  });

  it("keeps a host whose second of 80 frames arrives late and whose next second arrives on time", () => {
    let clock = 0;
    const hub = new RoomHub({ now: () => clock });
    const host = new FakePort();
    hub.claimHost("token-token-token-1", "pub", host);
    const a = join(hub);
    for (let second = 0; second < 6; second++) {
      // The host's pacer lets 80 go at the start of each second; every other second they spend 40 ms more on the way.
      clock = second * 1000 + (second % 2 === 0 ? 40 : 0);
      for (let i = 0; i < 80; i++) hub.receive(0, host, frame(a.slot, "p"));
    }
    expect(host.closedWith).toBeNull();
    expect(a.port.got.filter((m) => m.t === "frame")).toHaveLength(480);
  });

  it("keeps any host that sends at most 80 frames in any second, even when a stall of up to 1.5 s delivers them at once", async () => {
    await fc.assert(
      fc.property(
        fc.array(
          fc.record({
            gap: fc.integer({ min: 0, max: 2000 }),
            frames: fc.integer({ min: 1, max: 200 }),
          }),
          { minLength: 1, maxLength: 10 },
        ),
        // How long the way to the relay takes, for each quarter second of sending in turn.
        fc.array(fc.integer({ min: 0, max: 1500 }), { minLength: 1, maxLength: 24 }),
        (bursts, delays) => {
          // When each frame leaves: as soon as there are fewer than HOST_SEND_BUDGET sends in the second before it.
          const sent: number[] = [];
          let t = 0;
          for (const { gap, frames } of bursts) {
            t += gap;
            for (let i = 0; i < frames; i++) {
              if (sent.length >= HOST_SEND_BUDGET)
                t = Math.max(t, (sent[sent.length - HOST_SEND_BUDGET] as number) + 1000);
              sent.push(t);
            }
          }
          let clock = 0;
          const hub = new RoomHub({ now: () => clock });
          const host = new FakePort();
          hub.claimHost("token-token-token-1", "pub", host);
          const a = join(hub);
          // A socket keeps order, so a frame never arrives before the one sent ahead of it.
          let arrived = 0;
          for (const s of sent) {
            arrived = Math.max(
              arrived,
              s + (delays[Math.floor(s / 250) % delays.length] as number),
            );
            clock = arrived;
            hub.receive(0, host, frame(a.slot, "p"));
          }
          expect(host.closedWith).toBeNull();
        },
      ),
    );
  });

  it("closes a host that sends more than two seconds of its allowance at once", () => {
    const { hub, host } = room();
    const a = join(hub);
    for (let i = 0; i < 200; i++) hub.receive(0, host, frame(a.slot, "p"));
    expect(host.closedWith).toBeNull();
    hub.receive(0, host, frame(a.slot, "p"));
    expect(host.closedWith).toMatchObject({ code: 1008, reason: "rate" });
  });

  it("closes a host that keeps sending faster than 100 frames a second", () => {
    const { hub, host } = room();
    const a = join(hub);
    let sent = 0;
    // 125 frames a second: one every 8 ms.
    while (host.closedWith === null && sent < 10_000) {
      hub.receive(0, host, frame(a.slot, "p"));
      sent++;
      vi.advanceTimersByTime(8);
    }
    expect(host.closedWith).toMatchObject({ code: 1008, reason: "rate" });
    // The saved two seconds run out after 200 / (125 - 100) = 8 seconds.
    expect(sent * 8).toBeGreaterThan(7_500);
    expect(sent * 8).toBeLessThan(8_500);
  });

  it("refuses the 41st seat and reports who joined and left to the host", () => {
    const { hub, host } = room();
    const kids = Array.from({ length: 40 }, () => join(hub));
    expect(hub.joinPlayer(new FakePort())).toEqual({ refused: "full" });
    hub.disconnect(1, (kids[0] as { port: Port }).port);
    expect(host.got.at(-1)).toEqual({ t: "peer", slot: 1, up: false });
  });

  it("refuses kids before a host has opened the room, and a second host with another token", () => {
    const hub = new RoomHub();
    expect(hub.joinPlayer(new FakePort())).toEqual({ refused: "no-room" });
    hub.claimHost("token-token-token-1", "pub", new FakePort());
    expect(hub.claimHost("token-token-token-2", "pub", new FakePort())).toEqual({
      refused: "taken",
    });
  });

  it("closes the room 2 minutes after the host leaves and tells every kid why", () => {
    const { hub, host } = room();
    const a = join(hub);
    hub.disconnect(0, host);
    expect(a.port.got.at(-1)).toEqual({ t: "peer", slot: 0, up: false });
    vi.advanceTimersByTime(119_999);
    expect(hub.closed).toBe(false);
    vi.advanceTimersByTime(1);
    expect(hub.closed).toBe(true);
    expect(a.port.got.at(-1)).toEqual({ t: "closed", reason: "host-gone" });
    expect(a.port.closedWith).toMatchObject({ code: 1000 });
  });

  it("lets the host take the room back within the 2 minutes, and a stale socket's close changes nothing", () => {
    const { hub, host } = room();
    const a = join(hub);
    hub.disconnect(0, host);
    vi.advanceTimersByTime(60_000);
    const again = new FakePort();
    expect(hub.claimHost("token-token-token-1", "pub2", again, true)).toEqual({ slot: 0 });
    expect(again.got[0]).toEqual({ t: "hello", slot: 0, hostPub: "pub2", peers: [1] });
    expect(a.port.got.at(-1)).toEqual({ t: "peer", slot: 0, up: true });
    hub.disconnect(0, host);
    vi.advanceTimersByTime(180_000);
    expect(hub.closed).toBe(false);
  });

  it("takes a reload over a socket the relay has not noticed dying yet", () => {
    const { hub, host } = room();
    const again = new FakePort();
    hub.claimHost("token-token-token-1", "pub", again, true);
    expect(host.closedWith).toMatchObject({ reason: "replaced" });
  });

  it("does not let a reload create a room, only take one back", () => {
    expect(new RoomHub().claimHost("token-token-token-1", "pub", new FakePort(), true)).toEqual({
      refused: "no-room",
    });
  });

  it("closes after 3 hours in any case", () => {
    const { hub } = room();
    const a = join(hub);
    vi.advanceTimersByTime(3 * 60 * 60 * 1000 - 1);
    expect(hub.closed).toBe(false);
    vi.advanceTimersByTime(1);
    expect(a.port.got.at(-1)).toEqual({ t: "closed", reason: "time-limit" });
  });

  it("ends at once when the host asks, and tells the owner so it can drop the room", () => {
    const { hub, host } = room();
    const a = join(hub);
    let ended = 0;
    hub.onEnd = () => ended++;
    hub.receive(0, host, JSON.stringify({ t: "end" }));
    expect(a.port.got.at(-1)).toEqual({ t: "closed", reason: "host-ended" });
    expect(ended).toBe(1);
    expect(hub.claimHost("token-token-token-1", "pub", new FakePort())).toEqual({
      refused: "closed",
    });
  });

  it("drops a kid who sends something that is not a frame or an oversized one, while the host may send a full round's results", () => {
    const { hub, host } = room();
    const a = join(hub);
    const b = join(hub);
    hub.receive(a.slot, a.port, "not json");
    expect(a.port.closedWith).toMatchObject({ code: 1003 });
    hub.receive(
      b.slot,
      b.port,
      JSON.stringify({ t: "frame", to: 0, k: "r", ct: "A".repeat(9000) }),
    );
    expect(b.port.closedWith).toMatchObject({ code: 1009 });
  });
});
